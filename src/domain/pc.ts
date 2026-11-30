import { z } from "zod";

/** Job kinds the PC agent can run. Reads run at once; the rest need the owner. */
export const PC_KINDS = [
  "list",
  "read",
  "find",
  "search",
  "write",
  "run",
] as const;
export type PcKind = (typeof PC_KINDS)[number];
export const READ_KINDS: ReadonlySet<PcKind> = new Set([
  "list",
  "read",
  "find",
  "search",
]);
export const needsApproval = (kind: PcKind) => !READ_KINDS.has(kind);

export const PC_LIMITS = {
  outputChars: 60_000,
  readBytes: 100_000,
  writeChars: 200_000,
  listEntries: 500,
  findResults: 200,
  searchMatches: 100,
  maxRunSeconds: 600,
  defaultRunSeconds: 120,
} as const;

const path = z.string().trim().min(1).max(1000);
const inputs = {
  list: z.object({ path }).strict(),
  read: z.object({ path, offset: z.number().int().min(0).optional() }).strict(),
  find: z
    .object({ root: path, pattern: z.string().trim().min(1).max(200) })
    .strict(),
  search: z
    .object({
      root: path,
      text: z.string().min(1).max(200),
      glob: z.string().trim().min(1).max(100).optional(),
    })
    .strict(),
  write: z
    .object({ path, content: z.string().max(PC_LIMITS.writeChars) })
    .strict(),
  run: z
    .object({
      command: z.string().trim().min(1).max(4000),
      cwd: path.optional(),
      timeoutSec: z
        .number()
        .int()
        .min(1)
        .max(PC_LIMITS.maxRunSeconds)
        .optional(),
    })
    .strict(),
};
export const pcJobSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("list"), input: inputs.list }).strict(),
  z.object({ kind: z.literal("read"), input: inputs.read }).strict(),
  z.object({ kind: z.literal("find"), input: inputs.find }).strict(),
  z.object({ kind: z.literal("search"), input: inputs.search }).strict(),
  z.object({ kind: z.literal("write"), input: inputs.write }).strict(),
  z.object({ kind: z.literal("run"), input: inputs.run }).strict(),
]);
export type PcJobRequest = z.infer<typeof pcJobSchema>;

export const pcResultSchema = z
  .object({
    ok: z.boolean(),
    output: z.string().max(PC_LIMITS.outputChars + 500),
    exitCode: z.number().int().nullable().optional(),
    truncated: z.boolean().optional(),
  })
  .strict();
export type PcResult = z.infer<typeof pcResultSchema>;

export type PcJobState =
  | "awaiting_approval"
  | "queued"
  | "running"
  | "done"
  | "failed"
  | "rejected"
  | "expired";
export const FINISHED_STATES: ReadonlySet<PcJobState> = new Set([
  "done",
  "failed",
  "rejected",
  "expired",
]);
export interface PcJob {
  id: string;
  sessionId: string | null;
  toolCallId: string | null;
  kind: PcKind;
  input: PcJobRequest["input"];
  state: PcJobState;
  result: PcResult | null;
  createdAt: string;
  finishedAt: string | null;
}

/** Tool names the model sees, mapped to job kinds. */
export const TOOL_KIND: Readonly<Record<string, PcKind>> = {
  list_dir: "list",
  read_file: "read",
  find_files: "find",
  search_text: "search",
  write_file: "write",
  run_command: "run",
};

