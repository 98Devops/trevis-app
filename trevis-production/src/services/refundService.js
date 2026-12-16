/**
 * Refund service — the only code that reads and writes the `refunds` table.
 *
 * A refund is money given back to a tenant who has left. It is deliberately
 * NOT a payment: the coverage engine never sees it, and a month's "received"
 * figure never changes because of one. Admin only (enforced by the database).
 * See docs/superpowers/specs/2026-12-08-refunds-and-costs-design.md.
 */

import { supabase, isConfigured } from '../lib/supabase';
import { reportError } from '../lib/sentry.js';
import { toLocalISO } from './dateUtil.js';

export const REFUND_METHODS = /** @type {const} */ (['Cash', 'EcoCash', 'Bank Transfer', 'Zipit', 'Swipe']);

const COLUMNS = 'id, student_id, property_id, amount, refund_date, method, reason, suggested_amount, paid_until, unused_days, recorded_by, created_at';

/** Every refund on record, newest first, with the tenant's name. */
export async function getRefunds() {
  if (!isConfigured) return { data: [], error: null };
  const { data, error } = await supabase
    .from('refunds')
    .select(`${COLUMNS}, students(full_name)`)
    .order('refund_date', { ascending: false })
    .order('created_at', { ascending: false });
  const rows = (data || []).map(({ students, ...r }) => ({
    ...r,
    amount: Number(r.amount),
    suggested_amount: r.suggested_amount == null ? null : Number(r.suggested_amount),
    student_name: students?.full_name ?? 'Unknown tenant',
  }));
  return { data: rows, error };
}

/**
 * Check a refund before it is saved. Returns a message, or null when it is fine.
 *
 * @param {object} args
 * @param {number} args.amount
 * @param {string} args.refundDate      'YYYY-MM-DD'
 * @param {number} args.limit           the most this tenant may still be refunded
 *                                      (refundLimit() from refundCalculator.js)
 * @param {string|null} [args.status]   the tenant's lifecycle status, when known
 * @param {Date} [args.today]
 */
export function refundError({ amount, refundDate, limit, status = null, today = new Date() }) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return 'Enter a refund amount above zero.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(refundDate || ''))) return 'Enter the date the refund was paid.';
  if (refundDate > toLocalISO(today)) return 'The refund date cannot be in the future.';
  if (status && String(status).toUpperCase() === 'ACTIVE') return 'Refunds are for tenants who have left. Vacate the tenant first.';
  if (value > Number(limit) + 0.004) return `That is more than this tenant has paid. The most that can be refunded is $${Number(limit).toFixed(2)}.`;
  return null;
}

/**
 * Record a refund.
 *
 * @param {object} args
 * @param {string} args.studentId
 * @param {string|null} args.propertyId
 * @param {number} args.amount
 * @param {string} args.refundDate          'YYYY-MM-DD'
 * @param {string} args.method              one of REFUND_METHODS
 * @param {string|null} [args.reason]
 * @param {number|null} [args.suggestedAmount]
 * @param {string|null} [args.paidUntil]
 * @param {number|null} [args.unusedDays]
 * @param {string|null} [args.recordedBy]
 * @returns {Promise<{data: object|null, error: {message:string}|null}>}
 */
export async function recordRefund({
  studentId, propertyId = null, amount, refundDate, method = 'Cash', reason = null,
  suggestedAmount = null, paidUntil = null, unusedDays = null, recordedBy = null,
}) {
  if (!isConfigured) return { data: null, error: { message: 'Not configured' } };
  const { data, error } = await supabase
    .from('refunds')
    .insert({
      student_id: studentId,
      property_id: propertyId,
      amount: Math.round(Number(amount) * 100) / 100,
      refund_date: refundDate,
      method,
      reason: reason ? String(reason).trim() || null : null,
      suggested_amount: suggestedAmount,
      paid_until: paidUntil,
      unused_days: unusedDays,
      recorded_by: recordedBy,
    })
    .select(COLUMNS)
    .single();
  if (error) reportError(new Error(`recordRefund failed: ${error.message}`), { studentId });
  return { data, error };
}

/** Remove a refund recorded by mistake. */
export async function deleteRefund(id) {
  if (!isConfigured) return { error: { message: 'Not configured' } };
  const { error } = await supabase.from('refunds').delete().eq('id', id);
  if (error) reportError(new Error(`deleteRefund failed: ${error.message}`), { id });
  return { error };
}
