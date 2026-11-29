import { describe, it, expect } from "vitest";
import { exampleFlows } from "../src/data/automation-examples";
import {
  layoutCanvas,
  HELPER,
  NODE,
  WIDE,
} from "../src/components/flow-layout";

const userFlow = exampleFlows.find((f) => f.id === "example-new-user")!.flow;

describe("layoutCanvas", () => {
  it("keeps a wide row of AI helpers clear of the next column", () => {
    const research = exampleFlows.find(
      (f) => f.id === "example-research-agent",
    )!.flow;
    const layout = layoutCanvas(research);
    const helpers = layout.nodes.filter((n) => n.type === "helper");
    const rightmost = Math.max(...helpers.map((h) => h.position.x + HELPER));
    const vercel = layout.nodes.find((n) => n.id === "Vercel HTTP Request")!;
    expect(helpers).toHaveLength(6);
    expect(vercel.position.x).toBeGreaterThan(rightmost);
  });

  const { nodes, edges } = layoutCanvas(userFlow);
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));

  it("places steps left to right and makes the AI agent wide", () => {
    const xs = [
      "On 'Create User' form submission",
      "AI Agent",
      "Is manager?",
    ].map((id) => byId[id].position.x);
    expect(xs[0]).toBeLessThan(xs[1]);
    expect(xs[1]).toBeLessThan(xs[2]);
    expect(byId["AI Agent"]).toMatchObject({ data: { wide: true } });
    expect(WIDE).toBeGreaterThan(NODE);
  });

  it("hangs each AI helper below its agent with a dashed helper edge", () => {
    const agent = byId["AI Agent"];
    const helpers = nodes.filter((n) => n.type === "helper");
    expect(helpers).toHaveLength(4);
    for (const h of helpers)
      expect(h.position.y).toBeGreaterThan(agent.position.y + NODE);
    expect(edges.filter((e) => e.kind === "helper")).toHaveLength(4);
    expect(
      edges.find((e) => e.source === "helper:AI Agent:Jira Software"),
    ).toMatchObject({
      target: "AI Agent",
      targetHandle: "ai:Įrankis",
    });
  });

  it("keeps branch labels on the main connections", () => {
    expect(
      edges.filter((e) => e.kind === "main").map((e) => e.label ?? null),
    ).toEqual([null, null, "Jei taip", "Jei ne"]);
  });

  it("never overlaps two steps in the same column", () => {
    const yes = byId["Add to channel"].position;
    const no = byId["Update profile"].position;
    expect(yes.x).toBe(no.x);
    expect(Math.abs(yes.y - no.y)).toBeGreaterThanOrEqual(NODE);
  });
});
