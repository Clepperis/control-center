import { describe, it, expect } from "vitest";
import {
  buildFlow,
  describeNode,
  flowSummary,
} from "../src/domain/automation-flow";

// Shape of the n8n workflow in the owner's example: form → AI agent (with a
// model, memory and two tools) → IF → two Slack actions.
const nodes = [
  { name: "On form", type: "n8n-nodes-base.formTrigger", parameters: {} },
  {
    name: "AI Agent",
    type: "@n8n/n8n-nodes-langchain.agent",
    parameters: { text: "SECRET PROMPT" },
  },
  {
    name: "Claude",
    type: "@n8n/n8n-nodes-langchain.lmChatAnthropic",
    parameters: {},
  },
  {
    name: "Memory",
    type: "@n8n/n8n-nodes-langchain.memoryPostgresChat",
    parameters: {},
  },
  {
    name: "Jira",
    type: "n8n-nodes-base.jiraTool",
    parameters: { resource: "user", operation: "create" },
  },
  { name: "Is manager?", type: "n8n-nodes-base.if", parameters: {} },
  {
    name: "Add to channel",
    type: "n8n-nodes-base.slack",
    parameters: { resource: "channel", operation: "invite" },
  },
  {
    name: "Update profile",
    type: "n8n-nodes-base.slack",
    parameters: { resource: "user", operation: "updateProfile" },
    disabled: true,
  },
];
const main = (node: string) => ({ node, type: "main", index: 0 });
const connections = {
  "On form": { main: [[main("AI Agent")]] },
  "AI Agent": { main: [[main("Is manager?")]] },
  Claude: {
    ai_languageModel: [[{ node: "AI Agent", type: "ai_languageModel" }]],
  },
  Memory: { ai_memory: [[{ node: "AI Agent", type: "ai_memory" }]] },
  Jira: { ai_tool: [[{ node: "AI Agent", type: "ai_tool" }]] },
  "Is manager?": {
    main: [[main("Add to channel")], [main("Update profile")]],
  },
};

