import { spawn } from "node:child_process";
import {
  mkdir,
  open,
  readdir,
  realpath,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import {
  PC_LIMITS,
  blockedPath,
  type PcJobRequest,
  type PcResult,
} from "@/domain/pc";

/** Folders skipped by find/search: huge and rarely what the owner means. */
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "$recycle.bin",
  "system volume information",
]);
const WALK_MAX_DEPTH = 10;
const WALK_MAX_ENTRIES = 50_000;
const WALK_MS = 15_000;
const SEARCH_FILE_BYTES = 1_000_000;

class OpError extends Error {}

function cap(text: string): { output: string; truncated: boolean } {
  return text.length > PC_LIMITS.outputChars
    ? { output: text.slice(0, PC_LIMITS.outputChars), truncated: true }
    : { output: text, truncated: false };
}

/** Absolute, non-credential path; the real (link-resolved) target is checked too. */
async function safePath(raw: string, mustExist = true): Promise<string> {
  if (!isAbsolute(raw)) throw new OpError("Kelias turi būti absoliutus.");
  // Only local drive paths: no \\host shares, \\?\ or \\.\ device paths.
  if (process.platform === "win32" && !/^[A-Za-z]:[\\/]/.test(raw))
    throw new OpError("Leidžiami tik vietinio disko keliai (pvz. C:\\...).");
  const full = resolve(raw);
  if (blockedPath(full))
    throw new OpError("Kelias užblokuotas: jame gali būti slaptažodžiai.");
  if (!mustExist) return full;
  const real = await realpath(full).catch(() => {
    throw new OpError("Kelias nerastas.");
  });
  if (blockedPath(real))
    throw new OpError("Kelias užblokuotas: jame gali būti slaptažodžiai.");
  return real;
}

function wildcard(pattern: string): (name: string) => boolean {
  const p = pattern.toLowerCase();
  if (!/[*?]/.test(p)) return (name) => name.toLowerCase().includes(p);
  const re = new RegExp(
    `^${p
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".")}$`,
  );
  return (name) => re.test(name.toLowerCase());
}

/** Bounded breadth-first walk that never enters credential folders. */
async function* walk(
  root: string,
): AsyncGenerator<{ path: string; name: string; dir: boolean }> {
  const started = Date.now();
  let seen = 0;
  const queue: { path: string; depth: number }[] = [{ path: root, depth: 0 }];
  while (queue.length) {
    const { path, depth } = queue.shift()!;
    let entries;
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (++seen > WALK_MAX_ENTRIES || Date.now() - started > WALK_MS) return;
      const full = join(path, e.name);
      if (blockedPath(full)) continue;
      const dir = e.isDirectory();
      yield { path: full, name: e.name, dir };
      if (dir && depth < WALK_MAX_DEPTH && !SKIP_DIRS.has(e.name.toLowerCase()))
        queue.push({ path: full, depth: depth + 1 });
    }
  }
}

async function list(path: string): Promise<string> {
  const dir = await safePath(path);
  const entries = (await readdir(dir, { withFileTypes: true }))
    .filter((e) => !blockedPath(join(dir, e.name)))
    .sort(
      (a, b) =>
        Number(b.isDirectory()) - Number(a.isDirectory()) ||
        a.name.localeCompare(b.name),
    );
  const lines = await Promise.all(
    entries.slice(0, PC_LIMITS.listEntries).map(async (e) => {
      if (e.isDirectory()) return `[DIR]  ${e.name}`;
      const s = await stat(join(dir, e.name)).catch(() => null);
      return `       ${e.name}${s ? `  ${s.size} B  ${s.mtime.toISOString().slice(0, 16)}` : ""}`;
    }),
  );
  const more =
    entries.length > PC_LIMITS.listEntries
      ? `\n…ir dar ${entries.length - PC_LIMITS.listEntries}`
      : "";
  return `${dir}\n${lines.join("\n")}${more}`;
}

async function read(path: string, offset = 0): Promise<string> {
  const file = await safePath(path);
  const info = await stat(file);
  if (info.isDirectory()) throw new OpError("Tai aplankas, ne failas.");
  const handle = await open(file, "r");
  try {
    const length = Math.max(
      0,
      Math.min(PC_LIMITS.readBytes, info.size - offset),
    );
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, offset);
    if (buffer.includes(0))
      throw new OpError(
        "Failas dvejetainis, jo perskaityti kaip teksto negalima.",
      );
    const end = offset + length;
    const note =
      end < info.size || offset > 0
        ? `(baitai ${offset}–${end} iš ${info.size}; tęsti nuo offset=${end})\n`
        : "";
    return note + buffer.toString("utf8");
  } finally {
    await handle.close();
  }
}

async function find(root: string, pattern: string): Promise<string> {
  const base = await safePath(root);
  const match = wildcard(pattern);
  const hits: string[] = [];
  for await (const e of walk(base)) {
    if (!match(e.name)) continue;
    hits.push(e.dir ? `[DIR] ${e.path}` : e.path);
    if (hits.length >= PC_LIMITS.findResults) break;
  }
  return hits.length ? hits.join("\n") : "Nieko nerasta.";
}

