"use client";
import { useState } from "react";
import { CaretRight } from "@phosphor-icons/react";
import {
  BUCKETS,
  STAGES,
  bucketCounts,
  defaultBucket,
  type TaskBucket,
  type TaskView,
} from "@/domain/task-view";
import { TaskSheet } from "./task-sheet";

const relative = new Intl.RelativeTimeFormat("lt", { numeric: "auto" });
export function since(iso: string | null, now = Date.now()): string {
  if (!iso) return "";
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}
const EMPTY: Record<TaskBucket | "all", string> = {
  mine: "Niekas nelaukia jūsų sprendimo.",
  active: "Šiuo metu niekas nevykdoma.",
  attention: "Viskas gerai – niekas nesustojo.",
  done: "Baigtų užduočių dar nėra.",
  all: "Užduočių dar nėra. Paprašykite AI pokalbyje – jis paruoš planą.",
};

/** Five small dots: how far the task is, readable at a glance. */
function MiniTrack({ task }: { task: TaskView }) {
  return (
    <span
      className="tb-track"
      aria-label={`Etapas: ${STAGES[task.stage]}`}
      role="img"
    >
      {STAGES.map((s, i) => (
        <span
          key={s}
          className={
            i < task.stage || (i === task.stage && task.stage === 4)
              ? "tb-dot tb-dot-done"
              : i === task.stage
                ? `tb-dot ${task.problem ? "tb-dot-problem" : "tb-dot-current"}`
                : "tb-dot"
          }
        />
      ))}
    </span>
  );
}

/** Mobile-first task list: filter by what needs you, tap to open. */
export function TaskBoard({
  tasks,
  live,
}: {
  tasks: TaskView[];
  live: boolean;
}) {
  const counts = bucketCounts(tasks);
  const [bucket, setBucket] = useState(() => defaultBucket(tasks));
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = tasks.filter((t) => bucket === "all" || t.bucket === bucket);
  const open = tasks.find((t) => t.id === openId) ?? null;
  return (
    <section className="tb" aria-label="Užduotys">
      <div className="tb-filters" role="group" aria-label="Rodyti užduotis">
        {BUCKETS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={`tb-filter tb-filter-${id}`}
            aria-pressed={bucket === id}
            onClick={() => setBucket(id)}
          >
            {label}
            <span className="tb-count">{counts[id]}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul className="tb-list">
          {shown.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className={`tb-card tb-card-${t.bucket}`}
                onClick={() => setOpenId(t.id)}
                aria-haspopup="dialog"
              >
                <span className="tb-row">
                  <span className={`tb-pill tb-pill-${t.bucket}`}>
                    {t.statusLabel}
                  </span>
                  <span className="tb-time">{since(t.updatedAt)}</span>
                </span>
                <strong className="tb-title">{t.title}</strong>
                <span className="tb-meta">
                  {t.context} · {t.who}
                </span>
                <span className="tb-next">{t.next}</span>
                <span className="tb-row">
                  <MiniTrack task={t} />
                  <span className="tb-open">
                    Atidaryti
                    <CaretRight size={13} />
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="tb-empty">{EMPTY[bucket]}</p>
      )}
      <TaskSheet task={open} live={live} onClose={() => setOpenId(null)} />
    </section>
  );
}
