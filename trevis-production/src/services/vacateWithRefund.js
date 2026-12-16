/**
 * Vacate a tenant and, when asked, record their refund — in that order.
 *
 * The two writes are separate on purpose: vacating must never be held up or
 * undone by the refund. If the refund fails to save, the tenant stays vacated
 * and the caller is told, so it can say where to record the refund instead.
 *
 * The two database calls are passed in, so this can be tested without one.
 * See docs/superpowers/specs/2026-12-08-refunds-and-costs-design.md.
 *
 * @param {object} args
 * @param {string} args.tenantId
 * @param {string|null} [args.leftOn]   the leaving date ('YYYY-MM-DD'); null → today
 * @param {object|null} [args.refund]   recordRefund() arguments without studentId,
 *                                      or null when no refund is being recorded
 * @param {object} deps
 * @param {(id: string, leftOn: string|null) => Promise<{error: {message?: string}|null}>} deps.removeStudent
 * @param {(refund: object) => Promise<{error: {message?: string}|null}>} deps.recordRefund
 * @returns {Promise<{ vacated: boolean, error: string|null, refundRecorded: boolean, refundError: string|null }>}
 */
export async function vacateWithRefund({ tenantId, leftOn = null, refund = null }, { removeStudent, recordRefund }) {
  let vacate;
  try {
    vacate = await removeStudent(tenantId, leftOn);
  } catch (err) {
    return { vacated: false, error: messageOf(err), refundRecorded: false, refundError: null };
  }
  if (vacate?.error) {
    return { vacated: false, error: messageOf(vacate.error), refundRecorded: false, refundError: null };
  }
  if (!refund) return { vacated: true, error: null, refundRecorded: false, refundError: null };

  try {
    const saved = await recordRefund({ ...refund, studentId: tenantId });
    if (saved?.error) return { vacated: true, error: null, refundRecorded: false, refundError: messageOf(saved.error) };
  } catch (err) {
    return { vacated: true, error: null, refundRecorded: false, refundError: messageOf(err) };
  }
  return { vacated: true, error: null, refundRecorded: true, refundError: null };
}

function messageOf(err) {
  return (err && typeof err === 'object' && err.message) || (typeof err === 'string' && err) || 'Unknown error from the database.';
}
