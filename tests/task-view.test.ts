import { describe, it, expect } from "vitest";
import {
  bucketCounts,
  defaultBucket,
  fromRun,
  STAGES,
} from "../src/domain/task-view";
import type { DisplayRun } from "../src/domain/task-view";

const base: DisplayRun = {
  id: "run-1",
  conversationId: "conv-1",
  state: "awaiting_confirmation",
  plan: {
    objective: "Sutvarkyti dokumentus",
    title: "Dokumentų katalogas",
    boundedTask: "Sukurk aplankų struktūrą.",
    agentId: null,
    completionCriteria: ["Yra 5 aplankai", "Kiekvienas turi aprašą"],
    constraints: [],
  },
  planHash: "h",
  confirmedAt: null,
  externalTaskId: null,
  externalStatus: null,
  syncedAt: null,
  errorCode: null,
  tracking: false,
  result: null,
  createdAt: "2026-11-28T10:00:00.000Z",
  taskUrl: null,
};
const run = (patch: Partial<DisplayRun>): DisplayRun => ({ ...base, ...patch });

describe("fromRun", () => {
  it("puts a plan awaiting confirmation in front of the owner", () => {
    const t = fromRun(base);
    expect(t).toMatchObject({
      id: "run-1",
      title: "Dokumentų katalogas",
      context: "Sutvarkyti dokumentus",
      bucket: "mine",
      stage: 0,
      problem: false,
      who: "Paperclip parinks agentą",
      conversationId: "conv-1",
      criteria: ["Yra 5 aplankai", "Kiekvienas turi aprašą"],
      detail: "Sukurk aplankų struktūrą.",
    });
    expect(t.next).toMatch(/patvirtinkite/i);
    expect(t.actions).toEqual(["confirm"]);
  });

  it("maps every run state to a stage, bucket and plain next step", () => {
    const cases: [DisplayRun["state"], string, number, boolean][] = [
      ["delegating", "active", 1, false],
      ["delegated", "active", 1, false],
      ["running", "active", 2, false],
      ["review", "active", 3, false],
      ["completed", "done", 4, false],
      ["failed", "attention", 2, true],
      ["blocked", "attention", 2, true],
      ["cancelled", "done", 0, true],
    ];
    for (const [state, bucket, stage, problem] of cases) {
      const t = fromRun(run({ state, confirmedAt: "2026-11-28T11:00:00Z" }));
      expect([state, t.bucket, t.stage, t.problem]).toEqual([
        state,
        bucket,
        stage,
        problem,
      ]);
      expect(t.next.length).toBeGreaterThan(5);
      expect(STAGES[t.stage]).toBeDefined();
    }
  });

  it("prefers Paperclip's result and comments once the agent reports back", () => {
    const t = fromRun(
      run({
        state: "completed",
        plan: { ...base.plan, agentName: "dev" },
        result: {
          identifier: "HOM-7",
          title: "Katalogas",
          description: "Sukurta 5 aplankai.",
          comments: ["Pradėjau", "Baigta"],
        },
        taskUrl: "https://paperclip.example/HOM-7",
        syncedAt: "2026-11-28T12:00:00.000Z",
      }),
    );
    expect(t).toMatchObject({
      who: "dev",
      detail: "Sukurta 5 aplankai.",
      comments: ["Pradėjau", "Baigta"],
      externalUrl: "https://paperclip.example/HOM-7",
      updatedAt: "2026-11-28T12:00:00.000Z",
    });
    expect(t.actions).toEqual(["refresh"]);
  });

  it("offers stop only while the agent is still working", () => {
    expect(fromRun(run({ state: "running" })).actions).toEqual([
      "refresh",
      "stop",
    ]);
    expect(fromRun(run({ state: "failed" })).actions).toEqual(["refresh"]);
  });
});

describe("buckets", () => {
  const tasks = [
    fromRun(base),
    fromRun(run({ id: "2", state: "running" })),
    fromRun(run({ id: "3", state: "failed" })),
    fromRun(run({ id: "4", state: "completed" })),
  ];
  it("counts each bucket and all", () => {
    expect(bucketCounts(tasks)).toEqual({
      mine: 1,
      active: 1,
      attention: 1,
      done: 1,
      all: 4,
    });
  });
  it("opens on what needs the owner, otherwise on everything", () => {
    expect(defaultBucket(tasks)).toBe("mine");
    expect(defaultBucket(tasks.slice(1))).toBe("attention");
    expect(defaultBucket([fromRun(run({ state: "running" }))])).toBe("all");
  });
});
