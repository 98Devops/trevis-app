/**
 * Grounded Partial Balances — the money truth, traceable 1:1 to real payments.
 *
 * THE RULE (owner-locked, INSTALLMENT-AWARE — replaces both the rolling
 * "full-month-grant" model AND the naive per-payment rule that double-counted
 * installments, e.g. Makanaka's $100 + $50 of one $150 month showing as two short
 * lines totalling $150):
 *
 *   Walk the student's CURRENT coverage-chain payments in COVERAGE ORDER, keeping
 *   ONE "open month" accumulator `{ paidSoFar, firstPayment }`, starting empty.
 *   For each payment `p` (amount `a`, rent `R`):
 *     • a >= R  → a SELF-CONTAINED full month. It does NOT touch the accumulator
 *                 (a later full payment never fills an earlier short month) and any
 *                 overflow above R is prepayment, never a shortfall.
 *     • a <  R  → an installment. Open the accumulator if empty, else add to it.
 *                 If paidSoFar reaches R the month is complete → reset to empty
 *                 (tiny overflow discarded). Otherwise it stays open.
 *   A full-rent payment SEALS any open short month (it is a real, finished
 *   shortfall — a later full payment never fills it), then is its own full month.
 *
 *   OPENING-MONTH RULE ("first payment sets tenancy"): the FIRST rent month of the
 *   chain is the move-in / starting balance. Its shortfall counts ONLY while it is
 *   still the current month; once a LATER month opens it is exempt (the tenancy's
 *   start, not a debt). So a covered-ahead student whose first payment was short
 *   owes nothing (Dennise), while a shortfall on any later month is always tracked
 *   (Sasha). Installments of ONE month never double-count.
 *
 * KEY ASSUMPTION (no rent-history table to do better): consecutive sub-rent
 * installments are treated as instalments of ONE month. A genuine second short
 * month is expressed by an explicit remainder (`settles_payment_id`) or by a
 * later >= rent payment; we never infer two short months from two small payments.
 *
 * Three owner decisions baked in:
 *   1. COVERAGE is untouched (sacred engine): a short payment buys exact days
 *      (amount ÷ rate); we do NOT grant a full month. The shortfall is tracked
 *      separately here, so coverage = what the money bought and the balance =
 *      what the month still owes. Both are true and both come from real payments.
 *   2. CLEARING is explicit: a payment carrying `settles_payment_id` = a short
 *      payment's id tops up that month and NEVER appears as its own line; the
 *      target clears once applied >= rent. No month-guessing.
 *   3. SCOPE is the current tenancy: only short payments in the CURRENT coverage
 *      chain count. A gap in coverage starts a new chain, so ancient payments
 *      (possibly made under a different, now-unknown rent — there is no
 *      rent-history table) never resurface as noise.
 *
 * PURE & DETERMINISTIC: no I/O, no clock. Same ledger + rent → same line.
 *
 * @module groundedPartials
 */

import { parseLocalDate } from './dateUtil.js';

const r2 = (n) => Math.round(n * 100) / 100;
const day = (v) => (v ? String(v).slice(0, 10) : null);
const MS = 24 * 60 * 60 * 1000;

/** Is this payment an explicit remainder that settles another payment's month? */
function settlesId(p) {
  return p.settles_payment_id ?? p.settlesPaymentId ?? null;
}

/**
 * The payments belonging to the student's CURRENT continuous coverage chain.
 * A chain breaks when a payment's coverage start is more than 1 day after the
 * previous payment's coverage end (coverage lapsed → a new tenancy run). Returns
 * the last (current) chain. Settlements are excluded (they carry no chain window).
 */
function currentChain(payments) {
  const opens = payments
    .filter((p) => !settlesId(p))
    .map((p) => {
      const start = parseLocalDate(day(p.coverage_start_date) || day(p.payment_date));
      // Prefer the stamped end; else derive it from days_covered; else same-day.
      // (Robustness: a caller that omits coverage_end_date must NOT collapse every
      // payment to a zero-width point — that made the gap detector split each into
      // its own chain and dropped all but the last payment.)
      let end = parseLocalDate(day(p.coverage_end_date));
      const days = Number(p.days_covered);
      if (!end && start && days > 0) {
        end = new Date(start);
        end.setDate(end.getDate() + days - 1);
      }
      if (!end) end = start;
      return { p, start, end };
    })
    .filter((x) => x.start && x.end)
    .sort((a, b) => a.start - b.start);
  if (opens.length === 0) return [];

  let chain = [opens[0]];
  for (let i = 1; i < opens.length; i++) {
    const prevEnd = chain[chain.length - 1].end;
    const gap = (opens[i].start - prevEnd) / MS;
    if (gap > 1.5) chain = [opens[i]]; // real gap → start a fresh chain
    else chain.push(opens[i]);
  }
  return chain.map((x) => x.p);
}

