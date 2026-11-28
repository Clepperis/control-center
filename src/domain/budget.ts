/** Share of the monthly limit at which the owner is warned. */
export const BUDGET_WARNING_RATIO = 0.8;

export type BudgetLevel = "ok" | "warning" | "exceeded";

export interface BudgetPeriod {
  start: Date;
  end: Date;
}

/**
 * The monthly budget window containing `now`, in UTC. It starts at 00:00 UTC
 * on `resetDay` (1–28, so every month has that day) and lasts one month.
 */
export function budgetPeriod(now: Date, resetDay: number): BudgetPeriod {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const startMonth = now.getUTCDate() >= resetDay ? month : month - 1;
  return {
    start: new Date(Date.UTC(year, startMonth, resetDay)),
    end: new Date(Date.UTC(year, startMonth + 1, resetDay)),
  };
}

export function budgetLevel(spentEur: number, limitEur: number): BudgetLevel {
  if (spentEur >= limitEur) return "exceeded";
  if (spentEur >= limitEur * BUDGET_WARNING_RATIO) return "warning";
  return "ok";
}

export interface NexosBudget {
  limitEur: number;
  spentEur: number;
  remainingEur: number;
  usedPercent: number;
  /** Requests whose price nexos has not reported; the spend is a lower bound. */
  unpricedRequests: number;
  level: BudgetLevel;
  periodStart: string;
  resetsAt: string;
  /** False when the limit and reset day are the built-in defaults. */
  configured: boolean;
}
