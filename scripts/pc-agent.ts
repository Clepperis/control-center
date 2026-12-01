/**
 * PC agent: runs on the owner's computer, connects OUT to Control Center and
 * executes approved jobs (files and PowerShell). No inbound port is opened.
 *
 *   npm run pc-agent -- setup https://<control-center-host>   (once)
 *   npm run pc-agent                                          (keep running)
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir, hostname, platform } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { pcJobSchema } from "../src/domain/pc";
import { executeJob } from "../src/pc-agent/ops";

const VERSION = "1";
const CONFIG_DIR = join(homedir(), ".control-center");
const CONFIG_FILE = join(CONFIG_DIR, "pc-agent.json");
const POLL_TIMEOUT_MS = 40_000;
const MAX_BACKOFF_MS = 60_000;

const configSchema = z.object({
  url: z
    .url()
    .refine(
      (u) =>
        u.startsWith("https://") ||
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u.replace(/\/$/, "")),
      "Naudokite https:// adresą.",
    ),
  token: z.string().min(32),
});
type Config = z.infer<typeof configSchema>;

const say = (text: string) => process.stdout.write(`${text}\n`);

async function setup(url: string | undefined) {
  const token = randomBytes(32).toString("base64url");
  const config = configSchema.parse({ url: url?.replace(/\/$/, ""), token });
  await mkdir(CONFIG_DIR, { recursive: true });
  await writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), {
    mode: 0o600,
  });
  say(`Konfigūracija įrašyta: ${CONFIG_FILE}`);
  say("Serverio aplinkoje nustatykite šį raktą (jis rodomas tik dabar):");
  say(`PC_AGENT_TOKEN=${token}`);
}

async function loadConfig(): Promise<Config> {
  try {
    return configSchema.parse(JSON.parse(await readFile(CONFIG_FILE, "utf8")));
  } catch {
    throw new Error(
      `Nėra tinkamos konfigūracijos ${CONFIG_FILE}. Paleiskite: npm run pc-agent -- setup https://<adresas>`,
    );
  }
}

async function call(config: Config, body: unknown): Promise<unknown> {
  const response = await fetch(`${config.url}/api/pc/agent`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
    redirect: "error",
  });
  if (response.status === 401) throw new Error("Raktas netinka (401).");
  if (!response.ok) throw new Error(`Serveris atsakė ${response.status}.`);
  return response.json();
}

const pollReply = z.object({
  job: z
    .object({ id: z.uuid(), kind: z.string(), input: z.unknown() })
    .nullable(),
});

async function main() {
  if (process.argv[2] === "setup") return setup(process.argv[3]);
  const config = await loadConfig();
  const info = {
    hostname: hostname(),
    platform: platform(),
    home: homedir(),
    version: VERSION,
  };
  say(`PC agentas prisijungia prie ${config.url}. Sustabdyti: Ctrl+C.`);
  let backoff = 1000;
  let connected = false;
  for (;;) {
    try {
      const { job } = pollReply.parse(await call(config, { op: "poll", info }));
      backoff = 1000;
      if (!connected) say("Prisijungta. Laukiu užduočių.");
      connected = true;
      if (!job) continue;
      // Inputs may hold private text; the console shows only the kind.
      say(`→ ${job.kind} (${job.id.slice(0, 8)})`);
      // Re-validate locally: the PC never trusts the server's job shape.
      const request = pcJobSchema.safeParse({
        kind: job.kind,
        input: job.input,
      });
      const result = request.success
        ? await executeJob(request.data)
        : { ok: false, output: "Netinkama užduotis." };
      await call(config, { op: "result", jobId: job.id, result });
      say(`  ${result.ok ? "OK" : "KLAIDA"}`);
    } catch (error) {
      connected = false;
      say(`Ryšio klaida: ${error instanceof Error ? error.message : error}`);
      await new Promise((r) => setTimeout(r, backoff));
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    }
  }
}

main().catch((error) => {
  say(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
