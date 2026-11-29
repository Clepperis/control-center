import { errorLabels, type Run } from "./orchestration";

/** A run as the UI receives it, with an optional Paperclip link. */
export type DisplayRun = Run & { taskUrl?: string | null };

/** The four questions the owner asks: mine to do, moving, stuck, done. */
export type TaskBucket = "mine" | "active" | "attention" | "done";
export const BUCKETS: { id: TaskBucket | "all"; label: string }[] = [
  { id: "mine", label: "Laukia tavęs" },
  { id: "active", label: "Vyksta" },
  { id: "attention", label: "Reikia dėmesio" },
  { id: "done", label: "Baigta" },
  { id: "all", label: "Visos" },
];
export const STAGES = [
  "Planas",
  "Patvirtinta",
  "Vykdoma",
  "Peržiūra",
  "Baigta",
] as const;
export type TaskAction = "confirm" | "refresh" | "stop";

/** One task card, whatever produced it (a delegated run or demo data). */
export interface TaskView {
  id: string;
  title: string;
  /** Why it exists: the objective or the project. */
  context: string;
  bucket: TaskBucket;
  statusLabel: string;
  /** Index into STAGES. */
  stage: number;
  /** The current stage went wrong (failed, blocked, cancelled). */
  problem: boolean;
  who: string;
  /** One plain sentence: what happens next. */
  next: string;
  detail: string | null;
  criteria: string[];
  comments: string[];
  updatedAt: string | null;
  conversationId: string | null;
  externalUrl: string | null;
  actions: TaskAction[];
  /** Live runs need the plan hash to confirm exactly what was shown. */
  planHash?: string;
}

const STATE: Record<
  Run["state"],
  { bucket: TaskBucket; stage: number; problem: boolean; label: string }
> = {
  awaiting_confirmation: {
    bucket: "mine",
    stage: 0,
    problem: false,
    label: "Laukia tavo patvirtinimo",
  },
  delegating: {
    bucket: "active",
    stage: 1,
    problem: false,
    label: "Perduodama agentui",
  },
  delegated: {
    bucket: "active",
    stage: 1,
    problem: false,
    label: "Perduota agentui",
  },
  running: { bucket: "active", stage: 2, problem: false, label: "Vykdoma" },
  review: { bucket: "active", stage: 3, problem: false, label: "Peržiūrima" },
  completed: { bucket: "done", stage: 4, problem: false, label: "Baigta" },
  failed: { bucket: "attention", stage: 2, problem: true, label: "Nepavyko" },
  blocked: {
    bucket: "attention",
    stage: 2,
    problem: true,
    label: "Sustojo",
  },
  cancelled: { bucket: "done", stage: 0, problem: true, label: "Atšaukta" },
};

function nextStep(run: DisplayRun): string {
  switch (run.state) {
    case "awaiting_confirmation":
      return "Peržiūrėkite planą ir patvirtinkite – tik tada agentas pradės.";
    case "delegating":
    case "delegated":
      return "Užduotis perduodama Paperclip agentui. Nieko daryti nereikia.";
    case "running":
      return "Agentas dirba. Rezultatas atsiras čia, kai jis baigs.";
    case "review":
      return "Agentas tikrina savo darbą prieš užbaigdamas.";
    case "completed":
      return "Baigta. Peržiūrėkite rezultatą ir, jei reikia, parašykite pokalbyje.";
    case "failed":
      return `Nepavyko: ${errorLabels[run.errorCode ?? ""] ?? "nežinoma klaida"}. Atnaujinkite arba paklauskite pokalbyje.`;
    case "blocked":
      return "Agentas laukia sprendimo Paperclip'e. Atverkite Paperclip arba paklauskite pokalbyje.";
    case "cancelled":
      return "Užduotis atšaukta. Jei vis dar reikia, paprašykite naujo plano pokalbyje.";
  }
}

export function fromRun(run: DisplayRun): TaskView {
  const s = STATE[run.state];
  const actions: TaskAction[] =
    run.state === "awaiting_confirmation"
      ? ["confirm"]
      : ["delegating", "delegated", "running", "review"].includes(run.state)
        ? ["refresh", "stop"]
        : run.state === "cancelled"
          ? []
          : ["refresh"];
  return {
    id: run.id,
    title: run.plan.title,
    context: run.plan.objective,
    bucket: s.bucket,
    statusLabel: s.label,
    stage: s.stage,
    problem: s.problem,
    who: run.plan.agentName ?? "Paperclip parinks agentą",
    next: nextStep(run),
    detail: run.result?.description ?? run.plan.boundedTask,
    criteria: run.plan.completionCriteria,
    comments: run.result?.comments ?? [],
    updatedAt: run.syncedAt ?? run.confirmedAt ?? run.createdAt,
    conversationId: run.conversationId,
    externalUrl: run.taskUrl ?? null,
    actions,
    planHash: run.planHash,
  };
}

export function bucketCounts(
  tasks: TaskView[],
): Record<TaskBucket | "all", number> {
  const counts = { mine: 0, active: 0, attention: 0, done: 0, all: 0 };
  for (const t of tasks) {
    counts[t.bucket] += 1;
    counts.all += 1;
  }
  return counts;
}

/** Open on what needs the owner first; otherwise show everything. */
export function defaultBucket(tasks: TaskView[]): TaskBucket | "all" {
  const counts = bucketCounts(tasks);
  if (counts.mine) return "mine";
  if (counts.attention) return "attention";
  return "all";
}
