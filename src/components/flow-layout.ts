import type { FlowGraph, FlowHelper, FlowStep } from "@/domain/automation-flow";

/** Positions for an n8n-style canvas, computed from the plain flow model. */
export type CanvasNode =
  | {
      id: string;
      type: "step";
      position: { x: number; y: number };
      /** open: nothing follows, so n8n shows a "+" on the output. */
      data: { step: FlowStep; wide: boolean; open: boolean };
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
export const WIDE = 320;
export const HELPER = 84;
const LABEL_SPACE = 70;
const HELPER_DROP = 230;
const HELPER_GAP = 190;
const COLUMN_GAP = 170;
const ROW_GAP = 48;

/** n8n order of the ports under an agent: Chat Model, Memory, Tool. */
export const ROLE_ORDER = ["Modelis", "Atmintis", "Įrankis"];
export function byRole<T extends { role: string }>(items: T[]): T[] {
  const rank = (r: string) =>
    ROLE_ORDER.includes(r) ? ROLE_ORDER.indexOf(r) : ROLE_ORDER.length;
  return [...items].sort((a, b) => rank(a.role) - rank(b.role));
}
const helperId = (step: string, helper: string) => `helper:${step}:${helper}`;
const width = (s: FlowStep) => (s.kind === "ai" ? WIDE : NODE);
/** Room a step needs, including the row of helper circles under it. */
const footprint = (s: FlowStep) =>
  Math.max(
    width(s),
    s.helpers.length ? (s.helpers.length - 1) * HELPER_GAP + HELPER + 60 : 0,
  );
const blockHeight = (s: FlowStep) =>
  NODE + LABEL_SPACE + (s.helpers.length ? HELPER_DROP : 0);

export function layoutCanvas(flow: FlowGraph): {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
} {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  const hasNext = new Set(flow.edges.map((e) => e.from));
  let x = 0;
  for (const column of flow.columns) {
    const columnWidth = Math.max(...column.map(footprint));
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
        data: { step, wide: w === WIDE, open: !hasNext.has(step.name) },
      });
      // AI helpers hang below the agent as circles, like n8n sub-nodes.
      const centre = left + w / 2;
      const span = (step.helpers.length - 1) * HELPER_GAP;
      byRole(step.helpers).forEach((helper, i) => {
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