async function search(
  root: string,
  text: string,
  glob?: string,
): Promise<string> {
  const base = await safePath(root);
  const name = glob ? wildcard(glob) : () => true;
  const needle = text.toLowerCase();
  const hits: string[] = [];
  for await (const e of walk(base)) {
    if (e.dir || !name(e.name)) continue;
    const s = await stat(e.path).catch(() => null);
    if (!s || s.size > SEARCH_FILE_BYTES) continue;
    // A link's name says nothing about its target.
    const real = await realpath(e.path).catch(() => null);
    if (!real || blockedPath(real)) continue;
    const handle = await open(real, "r").catch(() => null);
    if (!handle) continue;
    try {
      const { buffer, bytesRead } = await handle.read(
        Buffer.alloc(s.size),
        0,
        s.size,
        0,
      );
      const content = buffer.subarray(0, bytesRead);
      if (content.subarray(0, 8000).includes(0)) continue;
      const lines = content.toString("utf8").split(/\r?\n/);
      for (const [i, line] of lines.entries()) {
        if (!line.toLowerCase().includes(needle)) continue;
        hits.push(`${e.path}:${i + 1}: ${line.trim().slice(0, 300)}`);
        if (hits.length >= PC_LIMITS.searchMatches) return hits.join("\n");
      }
    } finally {
      await handle.close();
    }
  }
  return hits.length ? hits.join("\n") : "Nieko nerasta.";
}

/** Real path of the deepest existing ancestor plus the not-yet-created rest. */
async function resolveExisting(path: string): Promise<string> {
  const rest: string[] = [];
  let current = path;
  for (;;) {
    const real = await realpath(current).catch(() => null);
    if (real) return rest.length ? join(real, ...rest.reverse()) : real;
    const parent = dirname(current);
    if (parent === current) return path;
    rest.push(basename(current));
    current = parent;
  }
}

async function write(path: string, content: string): Promise<string> {
  const file = await safePath(path, false);
  // Resolve the nearest existing ancestor first: a junction or 8.3 alias
  // (SSH~1 for .ssh) must not steer a new file into a credential folder.
  const real = await resolveExisting(file);
  if (blockedPath(real))
    throw new OpError("Kelias užblokuotas: jame gali būti slaptažodžiai.");
  await mkdir(dirname(real), { recursive: true });
  await writeFile(real, content, "utf8");
  return `Įrašyta ${Buffer.byteLength(content, "utf8")} B į ${real}`;
}

/** Runs PowerShell on Windows (sh elsewhere, for tests) with a hard timeout. */
function run(
  command: string,
  cwd: string | undefined,
  timeoutSec: number,
): Promise<PcResult> {
  return new Promise((done) => {
    const windows = process.platform === "win32";
    const child = windows
      ? spawn(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${command}`,
          ],
          { cwd, windowsHide: true },
        )
      : spawn("sh", ["-c", command], { cwd });
    let out = "";
    let timedOut = false;
    const append = (chunk: Buffer) => {
      if (out.length <= PC_LIMITS.outputChars) out += chunk.toString("utf8");
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timer = setTimeout(() => {
      timedOut = true;
      if (windows && child.pid)
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          windowsHide: true,
        });
      else child.kill("SIGKILL");
    }, timeoutSec * 1000);
    child.on("error", (error) => {
      clearTimeout(timer);
      done({ ok: false, output: `Nepavyko paleisti: ${error.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const { output, truncated } = cap(
        timedOut ? `${out}\n(sustabdyta po ${timeoutSec} s)` : out,
      );
      done({
        ok: !timedOut && code === 0,
        output: output || "(be išvesties)",
        exitCode: code,
        truncated,
      });
    });
  });
}

/** Executes one job on this PC; never throws, failures become results. */
export async function executeJob(job: PcJobRequest): Promise<PcResult> {
  try {
    switch (job.kind) {
      case "run": {
        const cwd = job.input.cwd ? await safePath(job.input.cwd) : undefined;
        return await run(
          job.input.command,
          cwd,
          job.input.timeoutSec ?? PC_LIMITS.defaultRunSeconds,
        );
      }
      case "list":
        return { ok: true, ...cap(await list(job.input.path)) };
      case "read":
        return {
          ok: true,
          ...cap(await read(job.input.path, job.input.offset)),
        };
      case "find":
        return {
          ok: true,
          ...cap(await find(job.input.root, job.input.pattern)),
        };
      case "search":
        return {
          ok: true,
          ...cap(await search(job.input.root, job.input.text, job.input.glob)),
        };
      case "write":
        return {
          ok: true,
          ...cap(await write(job.input.path, job.input.content)),
        };
    }
  } catch (error) {
    return {
      ok: false,
      output:
        error instanceof OpError
          ? error.message
          : `Klaida: ${error instanceof Error ? error.message : "nežinoma"}`,
    };
  }
}
