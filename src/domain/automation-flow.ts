/**
 * Turns an n8n workflow (nodes + connections) into a simple left-to-right
 * diagram the owner can read: what starts it, what it does, where it branches
 * and which steps change something outside. Node parameters (prompts,
 * addresses, credentials) are never copied into the result.
 */

export type StepKind = "trigger" | "ai" | "decision" | "action" | "data";

export interface FlowHelper {
  name: string;
  /** Plain role, e.g. "Modelis", "Atmintis", "Įrankis". */
  role: string;
  label: string;
  /** n8n node type id, e.g. "gmail"; picks a logo. Identifier only. */
  service: string;
}
export interface FlowStep {
  name: string;
  label: string;
  /** n8n node type id, e.g. "gmail"; picks a logo. Identifier only. */
  service: string;
  kind: StepKind;
  /** Sends, creates, changes or deletes something outside n8n. */
  writes: boolean;
  disabled: boolean;
  /** Which branch of the previous decision leads here, e.g. "Jei taip". */
  branch: string | null;
  /** The previous step, named only when several could precede this one. */
  after?: string | null;
  helpers: FlowHelper[];
}
export interface FlowEdge {
  from: string;
  to: string;
  /** Branch of a decision, e.g. "Jei taip"; null for a plain connection. */
  label: string | null;
}
export interface FlowGraph {
  columns: FlowStep[][];
  /** Connections between shown steps, in n8n's own order. */
  edges: FlowEdge[];
  truncated: boolean;
}
export interface FlowNodeInput {
  name: string;
  type: string;
  parameters?: Record<string, unknown>;
  disabled?: boolean;
}

export const MAX_FLOW_STEPS = 60;

const TRIGGERS: Record<string, string> = {
  formTrigger: "Užpildžius formą",
  webhook: "Gavus užklausą",
  scheduleTrigger: "Pagal grafiką",
  cron: "Pagal grafiką",
  manualTrigger: "Paleidus rankiniu būdu",
  chatTrigger: "Gavus žinutę",
  gmailTrigger: "Gavus laišką",
  emailReadImap: "Gavus laišką",
  telegramTrigger: "Gavus Telegram žinutę",
  slackTrigger: "Gavus Slack žinutę",
  executeWorkflowTrigger: "Iškvietus iš kitos eigos",
  errorTrigger: "Įvykus klaidai",
};
const DECISIONS: Record<string, string> = {
  if: "Patikrina sąlygą",
  switch: "Pasirenka kelią",
  filter: "Atrenka įrašus",
};
const AI: Record<string, string> = {
  agent: "AI agentas",
  chainLlm: "AI atsakymas",
  chainSummarization: "AI santrauka",
  textClassifier: "AI klasifikuoja",
  informationExtractor: "AI ištraukia duomenis",
  sentimentAnalysis: "AI įvertina nuotaiką",
};
const HELPERS: Record<string, string> = {
  lmChatAnthropic: "Anthropic (Claude)",
  lmChatOpenAi: "OpenAI",
  lmChatGoogleGemini: "Google Gemini",
  lmChatOllama: "Ollama",
  lmChatMistralCloud: "Mistral",
  memoryPostgresChat: "Postgres atmintis",
  memoryBufferWindow: "Trumpa atmintis",
  memoryRedisChat: "Redis atmintis",
};
const DATA: Record<string, string> = {
  set: "Paruošia duomenis",
  code: "Vykdo kodą",
  merge: "Sujungia duomenis",
  splitInBatches: "Eina per sąrašą",
  splitOut: "Išskaido sąrašą",
  aggregate: "Sugrupuoja",
  sort: "Surikiuoja",
  limit: "Apriboja kiekį",
  wait: "Palaukia",
  noOp: "Nieko nedaro",
  respondToWebhook: "Grąžina atsakymą",
  dateTime: "Tvarko datas",
  executeWorkflow: "Paleidžia kitą eigą",
};
const SERVICES: Record<string, string> = {
  gmail: "Gmail",
  googleSheets: "Google Sheets",
  googleDrive: "Google Drive",
  googleCalendar: "Google Calendar",
  googleDocs: "Google Docs",
  slack: "Slack",
  telegram: "Telegram",
  jira: "Jira",
  notion: "Notion",
  airtable: "Airtable",
  hubspot: "HubSpot",
  github: "GitHub",
  microsoftOutlook: "Outlook",
  microsoftEntra: "Microsoft Entra ID",
  postgres: "Postgres",
  httpRequest: "HTTP užklausa",
  emailSend: "El. laiškas",
};
/** Operation id → plain verb, and whether it changes something outside. */
const OPERATIONS: Record<string, [string, boolean]> = {
  send: ["siunčia", true],
  sendMessage: ["siunčia žinutę", true],
  reply: ["atsako", true],
  createDraft: ["paruošia juodraštį", true],
  post: ["paskelbia", true],
  create: ["sukuria", true],
  update: ["atnaujina", true],
  updateProfile: ["atnaujina profilį", true],
  append: ["prideda", true],
  appendOrUpdate: ["prideda arba atnaujina", true],
  upsert: ["prideda arba atnaujina", true],
  delete: ["ištrina", true],
  invite: ["pakviečia", true],
  upload: ["įkelia", true],
  move: ["perkelia", true],
  get: ["skaito", false],
  getAll: ["skaito", false],
  getMany: ["skaito", false],
  read: ["skaito", false],
  search: ["ieško", false],
  download: ["atsisiunčia", false],
};
const ROLES: Record<string, string> = {
  ai_languageModel: "Modelis",
  ai_memory: "Atmintis",
  ai_tool: "Įrankis",
  ai_outputParser: "Atsakymo formatas",
  ai_vectorStore: "Žinių bazė",
  ai_embedding: "Įterptiniai",
};
const IDENT = /^[A-Za-z]{1,40}$/;

