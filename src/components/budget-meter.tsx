import type { NexosBudget } from "@/domain/budget";
import { formatEuro } from "./money";

const date = (value: string) =>
  new Date(value).toLocaleDateString("lt-LT", { timeZone: "Europe/Vilnius" });

const LEVEL_TEXT = {
  ok: null,
  warning:
    "Išnaudota daugiau nei 80 % mėnesio Nexos biudžeto. Ilgoms užduotims verta rinktis Codex ar Claude.",
  exceeded:
    "Mėnesio Nexos biudžetas išnaudotas. Chat veikia toliau, bet nexos gali pradėti skaičiuoti mokestį.",
} as const;

/** Monthly nexos budget: spent vs. limit. Read-only; it never blocks chat. */
export function BudgetMeter({ budget }: { budget: NexosBudget | null }) {
  if (!budget)
    return (
      <p className="notice mb-4">
        Nexos biudžeto nepavyko apskaičiuoti: reikia PostgreSQL ir migracijos
        007.
      </p>
    );
  const shown = Math.min(100, Math.round(budget.usedPercent));
  const warning = LEVEL_TEXT[budget.level];
  return (
    <section
      className="panel budget-meter mb-4"
      aria-labelledby="budget-heading"
    >
      <h2 id="budget-heading">Nexos biudžetas</h2>
      <p className="budget-figures">
        <strong>{formatEuro(budget.spentEur)}</strong> iš{" "}
        {formatEuro(budget.limitEur)} · liko {formatEuro(budget.remainingEur)}
      </p>
      <div
        className={`budget-bar budget-${budget.level}`}
        role="progressbar"
        aria-label="Išnaudota mėnesio Nexos biudžeto dalis"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={shown}
      >
        <span style={{ width: `${shown}%` }} />
      </div>
      <p className="muted text-sm">
        Laikotarpis {date(budget.periodStart)} – atsinaujina{" "}
        {date(budget.resetsAt)}. Skaičiuojamos tik Control Center užklausos (1
        nexos credit = 1 €).
        {budget.unpricedRequests > 0
          ? ` Be kainos: ${budget.unpricedRequests} – tikra suma gali būti didesnė.`
          : ""}
      </p>
      {budget.configured ? null : (
        <p className="muted text-sm">
          Numatytasis limitas 30 €, atsinaujina 1 d. Pakeisti galima per{" "}
          <code>NEXOS_MONTHLY_BUDGET_EUR</code> ir{" "}
          <code>NEXOS_BUDGET_RESET_DAY</code>.
        </p>
      )}
      {warning ? (
        <p className="notice notice-warning" role="status">
          {warning}
        </p>
      ) : null}
    </section>
  );
}
