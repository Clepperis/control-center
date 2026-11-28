import { z } from "zod";
import type { Sql } from "../db/types";
import {
  budgetLevel,
  budgetPeriod,
  type NexosBudget,
} from "../../domain/budget";

/** The owner's free nexos pool. 1 nexos credit = 1 € (see components/money). */
const DEFAULT_LIMIT_EUR = 30;
const DEFAULT_RESET_DAY = 1;
const MAX_LIMIT_EUR = 10000;

export interface NexosBudgetConfig {
  limitEur: number;
  resetDay: number;
  configured: boolean;
}

const schema = z.object({
  NEXOS_MONTHLY_BUDGET_EUR: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/)
    .transform(Number)
    .pipe(z.number().positive().max(MAX_LIMIT_EUR))
    .optional(),
  NEXOS_BUDGET_RESET_DAY: z
    .string()
    .regex(/^\d{1,2}$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(28))
    .optional(),
});

/** Reads the monthly limit; invalid values throw rather than fall back. */
export function nexosBudgetConfig(
  env: Record<string, string | undefined>,
): NexosBudgetConfig {
  const value = schema.parse({
    NEXOS_MONTHLY_BUDGET_EUR: env.NEXOS_MONTHLY_BUDGET_EUR || undefined,
    NEXOS_BUDGET_RESET_DAY: env.NEXOS_BUDGET_RESET_DAY || undefined,
  });
  return {
    limitEur: value.NEXOS_MONTHLY_BUDGET_EUR ?? DEFAULT_LIMIT_EUR,
    resetDay: value.NEXOS_BUDGET_RESET_DAY ?? DEFAULT_RESET_DAY,
    configured:
      value.NEXOS_MONTHLY_BUDGET_EUR !== undefined ||
      value.NEXOS_BUDGET_RESET_DAY !== undefined,
  };
}

interface SpendRow extends Record<string, unknown> {
  spent: string;
  unpriced: string;
}

/**
 * Read-only: nexos spend recorded by Control Center in the current budget
 * period. Requests made with the same key outside Control Center are not seen.
 */
export async function nexosBudget(
  db: Sql,
  config: NexosBudgetConfig,
  now: Date = new Date(),
): Promise<NexosBudget> {
  const period = budgetPeriod(now, config.resetDay);
  const [row] = (
    await db.query<SpendRow>(
      `SELECT coalesce(sum(credits),0)::text AS spent,
              count(*) FILTER (WHERE credits IS NULL AND outcome='ok')::text AS unpriced
         FROM model_usage
        WHERE created_at >= $1 AND created_at < $2`,
      [period.start.toISOString(), period.end.toISOString()],
    )
  ).rows;
  const spentEur = Number(row.spent);
  return {
    limitEur: config.limitEur,
    spentEur,
    remainingEur: Math.max(0, config.limitEur - spentEur),
    usedPercent: (spentEur / config.limitEur) * 100,
    unpricedRequests: Number(row.unpriced),
    level: budgetLevel(spentEur, config.limitEur),
    periodStart: period.start.toISOString(),
    resetsAt: period.end.toISOString(),
    configured: config.configured,
  };
}
