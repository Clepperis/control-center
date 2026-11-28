"use client";
import "@xyflow/react/dist/style.css";
import { createElement, useMemo } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Brain,
  ChatsCircle,
  ChatTeardropText,
  Clock,
  Code,
  Database,
  EnvelopeSimple,
  GitFork,
  Globe,
  HandPointing,
  Lightning,
  Note,
  PencilSimple,
  Plus,
  Robot,
  SignOut,
  Wrench,
  Gear,
  type Icon,
} from "@phosphor-icons/react";
import type { FlowGraph, FlowHelper, FlowStep } from "@/domain/automation-flow";
import { byRole, layoutCanvas } from "./flow-layout";
import { BrandIcon, brandFor } from "./brand-icon";

/** Generic icons where no brand mark exists, keyed by n8n type id. */
const GENERIC: Record<string, Icon> = {
  scheduleTrigger: Clock,
  cron: Clock,
  formTrigger: Note,
  chatTrigger: ChatsCircle,
  webhook: Globe,
  manualTrigger: HandPointing,
  executeWorkflowTrigger: SignOut,
  httpRequest: Globe,
  set: PencilSimple,
  code: Code,
  if: GitFork,
  switch: GitFork,
  filter: GitFork,
  agent: Robot,
  slack: ChatTeardropText,
  emailSend: EnvelopeSimple,
  microsoftOutlook: EnvelopeSimple,
  memoryBufferWindow: Database,
  toolThink: Brain,
};
const ROLE_ICON: Record<string, Icon> = {
  Modelis: Brain,
  Atmintis: Database,
  Įrankis: Wrench,
};

function NodeIcon({
  service,
  fallback,
  size,
}: {
  service: string;
  fallback: Icon;
  size: number;
}) {
  const brand = brandFor(service);
  if (brand) return <BrandIcon icon={brand} size={size} />;
  const base = service.replace(/(Trigger|Tool)$/, "");
  return createElement(GENERIC[service] ?? GENERIC[base] ?? fallback, {
    size,
    weight: "fill",
    "aria-hidden": true,
  });
}
const KIND_FALLBACK: Record<FlowStep["kind"], Icon> = {
  trigger: Lightning,
  ai: Robot,
  decision: GitFork,
  action: Globe,
  data: Gear,
};

type StepNodeType = Node<
  { step: FlowStep; wide: boolean; open: boolean },
  "step"
>;
type HelperNodeType = Node<{ helper: FlowHelper }, "helper">;

/** n8n draws a short line and a "+" on an output that leads nowhere. */
function OpenOutput() {
  return (
    <span className="cv-open" aria-hidden="true">
      <span className="cv-open-line" />
      <span className="cv-open-plus">
        <Plus size={11} weight="bold" />
      </span>
    </span>
  );
}

function StepNode({ data: { step, wide, open } }: NodeProps<StepNodeType>) {
  const classes = [
    "cv-node",
    `cv-${step.kind}`,
    wide ? "cv-wide" : "",
    step.writes && !step.disabled ? "cv-writes" : "",
    step.disabled ? "cv-disabled" : "",
  ].join(" ");
  const roles = [...new Set(byRole(step.helpers).map((h) => h.role))];
  const name = `${step.name}${step.disabled ? " (išjungta)" : ""}`;
  return (
    <div className="cv-step">
      {step.kind === "trigger" ? (
        <Lightning className="cv-bolt" size={18} weight="fill" aria-hidden />
      ) : null}
      <div className={classes}>
        {step.kind !== "trigger" ? (
          <Handle type="target" position={Position.Left} className="cv-in" />
        ) : null}
        <NodeIcon
          service={step.service}
          fallback={KIND_FALLBACK[step.kind]}
          size={wide ? 34 : 44}
        />
        {wide ? (
          <div className="cv-wide-text">
            <strong>{name}</strong>
            <span>{step.label}</span>
          </div>
        ) : null}
        <Handle type="source" position={Position.Right} className="cv-out" />
        {open ? <OpenOutput /> : null}
        {/* One port per helper role, like n8n's Chat Model / Memory / Tool. */}
        {roles.map((role, i) => {
          const left = `${((i + 1) / (roles.length + 1)) * 100}%`;
          return (
            <span key={role}>
              <Handle
                id={`ai:${role}`}
                type="target"
                position={Position.Bottom}
                className="cv-ai-port"
                style={{ left }}
              />
              <span className="cv-port-label" style={{ left }}>
                {role}
              </span>
            </span>
          );
        })}
        {step.writes && !step.disabled ? (
          <span className="cv-flag" title="Keičia duomenis išorėje" />
        ) : null}
      </div>
      {!wide ? (
        <div className="cv-caption">
          <strong>{name}</strong>
          <span>{step.label}</span>
        </div>
      ) : null}
    </div>
  );
}

function HelperNode({ data: { helper } }: NodeProps<HelperNodeType>) {
  return (
    <div className="cv-step">
      <span className="cv-role-label">{helper.role}</span>
      <div className="cv-helper">
        <Handle
          id="top"
          type="source"
          position={Position.Top}
          className="cv-ai-port"
        />
        <NodeIcon
          service={helper.service}
          fallback={ROLE_ICON[helper.role] ?? Wrench}
          size={34}
        />
      </div>
      <div className="cv-caption">
        <strong>{helper.name}</strong>
        <span>{helper.label}</span>
      </div>
    </div>
  );
}

const nodeTypes = { step: StepNode, helper: HelperNode };

/**
 * n8n-style canvas: nodes with ports, curved connections, AI helpers as
 * circles on dashed lines, dotted background, pan and zoom. Read-only:
 * dragging only moves the picture, nothing is saved or sent to n8n.
 */
export function FlowCanvas({
  flow,
  title,
}: {
  flow: FlowGraph;
  title: string;
}) {
  const { nodes, edges } = useMemo(() => {
    const layout = layoutCanvas(flow);
    return {
      nodes: layout.nodes as (StepNodeType | HelperNodeType)[],
      edges: layout.edges.map((e): Edge => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        label: e.label,
        className: e.kind === "helper" ? "cv-edge-helper" : "cv-edge",
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 4,
      })),
    };
  }, [flow]);
  return (
    <div className="cv-wrap" role="img" aria-label={`Schema: ${title}`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        colorMode="dark"
        fitView
        fitViewOptions={{ padding: 0.12 }}
        minZoom={0.2}
        maxZoom={1.5}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        preventScrolling={false}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.6} />
        <Controls
          showInteractive={false}
          position="bottom-left"
          orientation="horizontal"
        />
      </ReactFlow>
    </div>
  );
}
