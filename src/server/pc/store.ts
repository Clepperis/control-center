import { randomUUID } from "node:crypto";
import type { Sql } from "../db/types";
import { DomainError } from "../orchestration/store";
import {
  blockedPath,
  needsApproval,
  pcJobSchema,
  type PcJob,
  type PcJobRequest,
  type PcJobState,
  type PcKind,
  type PcResult,
} from "@/domain/pc";

/** The PC agent is "online" when it polled within this window. */
const ONLINE_MS = 60_000;
/** Jobs nobody picked up are expired so a late agent never runs stale work. */
const QUEUE_TTL = "10 minutes";
/** A running job with no result after this is treated as lost. */
const RUNNING_TTL = "15 minutes";
/** An approval card older than this can no longer be approved. */
const APPROVAL_TTL = "1 hour";

export interface AgentInfo {
  hostname: string;
  platform: string;
  home: string;
  version: string;
}
export interface AgentStatus extends AgentInfo {
  online: boolean;
  lastSeen: string;
}

function toJob(r: Record<string, unknown>): PcJob {
  return {
    id: String(r.id),
    sessionId: (r.session_id as string | null) ?? null,
    toolCallId: (r.tool_call_id as string | null) ?? null,
    kind: r.kind as PcKind,
    input: r.input as PcJob["input"],
    state: r.state as PcJobState,
    result: (r.result as PcResult | null) ?? null,
    createdAt: new Date(String(r.created_at)).toISOString(),
    finishedAt: r.finished_at
      ? new Date(String(r.finished_at)).toISOString()
      : null,
  };
}

/** Paths a job touches, for the credential blocklist. */
function jobPaths(job: PcJobRequest): string[] {
  switch (job.kind) {
    case "list":
    case "read":
    case "write":
      return [job.input.path];
    case "find":
    case "search":
      return [job.input.root];
    case "run":
      return job.input.cwd ? [job.input.cwd] : [];
  }
}

/** PostgreSQL job queue between Control Center and the owner's PC. */
export class PcStore {
  constructor(public db: Sql) {}

  /**
   * Queues a job. `approved` is true when the owner started it themselves;
   * AI-proposed writes and commands wait for the owner's decision.
   */
  async createJob(
    owner: string,
    request: PcJobRequest,
    options: {
      approved: boolean;
      sessionId?: string | null;
      toolCallId?: string | null;
    },
  ): Promise<PcJob> {
    const job = pcJobSchema.parse(request);
    const blocked = jobPaths(job).map(blockedPath).find(Boolean);
    const state: PcJobState = blocked
      ? "failed"
      : needsApproval(job.kind) && !options.approved
        ? "awaiting_approval"
        : "queued";
    const result: PcResult | null = blocked
      ? {
          ok: false,
          output:
            "Šis kelias užblokuotas: jame gali būti slaptažodžiai ar raktai.",
        }
      : null;
    const { rows } = await this.db.query(
      `INSERT INTO pc_jobs(id,owner_subject,session_id,tool_call_id,kind,input,state,result,finished_at,decided_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $7='failed' THEN now() END,CASE WHEN $9 THEN now() END)
       RETURNING *`,
      [
        randomUUID(),
        owner,
        options.sessionId ?? null,
        options.toolCallId ?? null,
        job.kind,
        JSON.stringify(job.input),
        state,
        result ? JSON.stringify(result) : null,
        options.approved,
      ],
    );
    return toJob(rows[0]);
  }

  /** Records a failure without contacting the PC (e.g. malformed tool call). */
  async failedJob(
    owner: string,
    sessionId: string,
    toolCallId: string,
    output: string,
  ): Promise<PcJob> {
    const { rows } = await this.db.query(
      `INSERT INTO pc_jobs(id,owner_subject,session_id,tool_call_id,kind,input,state,result,finished_at)
       VALUES($1,$2,$3,$4,'run','{}'::jsonb,'failed',$5,now()) RETURNING *`,
      [
        randomUUID(),
        owner,
        sessionId,
        toolCallId,
        JSON.stringify({ ok: false, output }),
      ],
    );
    return toJob(rows[0]);
  }