/** The last part of an n8n type ("n8n-nodes-base.gmail" → "gmail"). */
export function serviceId(type: string): string {
  const id = String(type).split(".").pop() ?? "";
  return IDENT.test(id) ? id : "unknown";
}

function humanize(id: string) {
  const words = id.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[\s_-]+/);
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/** Plain-language description of one n8n node type, from identifiers only. */
export function describeNode(
  type: string,
  parameters: Record<string, unknown> = {},
): { kind: StepKind; label: string; writes: boolean } {
  const raw = String(type).split(".").pop() ?? "";
  const short = raw.endsWith("Tool") ? raw.slice(0, -4) : raw;
  if (TRIGGERS[short])
    return { kind: "trigger", label: TRIGGERS[short], writes: false };
  if (short.endsWith("Trigger")) {
    const source = short.slice(0, -7);
    return {
      kind: "trigger",
      label: `Įvykis: ${SERVICES[source] ?? humanize(source)}`,
      writes: false,
    };
  }
  if (DECISIONS[short])
    return { kind: "decision", label: DECISIONS[short], writes: false };
  if (AI[short]) return { kind: "ai", label: AI[short], writes: false };
  if (HELPERS[short])
    return { kind: "ai", label: HELPERS[short], writes: false };
  if (DATA[short]) return { kind: "data", label: DATA[short], writes: false };
  const service = SERVICES[short] ?? humanize(short);
  const op =
    typeof parameters.operation === "string" && IDENT.test(parameters.operation)
      ? OPERATIONS[parameters.operation]
      : undefined;
  const method =
    typeof parameters.method === "string" ? parameters.method : "GET";
  const writes =
    op?.[1] ??
    (short === "emailSend" ||
      (short === "httpRequest" && method !== "GET" && method !== "HEAD"));
  return {
    kind: "action",
    label: op ? `${service}: ${op[0]}` : service,
    writes,
  };
}

interface Edge {
  from: string;
  to: string;
  output: number;
}

/** Reads n8n's connection map defensively; malformed entries are skipped. */
function readConnections(connections: unknown) {
  const main: Edge[] = [];
  const helpers: { from: string; to: string; kind: string }[] = [];
  if (!connections || typeof connections !== "object") return { main, helpers };
  for (const [from, byType] of Object.entries(connections)) {
    if (!byType || typeof byType !== "object") continue;
    for (const [kind, outputs] of Object.entries(byType)) {
      if (!Array.isArray(outputs)) continue;
      outputs.forEach((targets, output) => {
        if (!Array.isArray(targets)) return;
        for (const t of targets) {
          const to = (t as { node?: unknown } | null)?.node;
          if (typeof to !== "string") continue;
          if (kind === "main") main.push({ from, to, output });
          else if (kind.startsWith("ai_")) helpers.push({ from, to, kind });
        }
      });
    }
  }
  return { main, helpers };
}

