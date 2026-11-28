import type { FlowGraph, FlowHelper, FlowStep } from "@/domain/automation-flow";

/** Positions for an n8n-style canvas, computed from the plain flow model. */
export type CanvasNode =
  | {
      id: string;
      type: "step";
      position: { x: number; y: number };
      data: { step: FlowStep; wide: boolean };
    }
  | {
      id: string;
      type: "helper";
      position: { x: number; y: number };
      data: { helper: FlowHelper };
    };
export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  label?: string;
  kind: "main" | "helper";
}

export const NODE = 100;
export const WIDE = 240;
export const HELPER = 76;
const LABEL_SPACE = 56;
const HELPER_DROP = 200;
const HELPER_GAP = 150;
const COLUMN_GAP = 150;
const ROW_GAP = 48;

const helperId = (step: string, helper: string) => `helper:${step}:${helper}`;
const width = (s: FlowStep) => (s.kind === "ai" ? WIDE : NODE);
const blockHeight = (s: FlowStep) =>
  NODE + LABEL_SPACE + (s.helpers.length ? HELPER_DROP : 0);

export function layoutCanvas(flow: FlowGraph): {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
} {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  let x = 0;
  for (const column of flow.columns) {
    const columnWidth = Math.max(...column.map(width));
    const total =
      column.reduce((sum, s) => sum + blockHeight(s), 0) +
      ROW_GAP * (column.length - 1);
    let y = -total / 2;
    for (const step of column) {
      const w = width(step);
      const left = x + (columnWidth - w) / 2;
      nodes.push({
        id: step.name,
        type: "step",
        position: { x: left, y },
        data: { step, wide: w === WIDE },
      });
      // AI helpers hang below the agent as circles, like n8n sub-nodes.
      const centre = left + w / 2;
      const span = (step.helpers.length - 1) * HELPER_GAP;
      step.helpers.forEach((helper, i) => {
        const id = helperId(step.name, helper.name);
        nodes.push({
          id,
          type: "helper",
          position: {
            x: centre - span / 2 + i * HELPER_GAP - HELPER / 2,
            y: y + NODE + HELPER_DROP - HELPER,
          },
          data: { helper },
        });
        edges.push({
          id: `${id}->${step.name}`,
          source: id,
          target: step.name,
          sourceHandle: "top",
          targetHandle: `ai:${helper.role}`,
          kind: "helper",
        });
      });
      y += blockHeight(step) + ROW_GAP;
    }
    x += columnWidth + COLUMN_GAP;
  }
  flow.edges.forEach((e, i) =>
    edges.push({
      id: `main:${i}`,
      source: e.from,
      target: e.to,
      label: e.label ?? undefined,
      kind: "main",
    }),
  );
  return { nodes, edges };
}