  /** The owner approves or rejects a waiting write/command. */
  async decide(
    owner: string,
    id: string,
    decision: "approve" | "reject",
  ): Promise<PcJob> {
    const { rows } = await this.db.query(
      decision === "approve"
        ? `UPDATE pc_jobs SET state='queued', decided_at=now(), created_at=now()
           WHERE id=$1 AND owner_subject=$2 AND state='awaiting_approval'
           AND created_at > now() - interval '${APPROVAL_TTL}' RETURNING *`
        : `UPDATE pc_jobs SET state='rejected', decided_at=now(), finished_at=now(),
           result='{"ok":false,"output":"Savininkas šio veiksmo nepatvirtino."}'::jsonb
           WHERE id=$1 AND owner_subject=$2 AND state='awaiting_approval' RETURNING *`,
      [id, owner],
    );
    if (!rows[0]) {
      await this.get(owner, id);
      throw new DomainError(409, "invalid_state");
    }
    return toJob(rows[0]);
  }

  async get(owner: string, id: string): Promise<PcJob> {
    const { rows } = await this.db.query(
      "SELECT * FROM pc_jobs WHERE id=$1 AND owner_subject=$2",
      [id, owner],
    );
    if (!rows[0]) throw new DomainError(404, "not_found");
    return toJob(rows[0]);
  }

  /** Jobs the owner ran directly (not from an AI session), newest first. */
  async manualJobs(owner: string, limit = 20): Promise<PcJob[]> {
    const { rows } = await this.db.query(
      "SELECT * FROM pc_jobs WHERE owner_subject=$1 AND session_id IS NULL ORDER BY created_at DESC LIMIT $2",
      [owner, limit],
    );
    return rows.map(toJob);
  }

  async sessionJobs(sessionId: string): Promise<PcJob[]> {
    const { rows } = await this.db.query(
      "SELECT * FROM pc_jobs WHERE session_id=$1 ORDER BY created_at",
      [sessionId],
    );
    return rows.map(toJob);
  }

  /** Expires abandoned work so the queue never replays old jobs. */
  async sweep(): Promise<void> {
    await this.db.query(
      `UPDATE pc_jobs SET state='expired', finished_at=now(),
       result='{"ok":false,"output":"Savininkas laiku nepatvirtino; veiksmas nebeaktualus."}'::jsonb
       WHERE state='awaiting_approval' AND created_at < now() - interval '${APPROVAL_TTL}'`,
    );
    await this.db.query(
      `UPDATE pc_jobs SET state='expired', finished_at=now(),
       result='{"ok":false,"output":"Kompiuteris laiku nepaėmė užduoties."}'::jsonb
       WHERE state='queued' AND created_at < now() - interval '${QUEUE_TTL}'`,
    );
    await this.db.query(
      `UPDATE pc_jobs SET state='failed', finished_at=now(),
       result='{"ok":false,"output":"Kompiuteris negrąžino rezultato."}'::jsonb
       WHERE state='running' AND claimed_at < now() - interval '${RUNNING_TTL}'`,
    );
  }

  /** Hands the oldest queued job to the agent, at most once. */
  async claimNext(): Promise<PcJob | null> {
    const { rows } = await this.db.query(
      `UPDATE pc_jobs SET state='running', claimed_at=now()
       WHERE id = (SELECT id FROM pc_jobs WHERE state='queued'
                   ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
       RETURNING *`,
    );
    return rows[0] ? toJob(rows[0]) : null;
  }

  /** Stores the agent's result; ignored unless the job is still running. */
  async complete(id: string, result: PcResult): Promise<boolean> {
    const { rows } = await this.db.query(
      `UPDATE pc_jobs SET state=$2, result=$3, finished_at=now()
       WHERE id=$1 AND state='running' RETURNING id`,
      [id, result.ok ? "done" : "failed", JSON.stringify(result)],
    );
    return rows.length === 1;
  }

  async heartbeat(info: AgentInfo): Promise<void> {
    await this.db.query(
      `INSERT INTO pc_agent_status(id,hostname,platform,home,version,last_seen)
       VALUES(1,$1,$2,$3,$4,now())
       ON CONFLICT(id) DO UPDATE SET hostname=$1, platform=$2, home=$3, version=$4, last_seen=now()`,
      [info.hostname, info.platform, info.home, info.version],
    );
  }

  async agentStatus(now = Date.now()): Promise<AgentStatus | null> {
    const { rows } = await this.db.query(
      "SELECT * FROM pc_agent_status WHERE id=1",
    );
    const r = rows[0];
    if (!r) return null;
    const lastSeen = new Date(String(r.last_seen));
    return {
      hostname: String(r.hostname),
      platform: String(r.platform),
      home: String(r.home),
      version: String(r.version),
      lastSeen: lastSeen.toISOString(),
      online: now - lastSeen.getTime() < ONLINE_MS,
    };
  }
}