function branchLabel(type: string, output: number): string | null {
  const short = String(type).split(".").pop();
  if (short === "if") return output === 0 ? "Jei taip" : "Jei ne";
  if (short === "switch") return `Kelias ${output + 1}`;
  if (short === "filter") return output === 0 ? "Atrinkti" : "Atmesti";
  return null;
}

/** One plain sentence: how it starts, how big it is, what it changes. */
export function flowSummary(flow: FlowGraph): string {
  const steps = flow.columns.flat();
  const starts = [
    ...new Set(steps.filter((s) => s.kind === "trigger").map((s) => s.label)),
  ];
  const writes = [
    ...new Set(
      steps
        .filter((s) => s.writes && !s.disabled)
        .map((s) => s.label.split(":")[0]),
    ),
  ];
  const parts = [
    starts.length
      ? `Prasideda: ${starts.join(", ")}`
      : "Paleidžiama rankiniu būdu",
    `${steps.length} ${steps.length === 1 ? "žingsnis" : steps.length < 10 ? "žingsniai" : "žingsnių"}`,
    writes.length ? `keičia: ${writes.join(", ")}` : "nieko nekeičia išorėje",
  ];
  return parts.join(" · ");
}

export function buildFlow(
  nodes: FlowNodeInput[],
  connections: unknown,
): FlowGraph {
  const byName = new Map(nodes.map((n) => [n.name, n]));
  const { main, helpers } = readConnections(connections);
  const helperNames = new Set(helpers.map((h) => h.from));
  const stepsAll = nodes.filter((n) => !helperNames.has(n.name));
  const steps = stepsAll.slice(0, MAX_FLOW_STEPS);
  const kept = new Set(steps.map((n) => n.name));
  const edges = main.filter((e) => kept.has(e.from) && kept.has(e.to));

  const incoming = new Set(edges.map((e) => e.to));
  const triggers = steps.filter(
    (n) => describeNode(n.type, n.parameters).kind === "trigger",
  );
  const roots = triggers.length
    ? triggers
    : steps.filter((n) => !incoming.has(n.name));

  // Breadth-first from the starting steps; the first path to a step wins,
  // which also stops at loops.
  const depth = new Map<string, number>();
  const branch = new Map<string, string | null>();
  const parent = new Map<string, string>();
  const order: string[] = [];
  const queue = roots.map((n) => n.name);
  for (const r of queue) {
    depth.set(r, 0);
    branch.set(r, null);
    order.push(r);
  }
  while (queue.length) {
    const current = queue.shift()!;
    for (const e of edges.filter((x) => x.from === current)) {
      if (depth.has(e.to)) continue;
      depth.set(e.to, depth.get(current)! + 1);
      parent.set(e.to, current);
      branch.set(e.to, branchLabel(byName.get(current)!.type, e.output));
      order.push(e.to);
      queue.push(e.to);
    }
  }
  // Steps no start reaches are shown after everything else.
  const deepest = Math.max(-1, ...depth.values());
  for (const n of steps)
    if (!depth.has(n.name)) {
      depth.set(n.name, deepest + 1);
      branch.set(n.name, null);
      order.push(n.name);
    }

  const columns: FlowStep[][] = [];
  for (const name of order) {
    const n = byName.get(name)!;
    const d = describeNode(n.type, n.parameters);
    const col = depth.get(name)!;
    (columns[col] ??= []).push({
      name: n.name,
      service: serviceId(n.type),
      label: d.label,
      kind: d.kind,
      writes: d.writes,
      disabled: n.disabled === true,
      branch: branch.get(name) ?? null,
      helpers: helpers
        .filter((h) => h.to === name && byName.has(h.from))
        .map((h) => {
          const helper = byName.get(h.from)!;
          return {
            name: helper.name,
            service: serviceId(helper.type),
            role: ROLES[h.kind] ?? "Pagalbininkas",
            label: describeNode(helper.type, helper.parameters).label,
          };
        }),
    });
  }
  // Name the previous step only where the picture alone is ambiguous: the
  // column before holds several steps (e.g. both branches of a decision).
  columns.forEach((column, i) => {
    if (i === 0 || (columns[i - 1]?.length ?? 0) < 2) return;
    for (const step of column) step.after = parent.get(step.name) ?? null;
  });
  return {
    columns: columns.filter(Boolean),
    edges: edges.map((e) => ({
      from: e.from,
      to: e.to,
      label: branchLabel(byName.get(e.from)!.type, e.output),
    })),
    truncated: stepsAll.length > steps.length,
  };
}
