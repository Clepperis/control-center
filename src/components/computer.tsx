"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeading } from "./dashboard";
import { hasInvisible, type PcJob, type PcJobState } from "@/domain/pc";
import type { SessionView } from "@/server/pc/assistant";
import type { AgentStatus } from "@/server/pc/store";

interface PcState {
  agent: AgentStatus | null;
  session: SessionView | null;
  manual: PcJob[];
}

const ACTIVE_POLL_MS = 1500;
const IDLE_POLL_MS = 5000;

async function post(body: unknown) {
  const response = await fetch("/api/pc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? "Nepavyko.");
  return value;
}

const JOB_LABEL: Record<PcJobState, [string, string]> = {
  awaiting_approval: ["Laukia jūsų", "badge-warning"],
  queued: ["Eilėje", "badge-muted"],
  running: ["Vykdoma", "badge-accent"],
  done: ["Atlikta", "badge-positive"],
  failed: ["Klaida", "badge-danger"],
  rejected: ["Atmesta", "badge-muted"],
  expired: ["Nebeaktualu", "badge-muted"],
};

function JobBadge({ state }: { state: PcJobState }) {
  const [label, tone] = JOB_LABEL[state];
  return <span className={`badge ${tone}`}>{label}</span>;
}

/** What exactly will run, shown before the owner approves it. */
function JobDetails({ job }: { job: PcJob }) {
  const input = job.input as Record<string, unknown>;
  const body =
    job.kind === "write"
      ? String(input.content ?? "")
      : job.kind === "run"
        ? String(input.command ?? "")
        : null;
  if (body === null) return null;
  const where = String(input.path ?? input.cwd ?? "");
  return (
    <>
      {where && (
        <p className="text-xs">
          {job.kind === "write" ? "Failas" : "Aplankas"}:{" "}
          <code className="pc-mono">{where}</code>
        </p>
      )}
      {hasInvisible(body + where) && (
        <p className="notice notice-warning">
          Yra paslėptų simbolių – tekstas gali atrodyti kitaip, nei veiks.
          Geriau atmesti.
        </p>
      )}
      {/* The whole text, scrollable: never approve an unseen tail. */}
      <pre className="pc-output" aria-label="Visas veiksmo turinys">
        {body}
      </pre>
    </>
  );
}

function Output({ job }: { job: PcJob }) {
  if (!job.result) return null;
  return (
    <details open={job.kind === "run" || !job.result.ok}>
      <summary className="muted text-xs">
        Rezultatas
        {job.result.exitCode !== undefined && job.result.exitCode !== null
          ? ` (exit ${job.result.exitCode})`
          : ""}
      </summary>
      <pre className="pc-output">{job.result.output}</pre>
    </details>
  );
}

function AgentCard({ agent }: { agent: AgentStatus | null }) {
  if (!agent)
    return (
      <section className="panel pc-card">
        <h2 className="section-title">Kompiuteris neprijungtas</h2>
        <p className="text-sm">
          Savo kompiuteryje, Control Center projekto aplanke, paleiskite PC
          agentą. Instrukcija – <code>docs/PC-AGENT.md</code>.
        </p>
      </section>
    );
  return (
    <section className="panel pc-card status-row">
      <span
        className={`status-dot ${agent.online ? "status-dot-ok" : ""}`}
        aria-hidden
      />
      <div>
        <p className="text-sm">
          {agent.hostname} – {agent.online ? "prisijungęs" : "neprisijungęs"}
        </p>
        <p className="muted text-xs">
          Paskutinį kartą matytas{" "}
          {new Date(agent.lastSeen).toLocaleString("lt-LT")}
        </p>
      </div>
    </section>
  );
}

function Assistant({
  session,
  busy,
  act,
}: {
  session: SessionView | null;
  busy: boolean;
  act: (body: unknown) => Promise<unknown>;
}) {
  const [text, setText] = useState("");
  const working = session?.state === "working" || session?.state === "waiting";
  return (
    <section className="pc-section">
      <div className="pc-head">
        <h2 className="section-title">AI asistentas</h2>
        <button
          type="button"
          className="button button-small"
          disabled={busy || working}
          onClick={() => act({ action: "new" })}
        >
          Nauja sesija
        </button>
      </div>
      <p className="muted text-xs">
        Failus skaito pats. Kiekvieną failo rašymą ir komandą pirmiau
        patvirtinate jūs.
      </p>
      <ol className="pc-log">
        {session?.items.map((item, i) => (
          <li key={i} className={`pc-item pc-${item.type}`}>
            {item.type === "tool" ? (
              <div className="panel">
                <div className="pc-head">
                  <span className="text-sm">{item.description}</span>
                  {item.job && <JobBadge state={item.job.state} />}
                </div>
                {item.job?.state === "awaiting_approval" && (
                  <>
                    <JobDetails job={item.job} />
                    <div className="lesson-actions">
                      <button
                        type="button"
                        className="button button-primary"
                        disabled={busy}
                        onClick={() =>
                          act({
                            action: "decide",
                            jobId: item.job!.id,
                            decision: "approve",
                          })
                        }
                      >
                        Patvirtinti
                      </button>
                      <button
                        type="button"
                        className="button"
                        disabled={busy}
                        onClick={() =>
                          act({
                            action: "decide",
                            jobId: item.job!.id,
                            decision: "reject",
                          })
                        }
                      >
                        Atmesti
                      </button>
                    </div>
                  </>
                )}
                {item.job && <Output job={item.job} />}
              </div>
            ) : (
              <p className="pc-text">{item.text}</p>
            )}
          </li>
        ))}
      </ol>
      {session?.error && <p className="notice">{session.error}</p>}
      {working && <p className="muted text-sm">Dirbama…</p>}
      <form
        className="pc-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const value = text.trim();
          if (!value) return;
          let id = session?.id;
          if (!id) {
            const created = (await act({ action: "new" })) as {
              session?: SessionView;
            } | null;
            id = created?.session?.id;
          }
          if (id && (await act({ action: "send", sessionId: id, text: value })))
            setText("");
        }}
      >
        <label htmlFor="pc-ask" className="sr-only">
          Užduotis kompiuteriui
        </label>
        <textarea
          id="pc-ask"
          className="input"
          rows={3}
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Pvz., surask Downloads aplanke didžiausius failus."
        />
        <button
          type="submit"
          className="button button-primary"
          disabled={busy || working}
        >
          Siųsti
        </button>
      </form>
    </section>
  );
}