/**
 * Compute a student's open partial-balance lines from their payment ledger.
 *
 * @param {Array<{id?:string, amount:number|string, payment_date?:string,
 *   coverage_start_date?:string, coverage_end_date?:string,
 *   settles_payment_id?:string|null}>} payments
 * @param {number|string} monthlyRent - the room's current monthly rent
 * @returns {{ cycles: Array<{ paymentId:string|undefined, start:string|null,
 *   end:string|null, paidOn:string|null, rent:number, applied:number,
 *   shortfall:number }>, partialShortAmount:number }}
 */
export function computeGroundedPartials(payments, monthlyRent) {
  const rent = Number(monthlyRent) || 0;
  if (rent <= 0) return { cycles: [], partialShortAmount: 0 };

  const list = (Array.isArray(payments) ? payments : [])
    .filter((p) => p && p.amount != null && Number(p.amount) > 0);

  // Fold explicit remainders onto their target payment (the month they settle).
  const settledInto = new Map();
  for (const p of list) {
    const tgt = settlesId(p);
    if (tgt) settledInto.set(tgt, r2((settledInto.get(tgt) || 0) + Number(p.amount)));
  }

  // Only judge payments in the current continuous coverage chain (current tenancy).
  const chain = currentChain(list);

  // Walk in coverage order with ONE open-month accumulator.
  //  - a payment >= rent is a self-contained full month; it SEALS any open short
  //    month (a `short → full → short` history must not merge). Overflow above
  //    rent is prepayment, not a shortfall.
  //  - sub-rent payments are installments of the same month (Makanaka $100+$50).
  //  - OPENING-MONTH RULE (owner: "first payment sets tenancy"): the FIRST rent
  //    month of the chain is the move-in / starting balance. Its shortfall is a
  //    real debt ONLY while it is still the student's current month; once a LATER
  //    month opens, the opening short becomes the tenancy's starting point, not a
  //    tracked debt. So a covered-ahead student whose FIRST payment was short owes
  //    nothing (Dennise: $110 then two full months), while a shortfall on any
  //    LATER month is always tracked (Sasha: full, then a short $100 month).
  const EPS = 1e-6;
  let acc = null;       // { paidSoFar, firstPayment, index }
  let cycleCount = 0;   // rent months opened so far (index of the next one)
  const sealed = [];    // tracked short months, in coverage order
  const finalize = (supersededByLater) => {
    if (!acc) return;
    const isOpeningMonth = acc.index === 0;
    // Drop only a SUPERSEDED opening short (move-in). Keep every other shortfall,
    // including a still-current opening month (the student's real current standing).
    if (!(isOpeningMonth && supersededByLater)) sealed.push(acc);
    acc = null;
  };

  for (const p of chain) {
    const base = Number(p.amount);
    if (base >= rent - EPS) { finalize(true); cycleCount += 1; continue; } // full month
    // Installment. An explicit remainder targeting this payment folds in here.
    const contrib = r2(base + (settledInto.get(p.id) || 0));
    if (acc === null) { acc = { paidSoFar: contrib, firstPayment: p, index: cycleCount }; cycleCount += 1; }
    else acc.paidSoFar = r2(acc.paidSoFar + contrib);
    if (acc.paidSoFar >= rent - EPS) acc = null; // completed by installments → full month
  }
  finalize(false); // end of chain: a still-open short is the CURRENT month → tracked

  // One line per unfilled short month, labelled by its first (opening) payment.
  // Usually zero or one; more only for a student genuinely short across multiple
  // months (which is the honest, non-merged truth).
  const cycles = sealed.map((a) => {
    const p = a.firstPayment;
    return {
      paymentId: p.id,
      start: day(p.coverage_start_date) || day(p.payment_date),
      end: day(p.coverage_end_date),
      paidOn: day(p.payment_date) || day(p.coverage_start_date),
      rent: r2(rent),
      applied: r2(a.paidSoFar),
      shortfall: r2(rent - a.paidSoFar),
    };
  });
  const partialShortAmount = r2(cycles.reduce((s, c) => s + c.shortfall, 0));
  return { cycles, partialShortAmount };
}
