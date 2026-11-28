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
  Clock,
  Code,
  Database,
  EnvelopeSimple,
  FolderSimple,
  GitFork,
  Globe,
  HandPointing,
  Kanban,
  Lightning,
  Note,
  PencilSimple,
  Robot,
  Table,
  Wrench,
  ChatTeardropText,
  CalendarBlank,
  Gear,
  type Icon,
} from "@phosphor-icons/react";
import type { FlowGraph, FlowHelper, FlowStep } from "@/domain/automation-flow";
import { layoutCanvas } from "./flow-layout";

/** Generic icons by plain label; no third-party logos are copied. */
const BY_PREFIX: [string, Icon][] = [
  ["Pagal grafiką", Clock],
  ["Užpildžius formą", Note],
  ["Gavus žinutę", ChatsCircle],
  ["Gavus užklausą", Globe],
  ["Paleidus rankiniu", HandPointing],
  ["Gavus laišką", EnvelopeSimple],
  ["Gmail", EnvelopeSimple],
  ["El. laiškas", EnvelopeSimple],
  ["Outlook", EnvelopeSimple],
  ["Google Sheets", Table],
  ["Airtable", Table],
  ["Google Drive", FolderSimple],
  ["Google Calendar", CalendarBlank],
  ["Slack", ChatTeardropText],
  ["Telegram", ChatTeardropText],
  ["Jira", Kanban],
  ["HTTP užklausa", Globe],
  ["Paruošia duomenis", PencilSimple],
  ["Vykdo kodą", Code],
  ["Postgres", Database],
];
function iconFor(step: FlowStep): Icon {
  const match = BY_PREFIX.find(([p]) => step.label.startsWith(p));
  if (match) return match[1];
  if (step.kind === "trigger") return Lightning;
  if (step.kind === "decision") return GitFork;
  if (step.kind === "ai") return Robot;
  if (step.kind === "data") return Gear;
  return Globe;
}
const HELPER_ICON: Record<string, Icon> = {
  Modelis: Brain,
  Atmintis: Database,
  Įrankis: Wrench,
};

type StepNodeType = Node<{ step: FlowStep; wide: boolean }, "step">;
type HelperNodeType = Node<{ helper: FlowHelper }, "helper">;

function StepNode({ data: { step, wide } }: NodeProps<StepNodeType>) {
  const classes = [
    "cv-node",
    `cv-${step.kind}`,
    wide ? "cv-wide" : "",
    step.writes && !step.disabled ? "cv-writes" : "",
    step.disabled ? "cv-disabled" : "",
  ].join(" ");
  return (
    <div className="cv-step">
      {step.kind === "trigger" ? (
        <Lightning className="cv-bolt" size={16} weight="fill" aria-hidden />
      ) : null}
      <div className={classes}>
        {step.kind !== "trigger" ? (
          <Handle type="target" position={Position.Left} className="cv-in" />
        ) : null}
        {createElement(iconFor(step), {
          size: wide ? 30 : 36,
          weight: "duotone",
          "aria-hidden": true,
        })}
        {wide ? (
          <div className="cv-wide-text">
            <strong>{step.label}</strong>
            <span>{step.name}</span>
          </div>
        ) : null}
        <Handle type="source" position={Position.Right} className="cv-out" />
        {/* One labelled port per helper role, like n8n's Chat Model /
            Memory / Tool ports under the agent. */}
        {[...new Set(step.helpers.map((h) => h.role))].map((role, i, all) => {
          const left = `${((i + 1) / (all.length + 1)) * 100}%`;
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
          <strong>{step.label}</strong>
          <span>
            {step.name}
            {step.disabled ? " (išjungta)" : ""}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function HelperNode({ data: { helper } }: NodeProps<HelperNodeType>) {
  return (
    <div className="cv-step">
      <div className="cv-helper">
        <Handle
          id="top"
          type="source"
          position={Position.Top}
          className="cv-ai-port"
        />
        {createElement(HELPER_ICON[helper.role] ?? Wrench, {
          size: 28,
          weight: "duotone",
          "aria-hidden": true,
        })}
      </div>
      <div className="cv-caption">
        <strong>{helper.label}</strong>
        <span>{helper.name}</span>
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
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.2}
        maxZoom={1.5}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        preventScrolling={false}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
    </div>
  );
}
