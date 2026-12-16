import { moneyExact, formatDate } from "../fmt";

/** What refundFacts() in services/refundCalculator.js returns. */
export type RefundFactsValue = {
  paidUntil: string | null;
  unusedDays: number;
  unusedValue: number;
  suggested: number;
  totalPaid: number;
  refunded: number;
  limit: number;
  daysHere: number | null;
  carriedShortfall: number;
};

/**
 * The figures behind a suggested refund, shown the same way in the Vacate
 * dialog and the Record refund sheet: paid until, unused days, the suggestion,
 * and the two plain facts (total paid, days here) that let the owner catch a
 * tenant whose paid-until date ran ahead of what they actually paid.
 */
export function RefundFacts({
  facts, leftOn, rentKnown = true,
}: {
  facts: RefundFactsValue;
  /** The leaving date; null when none is recorded. */
  leftOn: string | null;
  /** False when the tenant's room was removed, so there is no rent to work from. */
  rentKnown?: boolean;
}) {
  const why = !facts.paidUntil
    ? "No payments on record, so there is nothing to suggest."
    : !leftOn
      ? "No leaving date is recorded, so no amount can be suggested."
      : !rentKnown
        ? "The room this tenant stayed in was removed, so no amount can be suggested."
        : facts.unusedDays === 0
          ? "They left on or after the paid-until date, so nothing is unused."
          : null;

  return (
    <div className="rounded-md border bg-muted/40 px-3 py-2.5 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">Paid until</dt>
        <dd className="tabular-nums text-foreground">
          {facts.paidUntil ? formatDate(facts.paidUntil) : "—"}
          {facts.paidUntil && leftOn && (
            <span className="text-muted-foreground"> ({facts.unusedDays} unused day{facts.unusedDays === 1 ? "" : "s"})</span>
          )}
        </dd>
        <dt className="text-muted-foreground">Suggested refund</dt>
        <dd className="font-semibold tabular-nums text-foreground">{moneyExact(facts.suggested)}</dd>
      </dl>
      {why && <p className="mt-1.5 text-xs text-muted-foreground">{why}</p>}
      {facts.carriedShortfall > 0 && facts.unusedValue > 0 && (
        <p className="mt-1.5 text-xs text-muted-foreground">
          The unused days are worth {moneyExact(facts.unusedValue)}; {moneyExact(facts.carriedShortfall)} of rent still owed is taken off.
        </p>
      )}
      <p className="mt-1.5 border-t pt-1.5 text-xs text-muted-foreground">
        Paid in total <span className="font-medium tabular-nums text-foreground">{moneyExact(facts.totalPaid)}</span>
        {facts.daysHere != null && (
          <>, here <span className="font-medium tabular-nums text-foreground">{facts.daysHere}</span> day{facts.daysHere === 1 ? "" : "s"} since check-in</>
        )}
        {facts.refunded > 0 && (
          <>, already refunded <span className="font-medium tabular-nums text-foreground">{moneyExact(facts.refunded)}</span></>
        )}
        .
      </p>
    </div>
  );
}