const RESERVED_DEVICE =
  /^(con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(\..*)?$/;

/**
 * Path forms that escape name-based checks or reach the network: UNC/WebDAV
 * shares (\\host\share leaks the Windows login hash), \\?\ and \\.\ device
 * paths, alternate data streams (file::$DATA) and reserved device names.
 */
export function unsafePathShape(raw: string): string | null {
  const p = raw.replace(/\\/g, "/");
  if (p.startsWith("//")) return "network";
  // A colon is only valid right after a drive letter.
  if (p.slice(2).includes(":") || (p.includes(":") && !/^[A-Za-z]:/.test(p)))
    return "stream";
  const segments = p.split("/").filter(Boolean);
  if (
    segments.some((s) =>
      RESERVED_DEVICE.test(s.toLowerCase().replace(/[. ]+$/, "")),
    )
  )
    return "device";
  return null;
}

/** Bidi overrides and zero-width characters can disguise a command or path. */
export function hasInvisible(text: string): boolean {
  return /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u.test(text);
}

/**
 * Credential stores the AI never reads, lists or overwrites, even though the
 * owner granted the whole disk. An approved command can still reach them.
 * Returns a short reason, or null when the path is allowed.
 */
export function blockedPath(raw: string): string | null {
  const shape = unsafePathShape(raw);
  if (shape) return shape;
  const p = raw.replace(/\\/g, "/").toLowerCase();
  // Windows ignores trailing dots/spaces: ".ssh." opens ".ssh".
  const segments = p
    .split("/")
    .filter(Boolean)
    .map((s) => s.replace(/[. ]+$/, "") || s);
  const name = segments.at(-1) ?? "";
  const dirs = new Set(segments);
  for (const d of [
    ".ssh",
    ".gnupg",
    ".aws",
    ".azure",
    ".kube",
    ".control-center",
    ".codex",
    "gcloud",
  ])
    if (dirs.has(d)) return "credentials";
  const joined = `/${segments.join("/")}`;
  if (
    /\/microsoft\/(credentials|protect|vault)(\/|$)/.test(joined) ||
    /\/windows\/system32\/config(\/|$)/.test(joined) ||
    /\/\.git\/config$/.test(joined) ||
    /\/gh\/hosts\.yml$/.test(joined)
  )
    return "credentials";
  if (
    (/^\.env(\..+)?$/.test(name) || /\.env$/.test(name)) &&
    !/\.(example|sample|template)$/.test(name)
  )
    return "secrets";
  if (
    /^(id_rsa|id_ed25519|id_ecdsa|id_dsa)/.test(name) ||
    /\.(pem|key|pfx|p12|kdbx|ppk|tfstate)$/.test(name) ||
    [
      "consolehost_history.txt",
      ".bash_history",
      ".zsh_history",
      ".pgpass",
      "cookies.sqlite",
      "signons.sqlite",
      "wallet.dat",
      "auth.json",
      ".git-credentials",
      ".netrc",
      "_netrc",
      ".npmrc",
      ".pypirc",
      "credentials",
      "credentials.json",
      ".credentials.json",
      "login data",
      "login data for account",
      "cookies",
      "web data",
      "local state",
      "key3.db",
      "key4.db",
      "logins.json",
      "cert9.db",
    ].includes(name)
  )
    return "credentials";
  if (name === "config.json" && dirs.has(".docker")) return "credentials";
  return null;
}

/** One-line description of a job for approval cards and the transcript. */
export function describeJob(job: PcJobRequest): string {
  switch (job.kind) {
    case "list":
      return `Aplanko turinys: ${job.input.path}`;
    case "read":
      return `Skaityti failą: ${job.input.path}`;
    case "find":
      return `Ieškoti failų „${job.input.pattern}“ aplanke ${job.input.root}`;
    case "search":
      return `Ieškoti teksto „${job.input.text}“ aplanke ${job.input.root}`;
    case "write":
      return `Rašyti failą: ${job.input.path} (${job.input.content.length} simb.)`;
    case "run":
      return `Vykdyti komandą${job.input.cwd ? ` (${job.input.cwd})` : ""}: ${job.input.command}`;
  }
}

/** OpenAI-style tool definitions offered to the model. */
export const PC_TOOLS = [
  {
    type: "function",
    function: {
      name: "list_dir",
      description: "List a directory on the owner's Windows PC.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "Absolute path" } },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: `Read a text file (up to ${PC_LIMITS.readBytes} bytes from offset).`,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Absolute path" },
          offset: { type: "integer", minimum: 0 },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find_files",
      description:
        "Find files/folders under root whose name matches pattern (* and ? wildcards, otherwise substring).",
      parameters: {
        type: "object",
        properties: {
          root: { type: "string" },
          pattern: { type: "string" },
        },
        required: ["root", "pattern"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_text",
      description:
        "Search text files under root for a case-insensitive string; optional file-name glob like *.ts.",
      parameters: {
        type: "object",
        properties: {
          root: { type: "string" },
          text: { type: "string" },
          glob: { type: "string" },
        },
        required: ["root", "text"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Create or overwrite a UTF-8 text file. The owner must approve it first.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          content: { type: "string" },
        },
        required: ["path", "content"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_command",
      description:
        "Run a Windows PowerShell command. The owner must approve it first.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string" },
          cwd: { type: "string" },
          timeoutSec: {
            type: "integer",
            minimum: 1,
            maximum: PC_LIMITS.maxRunSeconds,
          },
        },
        required: ["command"],
        additionalProperties: false,
      },
    },
  },
] as const;
