"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowSquareOut,
  ArrowsClockwise,
  Check,
  CheckCircle,
  Circle,
  Stop,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { STAGES, type TaskAction, type TaskView } from "@/domain/task-view";
import { TaskChat } from "./task-chat";

const ACTION: Record<TaskAction, { label: string; icon: typeof Check }> = {
  confirm: { label: "Patvirtinti planą", icon: Check },
  refresh: { label: "Atnaujinti būseną", icon: ArrowsClockwise },
  stop: { label: "Sustabdyti", icon: Stop },
};

/** Planas → Patvirtinta → Vykdoma → Peržiūra → Baigta, like Muse's step log. */
export function StageTrack({ task }: { task: TaskView }) {
  return (
    <ol className="ts-stages" aria-label="Užduoties eiga">
      {STAGES.map((label, i) => {
        const state =
          i < task.stage
            ? "done"
            : i === task.stage
              ? task.problem
                ? "problem"
                : task.stage === STAGES.length - 1
                  ? "done"
                  : "current"
              : "todo";
        const Icon =
          state === "done"
            ? CheckCircle
            : state === "problem"
              ? WarningCircle
              : Circle;
        return (
          <li
            key={label}
            className={`ts-stage ts-stage-${state}`}
            aria-current={state === "current" ? "step" : undefined}
          >
            <Icon
              size={18}
              weight={state === "todo" ? "regular" : "fill"}
              aria-hidden
            />
            <span>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Task details: a bottom sheet on phones, a side panel on wide screens.
 * Overview shows the plan and the agent's notes; Pokalbis continues the
 * task's own conversation.
 */
export function TaskSheet({
  task,
  live,
  onClose,
}: {
  task: TaskView | null;
  live: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"overview" | "chat">("overview");
  const [busy, setBusy] = useState<TaskAction | null>(null);
  const [notice, setNotice] = useState("");

  async function act(action: TaskAction) {
    if (!task) return;
    setNotice("");
    if (!live) {
      setNotice("Demonstracijoje veiksmai nevykdomi.");
      return;
    }
    setBusy(action);
    try {
      const response = await fetch(`/api/runs/${task.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "confirm"
            ? { action, planHash: task.planHash }
            : { action },
        ),
      });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error ?? "Veiksmas nepavyko.");
      setNotice(
        action === "confirm"
          ? "Patvirtinta. Agentas netrukus pradės."
          : action === "stop"
            ? "Sustabdyta Control Center pusėje."
            : "Būsena atnaujinta.",
      );
      router.refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Veiksmas nepavyko.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog.Root
      open={!!task}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
          setTab("overview");
          setNotice("");
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content className="ts-sheet">
          {task ? (
            <>
              <span className="ts-handle" aria-hidden />
              <header className="ts-head">
                <span className={`tb-pill tb-pill-${task.bucket}`}>
                  {task.statusLabel}
                </span>
                <Dialog.Close className="icon-button" aria-label="Uždaryti">
                  <X size={18} />
                </Dialog.Close>
              </header>
              <Dialog.Title className="ts-title">{task.title}</Dialog.Title>
              <Dialog.Description className="ts-meta">
                {task.context} · {task.who}
              </Dialog.Description>
              <StageTrack task={task} />
              <section className={`ts-next ts-next-${task.bucket}`}>
                <h3>Kas toliau</h3>
                <p>{task.next}</p>
                {task.actions.length || task.externalUrl ? (
                  <div className="ts-actions">
                    {task.actions.map((a) => {
                      const { label, icon: Icon } = ACTION[a];
                      return (
                        <button
                          key={a}
                          type="button"
                          className={`button ${a === "confirm" ? "button-primary" : ""}`}
                          disabled={busy !== null}
                          onClick={() => act(a)}
                        >
                          <Icon size={15} />
                          {busy === a ? "Vykdoma…" : label}
                        </button>
                      );
                    })}
                    {task.externalUrl ? (
                      <a
                        className="button"
                        href={task.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Atverti Paperclip
                        <ArrowSquareOut size={14} />
                      </a>
                    ) : null}
                  </div>
                ) : null}
                {notice ? (
                  <p className="ts-notice" role="status">
                    {notice}
                  </p>
                ) : null}
              </section>
              <div
                className="ts-tabs"
                role="tablist"
                aria-label="Užduoties dalys"
              >
                {(
                  [
                    ["overview", "Apžvalga"],
                    ["chat", "Pokalbis"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    id={`ts-tab-${id}`}
                    aria-selected={tab === id}
                    aria-controls={`ts-panel-${id}`}
                    onClick={() => setTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {tab === "overview" ? (
                <div
                  className="ts-panel"
                  role="tabpanel"
                  id="ts-panel-overview"
                  aria-labelledby="ts-tab-overview"
                >
                  {task.detail ? (
                    <section>
                      <h3>Ką daryti</h3>
                      <p className="ts-detail">{task.detail}</p>
                    </section>
                  ) : null}
                  {task.criteria.length ? (
                    <section>
                      <h3>Kada bus baigta</h3>
                      <ul className="ts-criteria">
                        {task.criteria.map((c) => (
                          <li key={c}>
                            <CheckCircle
                              size={16}
                              weight={task.stage === 4 ? "fill" : "regular"}
                              aria-hidden
                            />
                            {c}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                  <section>
                    <h3>Agento žinutės</h3>
                    {task.comments.length ? (
                      <ol className="ts-log">
                        {task.comments.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ol>
                    ) : (
                      <p className="muted text-sm">Kol kas žinučių nėra.</p>
                    )}
                  </section>
                </div>
              ) : (
                <div
                  className="ts-panel ts-panel-chat"
                  role="tabpanel"
                  id="ts-panel-chat"
                  aria-labelledby="ts-tab-chat"
                >
                  <TaskChat
                    taskId={task.id}
                    conversationId={task.conversationId}
                    live={live}
                  />
                </div>
              )}
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