function Terminal({
  jobs,
  busy,
  act,
}: {
  jobs: PcJob[];
  busy: boolean;
  act: (body: unknown) => Promise<unknown>;
}) {
  const [command, setCommand] = useState("");
  const [cwd, setCwd] = useState("");
  return (
    <section className="pc-section">
      <h2 className="section-title">Terminalas (PowerShell)</h2>
      <p className="muted text-xs">
        Jūsų pačių įvesta komanda vykdoma iškart, be AI.
      </p>
      <form
        className="pc-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!command.trim()) return;
          const job = {
            kind: "run",
            input: { command, ...(cwd.trim() ? { cwd: cwd.trim() } : {}) },
          };
          if (await act({ action: "job", job })) setCommand("");
        }}
      >
        <label htmlFor="pc-cwd" className="sr-only">
          Aplankas
        </label>
        <input
          id="pc-cwd"
          className="input"
          value={cwd}
          onChange={(e) => setCwd(e.target.value)}
          placeholder="Aplankas (nebūtina), pvz. C:\Users\…\Documents"
        />
        <label htmlFor="pc-command" className="sr-only">
          Komanda
        </label>
        <input
          id="pc-command"
          className="input pc-mono"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder="Get-ChildItem"
        />
        <button type="submit" className="button" disabled={busy}>
          Vykdyti
        </button>
      </form>
      <ol className="pc-log">
        {jobs.map((job) => (
          <li key={job.id} className="panel pc-item">
            <div className="pc-head">
              <code className="pc-mono text-sm">
                {String(
                  (job.input as { command?: string }).command ?? job.kind,
                )}
              </code>
              <JobBadge state={job.state} />
            </div>
            <Output job={job} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The owner's PC: an AI assistant like Claude Code plus a direct terminal. */
export function ComputerWorkspace({ live }: { live: boolean }) {
  const [state, setState] = useState<PcState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const advancing = useRef(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/pc", { cache: "no-store" });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error ?? "Nepavyko gauti būsenos.");
    setState(value);
  }, []);

  const act = useCallback(
    async (body: unknown) => {
      setBusy(true);
      try {
        const value = await post(body);
        setError("");
        await load();
        return value;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Nepavyko.");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  const session = state?.session ?? null;
  const sessionId = session?.id ?? null;
  const active = session?.state === "working" || session?.state === "waiting";
  const running = !!state?.manual.some(
    (j) => j.state === "queued" || j.state === "running",
  );

  useEffect(() => {
    if (!live) return;
    let stop = false;
    const tick = async () => {
      try {
        if (active && sessionId && !advancing.current) {
          advancing.current = true;
          try {
            await post({ action: "advance", sessionId });
          } finally {
            advancing.current = false;
          }
        }
        await load();
      } catch (e) {
        if (!stop)
          setError(e instanceof Error ? e.message : "Nepavyko gauti būsenos.");
      }
    };
    const timer = setInterval(
      tick,
      active || running ? ACTIVE_POLL_MS : IDLE_POLL_MS,
    );
    queueMicrotask(tick);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [live, active, running, sessionId, load]);

  return (
    <>
      <PageHeading
        eyebrow="Įrankiai"
        title="Kompiuteris"
        description="AI skaito jūsų kompiuterio failus ir siūlo komandas – kaip Claude Code. Rašymą ir komandas patvirtinate jūs."
      />
      {!live ? (
        <p className="notice">
          Kompiuterio prieiga veikia tik su PostgreSQL duomenų baze
          (DATA_MODE=live).
        </p>
      ) : (
        <div className="pc-workspace">
          {error && <p className="notice">{error}</p>}
          <AgentCard agent={state?.agent ?? null} />
          <Assistant session={session} busy={busy} act={act} />
          <Terminal jobs={state?.manual ?? []} busy={busy} act={act} />
        </div>
      )}
    </>
  );
}
