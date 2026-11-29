"use client";
import { useState, useSyncExternalStore } from "react";
import { FlowCanvas } from "./flow-canvas";

const NARROW = "(max-width: 767px)";
function subscribeNarrow(onChange: () => void) {
  const query = matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
import {
  ArrowRight,
  Brain,
  GitFork,
  Lightning,
  Gear,
  PencilSimpleLine,
} from "@phosphor-icons/react";
import {
  flowSummary,
  type FlowGraph,
  type FlowStep,
  type StepKind,
} from "@/domain/automation-flow";

const KIND: Record<StepKind, { icon: typeof Lightning; name: string }> = {
  trigger: { icon: Lightning, name: "Pradžia" },
  ai: { icon: Brain, name: "AI" },
  decision: { icon: GitFork, name: "Sprendimas" },
  action: { icon: PencilSimpleLine, name: "Veiksmas" },
  data: { icon: Gear, name: "Tvarko duomenis" },
};

function StepCard({ step }: { step: FlowStep }) {
  const { icon: Icon, name } = KIND[step.kind];
  return (
    <li
      className={`flow-step flow-${step.kind}${step.writes ? " flow-writes" : ""}${step.disabled ? " flow-disabled" : ""}`}
    >
      {step.branch ? <span className="flow-branch">{step.branch}</span> : null}
      {step.after ? (
        <span className="flow-after">po „{step.after}“</span>
      ) : null}
      <div className="flow-step-head">
        <span className="flow-icon" aria-hidden="true">
          <Icon size={14} weight="bold" />
        </span>
        <span className="sr-only">{name}: </span>
        <strong className="flow-title">{step.label}</strong>
      </div>
      <p className="flow-name">{step.name}</p>
      {step.helpers.length ? (
        <ul className="flow-helpers" aria-label="Naudoja">
          {step.helpers.map((h) => (
            <li key={h.name}>
              <span className="muted">{h.role}:</span> {h.label}
            </li>
          ))}
        </ul>
      ) : null}
      {step.writes && !step.disabled ? (
        <span className="flow-badge">Keičia duomenis išorėje</span>
      ) : null}
      {step.disabled ? <span className="flow-badge">Išjungta</span> : null}
    </li>
  );
}

/** A read-only, left-to-right picture of one n8n workflow. */
export function FlowDiagram({
  flow,
  title,
}: {
  flow: FlowGraph;
  title: string;
}) {
  // Phones start with the readable list; the owner can switch either way.
  const [picked, setView] = useState<"canvas" | "list" | null>(null);
  const narrow = useSyncExternalStore(
    subscribeNarrow,
    () => matchMedia(NARROW).matches,
    () => false,
  );
  const view = picked ?? (narrow ? "list" : "canvas");
  return (
    <figure className="flow" aria-label={`Schema: ${title}`}>
      <div className="flow-toolbar">
        <figcaption className="flow-summary">{flowSummary(flow)}</figcaption>
        <div className="flow-toggle" role="group" aria-label="Rodymo būdas">
          {(
            [
              ["canvas", "Schema"],
              ["list", "Sąrašas"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {view === "canvas" ? <FlowCanvas flow={flow} title={title} /> : null}
      <div className="flow-scroll" hidden={view !== "list"}>
        <ol className="flow-columns">
          {flow.columns.map((column, i) => (
            <li className="flow-column-wrap" key={i}>
              {i > 0 ? (
                <ArrowRight
                  className="flow-arrow"
                  size={16}
                  aria-hidden="true"
                />
              ) : null}
              <ol className="flow-column">
                {column.map((step) => (
                  <StepCard key={step.name} step={step} />
                ))}
              </ol>
            </li>
          ))}
        </ol>
      </div>
      {flow.truncated ? (
        <p className="muted text-sm">
          Rodomi pirmi 60 žingsnių. Visą eigą matysite n8n.
        </p>
      ) : null}
    </figure>
  );
}

export function FlowLegend() {
  return (
    <ul className="flow-legend" aria-label="Spalvų reikšmės">
      {(Object.keys(KIND) as StepKind[]).map((k) => {
        const { icon: Icon, name } = KIND[k];
        return (
          <li key={k} className={`flow-${k}`}>
            <span className="flow-icon" aria-hidden="true">
              <Icon size={12} weight="bold" />
            </span>
            {name}
          </li>
        );
      })}
      <li className="flow-writes">
        <span className="flow-badge">Keičia duomenis išorėje</span>
      </li>
    </ul>
  );
}