describe("buildFlow", () => {
  it("lays steps out left to right and folds AI helpers into the agent", () => {
    const flow = buildFlow(nodes, connections);
    expect(flow.columns.map((c) => c.map((s) => s.name))).toEqual([
      ["On form"],
      ["AI Agent"],
      ["Is manager?"],
      ["Add to channel", "Update profile"],
    ]);
    const agent = flow.columns[1][0];
    expect(agent.kind).toBe("ai");
    expect(agent.helpers).toEqual([
      {
        name: "Claude",
        role: "Modelis",
        label: "Anthropic (Claude)",
        service: "lmChatAnthropic",
      },
      {
        name: "Memory",
        role: "Atmintis",
        label: "Postgres atmintis",
        service: "memoryPostgresChat",
      },
      {
        name: "Jira",
        role: "Įrankis",
        label: "Jira: sukuria",
        service: "jiraTool",
      },
    ]);
    expect(flow.truncated).toBe(false);
  });

  it("keeps every connection between shown steps, with branch labels", () => {
    expect(buildFlow(nodes, connections).edges).toEqual([
      { from: "On form", to: "AI Agent", label: null },
      { from: "AI Agent", to: "Is manager?", label: null },
      { from: "Is manager?", to: "Add to channel", label: "Jei taip" },
      { from: "Is manager?", to: "Update profile", label: "Jei ne" },
    ]);
  });

  it("labels IF branches in plain language and marks outward actions", () => {
    const [yes, no] = buildFlow(nodes, connections).columns[3];
    expect(yes.branch).toBe("Jei taip");
    expect(no.branch).toBe("Jei ne");
    expect(yes.label).toBe("Slack: pakviečia");
    expect(yes.kind).toBe("action");
    expect(yes.writes).toBe(true);
    expect(no.disabled).toBe(true);
  });

  it("names the previous step only after a column with several steps", () => {
    const flow = buildFlow(
      [
        { name: "Start", type: "n8n-nodes-base.manualTrigger" },
        { name: "Ok?", type: "n8n-nodes-base.if" },
        { name: "Draft", type: "n8n-nodes-base.gmail" },
        { name: "Skip", type: "n8n-nodes-base.noOp" },
        { name: "Save", type: "n8n-nodes-base.googleSheets" },
      ],
      {
        Start: { main: [[main("Ok?")]] },
        "Ok?": { main: [[main("Draft")], [main("Skip")]] },
        Draft: { main: [[main("Save")]] },
      },
    );
    expect(flow.columns[1][0].after).toBeUndefined();
    expect(flow.columns[3][0]).toMatchObject({ name: "Save", after: "Draft" });
  });

  it("summarises how it starts, its size and what it changes", () => {
    // The disabled "Update profile" step changes nothing while it is off.
    expect(flowSummary(buildFlow(nodes, connections))).toBe(
      "Prasideda: Užpildžius formą · 5 žingsniai · keičia: Slack",
    );
    expect(
      flowSummary(
        buildFlow([{ name: "Tidy", type: "n8n-nodes-base.set" }], {}),
      ),
    ).toBe("Paleidžiama rankiniu būdu · 1 žingsnis · nieko nekeičia išorėje");
  });

  it("never exposes node parameters such as prompts", () => {
    expect(JSON.stringify(buildFlow(nodes, connections))).not.toContain(
      "SECRET PROMPT",
    );
  });

  it("starts at triggers, keeps unconnected steps and survives cycles", () => {
    const flow = buildFlow(
      [
        { name: "Every day", type: "n8n-nodes-base.scheduleTrigger" },
        { name: "Read", type: "n8n-nodes-base.googleSheets" },
        { name: "Loop", type: "n8n-nodes-base.splitInBatches" },
        { name: "Orphan", type: "n8n-nodes-base.set" },
      ],
      {
        "Every day": { main: [[main("Read")]] },
        Read: { main: [[main("Loop")]] },
        Loop: { main: [[main("Read")]] },
      },
    );
    expect(flow.columns.map((c) => c.map((s) => s.name))).toEqual([
      ["Every day"],
      ["Read"],
      ["Loop"],
      ["Orphan"],
    ]);
    expect(flow.columns[0][0].label).toBe("Pagal grafiką");
  });

  it("caps very large workflows", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      name: `n${i}`,
      type: "n8n-nodes-base.set",
    }));
    const flow = buildFlow(many, {});
    expect(flow.columns.flat()).toHaveLength(60);
    expect(flow.truncated).toBe(true);
  });

  it("ignores malformed connection data instead of throwing", () => {
    expect(() =>
      buildFlow(nodes, { "On form": { main: "oops" }, x: null } as never),
    ).not.toThrow();
  });
});

describe("describeNode", () => {
  it("names common services and operations in Lithuanian", () => {
    expect(
      describeNode("n8n-nodes-base.gmail", { operation: "send" }),
    ).toMatchObject({ kind: "action", label: "Gmail: siunčia", writes: true });
    expect(
      describeNode("n8n-nodes-base.googleSheets", {
        operation: "appendOrUpdate",
      }),
    ).toMatchObject({ label: "Google Sheets: prideda arba atnaujina" });
    expect(describeNode("n8n-nodes-base.googleSheets", {})).toMatchObject({
      label: "Google Sheets",
      writes: false,
    });
    expect(describeNode("n8n-nodes-base.webhook", {})).toMatchObject({
      kind: "trigger",
      label: "Gavus užklausą",
    });
    expect(describeNode("n8n-nodes-base.switch", {})).toMatchObject({
      kind: "decision",
    });
    expect(describeNode("n8n-nodes-base.someNewThing", {})).toMatchObject({
      kind: "action",
      label: "Some New Thing",
    });
  });

  it("only trusts short identifier-like operation values", () => {
    expect(
      describeNode("n8n-nodes-base.gmail", {
        operation: "send <script>alert(1)</script>",
      }).label,
    ).toBe("Gmail");
  });
});
