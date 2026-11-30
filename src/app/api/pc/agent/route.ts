import { z } from "zod";
import { checkPcAgentAccess } from "@/server/pc/access";
import { getPcStore } from "@/server/runtime";
import { pcResultSchema } from "@/domain/pc";
import { logEvent } from "@/server/observability/log";

/**
 * The owner's PC polls here (outbound only, Bearer PC_AGENT_TOKEN). It gets
 * at most one approved job per poll and posts the result back.
 */
const MAX_BODY = 300_000;
const POLL_MS = 20_000;
const TICK_MS = 2_000;

const info = z
  .object({
    hostname: z.string().trim().min(1).max(200),
    platform: z.string().trim().min(1).max(50),
    home: z.string().trim().min(1).max(500),
    version: z.string().trim().min(1).max(50),
  })
  .strict();
const body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("poll"), info }).strict(),
  z
    .object({
      op: z.literal("result"),
      jobId: z.uuid(),
      result: pcResultSchema,
    })
    .strict(),
]);

async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}

const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const access = checkPcAgentAccess(
    process.env,
    request.headers.get("authorization"),
  );
  if (access === "disabled") return json({ error: "pc_agent_disabled" }, 503);
  if (access === "denied") {
    logEvent("pc_agent.denied", {});
    return json({ error: "unauthorized" }, 401);
  }
  if (process.env.DATA_MODE !== "live")
    return json({ error: "pc_agent_unavailable" }, 503);
  const parsed = body.safeParse(await readBody(request));
  if (!parsed.success) return json({ error: "bad_request" }, 400);
  try {
    const store = getPcStore();
    if (parsed.data.op === "result") {
      const stored = await store.complete(
        parsed.data.jobId,
        parsed.data.result,
      );
      return json({ stored });
    }
    const deadline = Date.now() + POLL_MS;
    while (!request.signal.aborted) {
      await store.heartbeat(parsed.data.info);
      await store.sweep();
      const job = await store.claimNext();
      if (job)
        return json({ job: { id: job.id, kind: job.kind, input: job.input } });
      if (Date.now() + TICK_MS > deadline) break;
      await new Promise((r) => setTimeout(r, TICK_MS));
    }
    return json({ job: null });
  } catch (error) {
    logEvent("pc_agent.unavailable", {
      reason: error instanceof Error ? error.name : "unexpected",
    });
    return json({ error: "pc_agent_unavailable" }, 503);
  }
}
