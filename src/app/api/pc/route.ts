import { z } from "zod";
import { api, readJson } from "@/server/http";
import { requireLiveMode } from "@/server/config";
import { getPcAssistant, getPcStore } from "@/server/runtime";
import { pcJobSchema } from "@/domain/pc";

/** Computer page state: agent status, latest AI session, manual jobs. */
export async function GET() {
  return api(async (owner) => {
    requireLiveMode(process.env);
    const store = getPcStore();
    return {
      agent: await store.agentStatus(),
      session: await getPcAssistant().latest(owner),
      manual: await store.manualJobs(owner),
    };
  });
}

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("new") }).strict(),
  z
    .object({
      action: z.literal("send"),
      sessionId: z.uuid(),
      text: z.string().trim().min(1).max(4000),
    })
    .strict(),
  z.object({ action: z.literal("advance"), sessionId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal("decide"),
      jobId: z.uuid(),
      decision: z.enum(["approve", "reject"]),
    })
    .strict(),
  // The owner's own command/file action: their click is the approval.
  z.object({ action: z.literal("job"), job: pcJobSchema }).strict(),
]);

export async function POST(request: Request) {
  return api(async (owner) => {
    requireLiveMode(process.env);
    const body = action.parse(await readJson(request, 260_000));
    switch (body.action) {
      case "new":
        return { session: await getPcAssistant().create(owner) };
      case "send":
        return {
          session: await getPcAssistant().send(
            owner,
            body.sessionId,
            body.text,
            request.signal,
          ),
        };
      case "advance":
        return {
          session: await getPcAssistant().advance(
            owner,
            body.sessionId,
            request.signal,
          ),
        };
      case "decide":
        return {
          job: await getPcStore().decide(owner, body.jobId, body.decision),
        };
      case "job":
        return {
          job: await getPcStore().createJob(owner, body.job, {
            approved: true,
          }),
        };
    }
  });
}
