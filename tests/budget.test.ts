import { afterEach, beforeEach, describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { migrate } from "../src/server/db/migrate";
import type { Database } from "../src/server/db/types";
import { budgetLevel, budgetPeriod } from "../src/domain/budget";
import {
  nexosBudget,
  nexosBudgetConfig,
} from "../src/server/observability/budget";
import { BudgetMeter } from "../src/components/budget-meter";
import { openTestDatabase } from "./pglite";

const utc = (iso: string) => new Date(iso);

describe("budget period", () => {
  it("starts on the reset day of this month once that day has begun", () => {
    expect(budgetPeriod(utc("2026-11-28T10:00:00Z"), 1)).toEqual({
      start: utc("2026-11-01T00:00:00Z"),
      end: utc("2026-12-01T00:00:00Z"),
    });
    expect(budgetPeriod(utc("2026-11-15T00:00:00Z"), 15)).toEqual({
      start: utc("2026-11-15T00:00:00Z"),
      end: utc("2026-12-15T00:00:00Z"),
    });
  });

  it("falls back to last month before the reset day, across a year end", () => {
    expect(budgetPeriod(utc("2026-11-14T23:59:59Z"), 15)).toEqual({
      start: utc("2026-10-15T00:00:00Z"),
      end: utc("2026-11-15T00:00:00Z"),
    });
    expect(budgetPeriod(utc("2027-01-03T00:00:00Z"), 10)).toEqual({
      start: utc("2026-12-10T00:00:00Z"),
      end: utc("2027-01-10T00:00:00Z"),
    });
  });
});

describe("budget level", () => {
  it("warns from 80% and reports exceeded from 100%", () => {
    expect(budgetLevel(0, 30)).toBe("ok");
    expect(budgetLevel(23.99, 30)).toBe("ok");
    expect(budgetLevel(24, 30)).toBe("warning");
    expect(budgetLevel(30, 30)).toBe("exceeded");
    expect(budgetLevel(45, 30)).toBe("exceeded");
  });
});

describe("budget configuration", () => {
  it("defaults to the free 30 € pool resetting on day 1", () => {
    expect(nexosBudgetConfig({})).toEqual({
      limitEur: 30,
      resetDay: 1,
      configured: false,
    });
  });

  it("reads an explicit limit and reset day", () => {
    expect(
      nexosBudgetConfig({
        NEXOS_MONTHLY_BUDGET_EUR: "45.5",
        NEXOS_BUDGET_RESET_DAY: "12",
      }),
    ).toEqual({ limitEur: 45.5, resetDay: 12, configured: true });
  });

  it("rejects invalid values instead of guessing", () => {
    for (const env of [
      { NEXOS_MONTHLY_BUDGET_EUR: "0" },
      { NEXOS_MONTHLY_BUDGET_EUR: "-5" },
      { NEXOS_MONTHLY_BUDGET_EUR: "abc" },
      { NEXOS_MONTHLY_BUDGET_EUR: "100000" },
      { NEXOS_BUDGET_RESET_DAY: "0" },
      { NEXOS_BUDGET_RESET_DAY: "29" },
      { NEXOS_BUDGET_RESET_DAY: "1.5" },
    ])
      expect(() => nexosBudgetConfig(env)).toThrow();
  });
});

describe("nexos budget from model usage", () => {
  let db: Database;
  async function row(createdAt: string, credits: number | null) {
    await db.query(
      `INSERT INTO model_usage(id,created_at,source,model,outcome,error_code,total_tokens,credits,duration_ms)
       VALUES($1,$2,'chat','m-fast','ok',NULL,10,$3,10)`,
      [randomUUID(), createdAt, credits],
    );
  }
  beforeEach(async () => {
    db = await openTestDatabase();
    await migrate(db, resolve("db/migrations"));
  });
  afterEach(async () => {
    await db.close();
  });

  it("sums only the current period and counts unpriced requests", async () => {
    await row("2026-10-31T23:59:59Z", 10); // previous period
    await row("2026-11-01T00:00:00Z", 20.5);
    await row("2026-11-20T12:00:00Z", 4);
    await row("2026-11-21T12:00:00Z", null); // price unknown
    await row("2026-12-01T00:00:00Z", 7); // next period

    const budget = await nexosBudget(
      db,
      { limitEur: 30, resetDay: 1, configured: false },
      utc("2026-11-28T10:00:00Z"),
    );

    expect(budget).toEqual({
      limitEur: 30,
      spentEur: 24.5,
      remainingEur: 5.5,
      usedPercent: (24.5 / 30) * 100,
      unpricedRequests: 1,
      level: "warning",
      periodStart: "2026-11-01T00:00:00.000Z",
      resetsAt: "2026-12-01T00:00:00.000Z",
      configured: false,
    });
  });

  it("never reports negative remaining money", async () => {
    await row("2026-11-02T00:00:00Z", 40);
    const budget = await nexosBudget(
      db,
      { limitEur: 30, resetDay: 1, configured: true },
      utc("2026-11-28T10:00:00Z"),
    );
    expect(budget.remainingEur).toBe(0);
    expect(budget.level).toBe("exceeded");
  });
});

describe("budget meter", () => {
  const base = {
    limitEur: 30,
    spentEur: 12,
    remainingEur: 18,
    usedPercent: 40,
    unpricedRequests: 0,
    level: "ok" as const,
    periodStart: "2026-11-01T00:00:00.000Z",
    resetsAt: "2026-12-01T00:00:00.000Z",
    configured: true,
  };

  it("shows spent, limit, remaining and an accessible progress bar", () => {
    const html = renderToStaticMarkup(
      createElement(BudgetMeter, { budget: base }),
    );
    expect(html).toContain("12,00");
    expect(html).toContain("30,00");
    expect(html).toContain("18,00");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="40"');
    expect(html).not.toContain("notice-warning");
    expect(html).not.toContain("NEXOS_MONTHLY_BUDGET_EUR");
  });

  it("warns past the limit, marks defaults and unpriced requests", () => {
    const html = renderToStaticMarkup(
      createElement(BudgetMeter, {
        budget: {
          ...base,
          spentEur: 31,
          remainingEur: 0,
          usedPercent: 103.3,
          level: "exceeded",
          unpricedRequests: 2,
          configured: false,
        },
      }),
    );
    expect(html).toContain("notice-warning");
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain("NEXOS_MONTHLY_BUDGET_EUR");
    expect(html).toContain("Be kainos: 2");
  });

  it("explains when the budget cannot be read", () => {
    const html = renderToStaticMarkup(
      createElement(BudgetMeter, { budget: null }),
    );
    expect(html).toMatch(/class="notice[ "]/);
    expect(html).toContain("nepavyko");
  });
});
