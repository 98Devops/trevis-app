/**
 * Partial Balance Ledger — ENGINE-DERIVED (single source of truth).
 *
 * The tracked balance from a short payment (Sasha paid $100 of a $150 month →
 * $50) now comes ENTIRELY from the coverage engine's per-cycle shortfalls
 * (balanceOwed → row.cycles, computed by fullMonthCoverage.js). This module is a
 * set of PURE transforms over the coverage rows the whole app already loads —
 * there is NO second query and NO `monthly_obligations` / `payments.month_year`
 * read, so the phantom-month class of bug (a May balance for a June→Aug tenant)
 * is structurally impossible. Every screen shows the same engine number.
 *
 * Month labels come from the CYCLE dates (a rolling rent month), never from a
 * free-text calendar string. The primary label is the cycle date RANGE
 * ("31 Jul → 29 Aug 2026") to avoid calendar-vs-rolling mislabels.
 *
 * @module partialBalanceService
 */

const r2 = (n) => Math.round(n * 100) / 100;

/**
 * Flatten the portfolio's coverage rows into partial-balance LINES for the
 * Finance "Partial balances" panel. This is the SYSTEM-WIDE record of who owes a
 * partial — EVERY student with an unpaid short month, whether they are still
 * covered OR now overdue (owner: the whole point is to track who owes, not just
 * the covered ones). A row carries `isOverdue` so the panel can flag that they
 * are ALSO behind on coverage. The panel total therefore equals the portfolio's
 * partial COMPONENT (Σ partialShortAmount) — the overdue component is tracked
 * separately, so nothing double-counts. One line per open shortfall cycle.
 *
 * @param {Array<object>} rows - coverage rows (AttentionRow[]) with `cycles`
 * @returns {Array<object>} partial-balance ledger lines
 */
export function buildPartialLedger(rows) {
  const lines = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const isOverdue = (Number(r.overdueAmount) || 0) > 0 || r.displayStatus === 'OVERDUE';
    for (const c of r.cycles || []) {
      if (!(c.shortfall > 0)) continue;
      lines.push({
        id: `${r.id}:${c.cycleStart}`,
        studentId: r.id,
        name: r.name || '—',
        room: r.room || '—',
        property: r.property || '—',
        propertyColor: r.propertyColor ?? null,
        cycleStart: c.cycleStart,
        cycleEnd: c.cycleEnd,
        rangeLabel: c.rangeLabel,
        monthLabel: c.monthLabel,
        rent: r2(c.rent),
        applied: r2(c.applied),
        shortfall: r2(c.shortfall),
        isOverdue,
      });
    }
  }
  return lines.sort((a, b) => b.shortfall - a.shortfall);
}

/**
 * One tenant's open shortfall cycles (for the profile drawer "Partial balances
 * by month" panel). Includes the tenant's tracked shortfall whether or not they
 * are also overdue — it is the money they still owe on those months.
 *
 * @param {object|null} row - one coverage row (AttentionRow) with `cycles`
 * @returns {Array<object>} open shortfall cycles (shortfall > 0)
 */
export function studentPartialCycles(row) {
  return (row?.cycles || []).filter((c) => c && c.shortfall > 0);
}

/**
 * Portfolio totals for the partial-balances header. Pure over the ledger lines so
 * the panel and any KPI read the same numbers.
 *
 * @param {Array<object>} lines - output of buildPartialLedger
 */
export function summarizePartials(lines) {
  const list = Array.isArray(lines) ? lines : [];
  const totalOwed = r2(list.reduce((a, l) => a + (l.shortfall || 0), 0));
  const tenants = new Set(list.map((l) => l.studentId));
  return {
    totalOwed,
    linesCount: list.length,
    tenantsOwing: tenants.size,
  };
}
