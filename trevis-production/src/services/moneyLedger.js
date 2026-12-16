/**
 * Money ledger — rent received, refunds and costs, month by month.
 *
 * Pure functions, no database. Everything is counted in the month the money
 * moved (payment date, refund date, cost date), never the period a payment
 * covers. "Received" is the income ledger's figure, untouched: refunds are their
 * own line, so recording one never changes a month's received total.
 * See docs/superpowers/specs/2026-12-08-refunds-and-costs-design.md.
 */

import { monthKey } from './incomeLedger.js';

export const COST_KINDS = /** @type {const} */ (['fixed', 'variable']);

/** Must match the CHECK constraint in supabase/R14_refunds_and_costs.sql. */
export const COST_CATEGORIES = /** @type {const} */ ([
  'Rent or lease',
  'Salaries and wages',
  'Electricity and water',
  'Internet',
  'Repairs and maintenance',
  'Cleaning',
  'Security',
  'Supplies',
  'Rates and licences',
  'Transport',
  'Other',
]);

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;
const keyOf = (isoDay) => (typeof isoDay === 'string' && isoDay.length >= 7 ? isoDay.slice(0, 7) : null);

/**
 * What a cost counts for in one month.
 *
 * - variable: its amount, in the month of `cost_date` only.
 * - fixed: its amount in every month from the month of `cost_date` to the month
 *   of `ends_on`. With no end it runs up to and including the current month —
 *   in full — and never into future months.
 *
 * @param {{kind:string, amount:number|string, cost_date:string, ends_on?:string|null}} cost
 * @param {string} key          month asked about, 'YYYY-MM'
 * @param {string} currentKey   the current month, 'YYYY-MM'
 * @returns {number}
 */
export function costInMonth(cost, key, currentKey) {
  if (!cost) return 0;
  const start = keyOf(cost.cost_date);
  const amount = Number(cost.amount) || 0;
  if (!start || amount <= 0) return 0;
  if (cost.kind !== 'fixed') return start === key ? amount : 0;
  const end = keyOf(cost.ends_on) ?? currentKey;
  // 'YYYY-MM' strings sort in calendar order.
  return key >= start && key <= end && key <= currentKey ? amount : 0;
}

/** Is this fixed cost still running in the current month? */
export function isRunning(cost, currentKey) {
  return cost?.kind === 'fixed' && costInMonth(cost, currentKey, currentKey) > 0;
}

/**
 * Month-by-month money for the `months` months ending with the month of `now`,
 * oldest first (the same months as the income ledger's monthlyTotals).
 *
 * @param {object} args
 * @param {Array<{amount:number, date:string, propertyId:string|null}>} args.ledger collectLedger() output
 * @param {Array<{amount:number|string, refund_date:string, property_id:string|null}>} [args.refunds]
 * @param {Array<{kind:string, amount:number|string, cost_date:string, ends_on?:string|null, property_id:string|null}>} [args.costs]
 * @param {Date} [args.now]
 * @param {number} [args.months=12]
 * @param {string|null} [args.propertyId=null] one house, or null for everything.
 *   With a house chosen, costs that belong to the whole business (no house) are
 *   left out of `costs`/`left` and reported separately as `shared`.
 * @returns {Array<{key:string, label:string, received:number, refunds:number, netRent:number,
 *   fixed:number, variable:number, costs:number, left:number, shared:number}>}
 */
export function monthlyMoney({ ledger, refunds = [], costs = [], now = new Date(), months = 12, propertyId = null }) {
  const oneHouse = propertyId != null;
  const currentKey = monthKey(now);

  const received = new Map();
  for (const e of ledger || []) {
    if (oneHouse && e.propertyId !== propertyId) continue;
    const key = keyOf(e.date);
    if (key) received.set(key, (received.get(key) ?? 0) + (Number(e.amount) || 0));
  }

  const refunded = new Map();
  for (const r of refunds || []) {
    if (oneHouse && r.property_id !== propertyId) continue;
    const key = keyOf(r.refund_date);
    if (key) refunded.set(key, (refunded.get(key) ?? 0) + (Number(r.amount) || 0));
  }

  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKey(d);
    let fixed = 0, variable = 0, shared = 0;
    for (const c of costs || []) {
      const amount = costInMonth(c, key, currentKey);
      if (amount === 0) continue;
      if (oneHouse && c.property_id !== propertyId) {
        if (c.property_id == null) shared += amount;
        continue;
      }
      if (c.kind === 'fixed') fixed += amount; else variable += amount;
    }
    const rec = cents(received.get(key) ?? 0);
    const ref = cents(refunded.get(key) ?? 0);
    const total = cents(fixed + variable);
    out.push({
      key,
      label: d.toLocaleString('en-US', { month: 'short', year: 'numeric' }),
      received: rec,
      refunds: ref,
      netRent: cents(rec - ref),
      fixed: cents(fixed),
      variable: cents(variable),
      costs: total,
      left: cents(rec - ref - total),
      shared: cents(shared),
    });
  }
  return out;
}

/**
 * The costs that count in one month, each with the amount it counts for —
 * the list shown under the monthly table.
 * @param {Array<object>} costs
 * @param {string} key          month asked about, 'YYYY-MM'
 * @param {string} currentKey   the current month, 'YYYY-MM'
 * @param {string|null} [propertyId] one house, or null for every cost
 * @returns {Array<object & {counted:number}>}
 */
export function costsInMonth(costs, key, currentKey, propertyId = null) {
  const oneHouse = propertyId != null;
  return (costs || [])
    .filter((c) => !oneHouse || c.property_id === propertyId)
    .map((c) => ({ ...c, counted: costInMonth(c, key, currentKey) }))
    .filter((c) => c.counted > 0)
    .sort((a, b) => (a.kind === b.kind ? String(b.cost_date).localeCompare(String(a.cost_date)) : a.kind === 'fixed' ? -1 : 1));
}

/**
 * The refunds dated in one month, newest first.
 * @param {Array<object>} refunds
 * @param {string} key          'YYYY-MM'
 * @param {string|null} [propertyId] one house, or null for every refund
 * @returns {Array<object>}
 */
export function refundsInMonth(refunds, key, propertyId = null) {
  const oneHouse = propertyId != null;
  return (refunds || [])
    .filter((r) => keyOf(r.refund_date) === key && (!oneHouse || r.property_id === propertyId))
    .sort((a, b) => String(b.refund_date).localeCompare(String(a.refund_date)));
}

/**
 * Total refunded to one tenant so far.
 * @param {Array<object>} refunds
 * @param {string} studentId
 * @returns {number}
 */
export function refundedTo(refunds, studentId) {
  return cents((refunds || [])
    .filter((r) => r.student_id === studentId)
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0));
}
