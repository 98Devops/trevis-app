/**
 * Full-Month-Grant coverage engine (owner-locked model, flag-gated).
 *
 * THE MODEL (see coverageModel.js / PRODUCT_DECISIONS.md §"Full month grant"):
 * a payment that OPENS a rent month grants the FULL 30 coverage days for that
 * month immediately, even if paid short. The unpaid remainder becomes a tracked
 * per-cycle balance carried forward until it is paid. A later payment fills the
 * current open cycle's shortfall FIRST; only the remainder opens the next full
 * month (which again grants 30 days and tracks its own shortfall).
 *
 * INVARIANT (proved by construction): a new cycle is opened short only as the
 * LAST act of a payment, so at any moment AT MOST ONE cycle carries a shortfall —
 * always the most recent. Therefore the tracked balance is a single line, and
 * total balance = last cycle's shortfall (+ time-overdue, added by the reader).
 *
 * DETERMINISTIC & PURE: no I/O, no clock. Same ledger → same cycles, so the
 * rebuild writer and the balance reader stay in lockstep. Coverage days are
 * bounded to recorded payments (each cycle opens only with real money), so this
 * can never invent phantom debt.
 *
 * @module fullMonthCoverage
 */

import { parseLocalDate, toLocalISO } from './dateUtil.js';

const CYCLE_DAYS = 30;
const r2 = (n) => Math.round(n * 100) / 100;

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

/**
 * Replay a payment ledger under the full-month-grant model.
 *
 * @param {Array<{id?:string, amount:number|string, payment_date:string|Date}>} payments
 * @param {number|string} monthlyRent
 * @returns {{
 *   cycles: Array<{ start: string, end: string, rent: number, applied: number, shortfall: number }>,
 *   stamps: Array<{ id: string|undefined, coverage_start_date: string, coverage_end_date: string, days_covered: number }>,
 *   coverageStart: string|null,
 *   coverageEnd: string|null,
 *   chainStart: string|null,
 *   dailyRate: number,
 * }}
 */
export function computeFullMonthCoverage(payments, monthlyRent) {
  const rent = Number(monthlyRent) || 0;
  const dailyRate = rent > 0 ? r2(rent / CYCLE_DAYS) : 0;
  const empty = { cycles: [], stamps: [], coverageStart: null, coverageEnd: null, chainStart: null, dailyRate };
  if (rent <= 0) return empty;

  const valid = (Array.isArray(payments) ? payments : [])
    .filter((p) => p && p.payment_date != null && p.amount != null && Number(p.amount) > 0)
    .map((p, i) => ({ p, i }))
    // Payment order (rebuild order); stable tie-break preserves input order for
    // same-day payments so the replay is deterministic.
    .sort((a, b) => {
      const c = String(a.p.payment_date).slice(0, 10).localeCompare(String(b.p.payment_date).slice(0, 10));
      return c !== 0 ? c : a.i - b.i;
    })
    .map((x) => x.p);
  if (valid.length === 0) return empty;

  const cycles = []; // { start: Date, end: Date, rent, applied }
  const stamps = [];
  let lastEnd = null;    // Date — end of the most recent cycle
  let chainStart = null; // Date — start of the current continuous chain

  for (const p of valid) {
    let money = Number(p.amount);
    const payDate = parseLocalDate(p.payment_date);

    let fillStart = null;   // window this payment touched by FILLING a shortfall
    let fillEnd = null;
    let openStart = null;   // first cycle this payment OPENED
    let openEnd = null;     // last cycle this payment OPENED
    let openedDays = 0;

    // 1. Fill the open shortfall of the most recent cycle first (oldest debt,
    //    carried across gaps). Adds coverage MONEY, not coverage DAYS.
    const openCycle = cycles.length ? cycles[cycles.length - 1] : null;
    if (openCycle && openCycle.applied < openCycle.rent && money > 0) {
      const fill = Math.min(money, openCycle.rent - openCycle.applied);
      openCycle.applied = r2(openCycle.applied + fill);
      money = r2(money - fill);
      fillStart = openCycle.start;
      fillEnd = openCycle.end;
    }

    // 2. Remaining money opens new full-month cycles (each grants 30 days).
    while (money > 0.0001) {
      let start;
      if (lastEnd === null) {
        start = payDate;             // first cycle ever
        chainStart = start;
      } else {
        const contiguous = payDate <= addDays(lastEnd, 1); // within coverage or the very next day
        if (contiguous) {
          start = addDays(lastEnd, 1);
        } else {
          start = payDate;           // real gap — coverage had lapsed → new chain
          chainStart = start;
        }
      }
      const end = addDays(start, CYCLE_DAYS - 1);
      const applied = Math.min(money, rent);
      cycles.push({ start, end, rent, applied });
      money = r2(money - applied);
      lastEnd = end;
      if (openStart === null) openStart = start;
      openEnd = end;
      openedDays += CYCLE_DAYS;
    }

    // Per-payment stamp for coverageBreakdown / the derived cache. A payment that
    // opened cycles stamps that opened window (its real coverage days); a pure
    // shortfall fill stamps the filled window with 0 days.
    const sStart = openStart ?? fillStart;
    const sEnd = openEnd ?? fillEnd;
    stamps.push({
      id: p.id,
      coverage_start_date: sStart ? toLocalISO(sStart) : null,
      coverage_end_date: sEnd ? toLocalISO(sEnd) : null,
      days_covered: openedDays,
    });
  }

  const outCycles = cycles.map((c) => ({
    start: toLocalISO(c.start),
    end: toLocalISO(c.end),
    rent: r2(c.rent),
    applied: r2(c.applied),
    shortfall: Math.max(0, r2(c.rent - c.applied)),
  }));

  return {
    cycles: outCycles,
    stamps,
    coverageStart: chainStart ? toLocalISO(chainStart) : null,
    coverageEnd: lastEnd ? toLocalISO(lastEnd) : null,
    chainStart: chainStart ? toLocalISO(chainStart) : null,
    dailyRate,
  };
}

/** Short calendar-day label, e.g. "31 Jul". */
function dayLabel(iso) {
  if (!iso) return '';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  return isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Cycle date-range label (the primary panel label), e.g. "31 Jul → 29 Aug". */
export function formatCycleRange(startISO, endISO) {
  const start = dayLabel(startISO);
  const endD = endISO ? new Date(`${String(endISO).slice(0, 10)}T00:00:00`) : null;
  const end = endD && !isNaN(endD.getTime())
    ? endD.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : dayLabel(endISO);
  return `${start} → ${end}`;
}

/** Calendar-month label DERIVED from the cycle's start date, e.g. "Jul 2026". */
export function cycleMonthLabel(startISO) {
  if (!startISO) return '';
  const d = new Date(`${String(startISO).slice(0, 10)}T00:00:00`);
  return isNaN(d.getTime()) ? String(startISO) : d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}
