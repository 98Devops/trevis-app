/**
 * Refund calculator — what to suggest giving back to a tenant who has left.
 *
 * The rule (owner's decision, 2026-12-08): the unused days after the tenant
 * left, up to the paid-until date the screens show, at the daily rate.
 *
 * Pure functions, no database. Refunds never feed the coverage engine: a refund
 * is only recorded for a tenant who has already left, so no paid-through date,
 * status or balance depends on it. See
 * docs/superpowers/specs/2026-12-08-refunds-and-costs-design.md.
 */

import { parseLocalDate } from './dateUtil.js';
import { isFullMonthGrant } from './coverageModel.js';
import { computeFullMonthCoverage } from './fullMonthCoverage.js';

/** Days in the month the engine bills by (daily rate = monthly rent / 30, always). */
const CYCLE_DAYS = 30;
const MS_PER_DAY = 86400000;

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Local calendar day for a 'YYYY-MM-DD' string or a Date; null when unusable. */
function toDay(value) {
  if (!value) return null;
  const d = value instanceof Date ? new Date(value.getFullYear(), value.getMonth(), value.getDate()) : parseLocalDate(String(value).slice(0, 10));
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/**
 * Whole days after `leftOn`, up to and including `paidUntil`.
 * 0 when the tenant left on or after the paid-until date, or either date is missing.
 * @param {string|Date|null} leftOn
 * @param {string|Date|null} paidUntil
 * @returns {number}
 */
export function unusedDaysBetween(leftOn, paidUntil) {
  const left = toDay(leftOn);
  const until = toDay(paidUntil);
  if (!left || !until) return 0;
  // Round, not floor: two local midnights can be 23 or 25 hours apart across a
  // clock change.
  const days = Math.round((until.getTime() - left.getTime()) / MS_PER_DAY);
  return days > 0 ? days : 0;
}

/**
 * The paid-until date for a tenant whose own coverage fields were cleared when
 * they were vacated: the stamp on their latest payment (the last one the replay
 * processed, so it is the date the screens showed just before they left).
 *
 * @param {Array<{date?:string, coverEnd?:string|null}>} payHistory toPayHistory() output
 * @returns {string|null} 'YYYY-MM-DD'
 */
export function latestPaidUntil(payHistory) {
  let best = null;
  for (const p of payHistory || []) {
    if (!p || !p.coverEnd) continue;
    const date = String(p.date || '');
    const end = String(p.coverEnd).slice(0, 10);
    // Latest payment wins; two payments on the same day → the later stamp.
    if (!best || date > best.date || (date === best.date && end > best.end)) best = { date, end };
  }
  return best ? best.end : null;
}

/**
 * Suggested refund for a tenant who has left.
 *
 * @param {object} args
 * @param {string|Date|null} args.paidUntil   the paid-until date the screens show
 * @param {string|Date|null} args.leftOn      the day the tenant left
 * @param {number|string} args.monthlyRent    the room's monthly rent
 * @param {number} [args.alreadyRefunded=0]   refunds already recorded since they left
 * @param {number} [args.carriedShortfall=0]  full-month model only: rent granted but
 *                                            not yet paid for. Leave at 0 otherwise.
 * @returns {{ suggested: number, unusedDays: number, unusedValue: number }}
 */
export function suggestRefund({ paidUntil, leftOn, monthlyRent, alreadyRefunded = 0, carriedShortfall = 0 }) {
  const rent = Number(monthlyRent) || 0;
  const unusedDays = rent > 0 ? unusedDaysBetween(leftOn, paidUntil) : 0;
  // rent × days ÷ 30, rounded once: 15 unused days on $100 rent is exactly $50.00
  // (the engine's rounded daily rate of $3.33 would give $49.95).
  const unusedValue = cents((rent * unusedDays) / CYCLE_DAYS);
  const suggested = cents(Math.max(0, unusedValue - (Number(carriedShortfall) || 0) - (Number(alreadyRefunded) || 0)));
  return { suggested, unusedDays, unusedValue };
}

/**
 * The most that may still be refunded to a tenant: everything they have paid,
 * less everything already refunded to them. Never below zero.
 * @param {number} totalPaid
 * @param {number} totalRefunded
 * @returns {number}
 */
export function refundLimit(totalPaid, totalRefunded) {
  return cents(Math.max(0, (Number(totalPaid) || 0) - (Number(totalRefunded) || 0)));
}

/**
 * Check a leaving date. Returns an error message, or null when it is fine.
 * @param {string} leftOn   'YYYY-MM-DD'
 * @param {object} [opts]
 * @param {string|null} [opts.checkIn] the tenant's check-in date
 * @param {Date} [opts.today]
 * @returns {string|null}
 */
export function leavingDateError(leftOn, { checkIn = null, today = new Date() } = {}) {
  const left = toDay(leftOn);
  if (!left) return 'Enter the date they left.';
  if (left.getTime() > toDay(today).getTime()) return 'The leaving date cannot be in the future.';
  const start = toDay(checkIn);
  if (start && left.getTime() < start.getTime()) return 'The leaving date cannot be before check-in.';
  return null;
}

/**
 * Everything the refund form shows for one tenant, from the records already in
 * memory: the paid-until date, the unused days, the suggestion, and the two
 * plain facts beside it (total paid, days here since check-in) that let the
 * owner spot a tenant who had unpaid gaps.
 *
 * @param {object} args
 * @param {Array<{id?:string, amount:number, date:string, coverEnd?:string|null}>} args.payHistory
 * @param {number|string} args.monthlyRent
 * @param {string|null} args.leftOn             the leaving date
 * @param {string|null} [args.paidUntil]        the date the screens show now, when the
 *                                              tenant is still active; omitted → the
 *                                              stamp on their latest payment
 * @param {string|null} [args.checkIn]
 * @param {number} [args.refunded=0]            total already refunded to this tenant
 * @param {boolean} [args.fullMonth]            defaults to the live coverage model
 * @returns {{ paidUntil: string|null, unusedDays: number, unusedValue: number, suggested: number,
 *   totalPaid: number, refunded: number, limit: number, daysHere: number|null, carriedShortfall: number }}
 */
export function refundFacts({
  payHistory, monthlyRent, leftOn, paidUntil = null, checkIn = null, refunded = 0, fullMonth = isFullMonthGrant(),
}) {
  const history = payHistory || [];
  const until = paidUntil || latestPaidUntil(history);
  const totalPaid = cents(history.reduce((sum, p) => sum + (Number(p?.amount) || 0), 0));

  // Full-month model only: the paid-until date includes days that were granted
  // but not yet paid for, so what is still owed comes off the suggestion.
  let carriedShortfall = 0;
  if (fullMonth) {
    const cov = computeFullMonthCoverage(
      history.map((p) => ({ id: p.id, amount: p.amount, payment_date: p.date })),
      monthlyRent,
    );
    carriedShortfall = cents(cov.cycles.reduce((sum, c) => sum + (Number(c.shortfall) || 0), 0));
  }

  const { suggested, unusedDays, unusedValue } = suggestRefund({
    paidUntil: until, leftOn, monthlyRent, alreadyRefunded: refunded, carriedShortfall,
  });
  const limit = refundLimit(totalPaid, refunded);

  const start = toDay(checkIn);
  const left = toDay(leftOn);
  const daysHere = start && left && left.getTime() >= start.getTime()
    ? Math.round((left.getTime() - start.getTime()) / MS_PER_DAY) + 1
    : null;

  return {
    paidUntil: until,
    unusedDays,
    unusedValue,
    // Never suggest more than the tenant has actually paid.
    suggested: Math.min(suggested, limit),
    totalPaid,
    refunded: cents(refunded),
    limit,
    daysHere,
    carriedShortfall,
  };
}
