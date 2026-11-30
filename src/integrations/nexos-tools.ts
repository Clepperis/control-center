import { z } from "zod";
import { requestJson, IntegrationError, type Fetcher } from "./errors";
import { NexosGateway, normalizeUsage, usageSchema } from "./nexos";
import type { GatewayConfig } from "@/server/config";
import {
  logOnlyUsageSink,
  trackModelCall,
  type UsageSink,
} from "@/server/observability/usage";
import { PC_TOOLS } from "@/domain/pc";
import type { ChatMessage, ToolModel, ToolReply } from "@/server/pc/assistant";

const toolCall = z.object({
  id: z.string().min(1).max(200),
  type: z.literal("function"),
  function: z.object({
    name: z.string().min(1).max(100),
    arguments: z.string().max(250_000),
  }),
});
const completion = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable(),
        message: z.object({
          content: z.string().nullable().optional(),
          tool_calls: z.array(toolCall).max(10).nullable().optional(),
        }),
      }),
    )
    .min(1),
  usage: usageSchema.optional(),
});

/** Output budget per step; file writes need more than ordinary chat. */
const PC_MAX_TOKENS = 4096;

/** nexos.ai chat completions with the PC tools offered (strong tier). */
export class NexosToolModel implements ToolModel {
  constructor(
    private config: GatewayConfig,
    private fetcher: Fetcher = fetch,
    private usageSink: UsageSink = logOnlyUsageSink,
  ) {}

  async step(
    system: string,
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): Promise<ToolReply> {
    if (!this.config.enabled) throw new IntegrationError("disabled");
    const route = await new NexosGateway(this.config, this.fetcher).resolve(
      "chat",
      signal,
      null,
      null,
      "strong",
    );
    return trackModelCall(
      this.usageSink,
      { source: "chat", model: route.model },
      async (report) => {
        const raw = await requestJson(
          this.fetcher,
          "https://api.nexos.ai/v1/chat/completions",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${this.config.apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: route.model,
              messages: [{ role: "system", content: system }, ...messages],
              tools: PC_TOOLS,
              tool_choice: "auto",
              stream: false,
              store: false,
              n: 1,
              max_completion_tokens: PC_MAX_TOKENS,
            }),
          },
          { timeoutMs: this.config.timeoutMs, signal },
        );
        const parsed = completion.safeParse(raw);
        report(parsed.success ? normalizeUsage(parsed.data.usage) : null);
        if (!parsed.success) throw new IntegrationError("malformed");
        const choice = parsed.data.choices[0];
        const toolCalls = choice.message.tool_calls ?? [];
        // A cut-off reply could carry half a file write; never act on it.
        if (choice.finish_reason === "length")
          throw new IntegrationError("malformed");
        return { content: choice.message.content ?? null, toolCalls };
      },
    );
  }
}
