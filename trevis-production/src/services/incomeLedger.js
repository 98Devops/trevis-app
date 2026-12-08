/**
 * Income ledger — every payment ever received, regardless of where the tenant
 * who made it is today.
 *
 * Money received is a fact about PAYMENTS. Occupancy, expected rent and arrears
 * are facts about who holds a bed NOW. Mixing the two is what made a month's
 * "received" figure shrink whenever a tenant was vacated or a room was removed:
 * the totals were summed over current tenants only. Everything that reports
 * money received (monthly trend, recent payments, the calendar, exports) reads
 * this ledger instead.
 */

/** Label used for payments whose room was deleted before rooms were archived. */
export const REMOVED_ROOM_LABEL = 'Removed room';

/** 'YYYY-MM' for a Date, in local time. */
export function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Map raw `payments` rows to the payHistory shape the UI uses.
 * coverStart/coverEnd/coverDays = the engine-stamped period each payment bought
 * (written by rebuildStudentCoverage) — the trace behind partial-balance tracking.
 */
export function toPayHistory(payments) {
  return (payments || []).map((p) => ({
    id: p.id, amount: Number(p.amount), date: p.payment_date,
    method: p.payment_method, receipt: p.receipt_number, notes: p.notes,
    coverStart: p.coverage_start_date || null,
    coverEnd: p.coverage_end_date || null,
    coverDays: p.days_covered ?? null,
  }));
}

/** Sum of the payments in a payHistory that were dated in `key` ('YYYY-MM'). */
export function paidInMonth(payHistory, key) {
  return (payHistory || [])
    .filter((p) => typeof p.date === 'string' && p.date.startsWith(key))
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
}

/**
 * Flatten the portfolio into one entry per payment.
 *
 * @param {Array} properties   buildProps() output (rooms[].students + formerTenants)
 * @param {Array} [unallocated] raw student rows with no room (their room was
 *                              deleted), each with a nested `payments` array
 * @returns {Array<{id:string, amount:number, date:string, method?:string, receipt?:string,
 *   studentId:string, studentName:string, property:string, propertyId:string|null,
 *   room:string, former:boolean}>}
 */
export function collectLedger(properties, unallocated = []) {
  const out = [];
  const push = (pay, who) => {
    if (!pay.date) return;
    out.push({
      id: pay.id, amount: Number(pay.amount || 0), date: pay.date, method: pay.method, receipt: pay.receipt,
      ...who,
    });
  };

  for (const p of properties || []) {
    for (const r of p.rooms || []) {
      for (const s of r.students || []) {
        for (const pay of s.payHistory || []) {
          push(pay, { studentId: s.id, studentName: s.name, property: p.name, propertyId: p.id, room: r.no, former: false });
        }
      }
    }
    for (const t of p.formerTenants || []) {
      for (const pay of t.payHistory || []) {
        push(pay, { studentId: t.id, studentName: t.name, property: p.name, propertyId: p.id, room: t.room, former: true });
      }
    }
  }

  for (const s of unallocated || []) {
    for (const pay of toPayHistory(s.payments)) {
      push(pay, { studentId: s.id, studentName: s.full_name, property: REMOVED_ROOM_LABEL, propertyId: null, room: '—', former: true });
    }
  }

  return out;
}

/** Total received in one month ('YYYY-MM'), by payment date. */
export function receivedInMonth(ledger, key) {
  return (ledger || [])
    .filter((e) => e.date.startsWith(key))
    .reduce((sum, e) => sum + e.amount, 0);
}

/**
 * Received per month for the `months` months ending with the month of `now`.
 * @returns {Array<{key:string, label:string, collected:number}>}
 */
export function monthlyTotals(ledger, now = new Date(), months = 12) {
  const byMonth = new Map();
  for (const e of ledger || []) {
    const key = e.date.slice(0, 7);
    byMonth.set(key, (byMonth.get(key) ?? 0) + e.amount);
  }
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKey(d);
    out.push({ key, label: d.toLocaleString('en-US', { month: 'short' }), collected: byMonth.get(key) ?? 0 });
  }
  return out;
}
