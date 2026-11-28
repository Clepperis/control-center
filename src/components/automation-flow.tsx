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
  return (
    <figure className="flow" aria-label={`Schema: ${title}`}>
      <figcaption className="flow-summary">{flowSummary(flow)}</figcaption>
      <div className="flow-scroll">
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
