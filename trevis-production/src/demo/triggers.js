import { hydrate, newId } from './store.js';
import { recalculateStudentBalances } from './rpc.js';

/**
 * The production database keeps each tenant's "this month" row
 * (monthly_obligations) in step by itself, with triggers that fire whenever a
 * payment or a tenant is written. The dashboard's "Collected this month" reads
 * those rows, so the demo has to do the same bookkeeping or the card would not
 * move when a visitor records a payment.
 *
 * Each function below is the JavaScript twin of a production trigger function.
 */

const statusFor = (paid, due) => (paid >= due ? 'PAID' : paid > 0 ? 'PARTIAL' : 'OVERDUE');

function currentMonthStart() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

/** payments, after insert/update, per row — trg_update_obligation. */
function updateMonthlyObligation(store, payment) {
  if (!payment.month_year) return;
  const { payments, students, rooms, monthly_obligations: obligations } = store.tables;
  const month = `${payment.month_year}-01`;
  const paid = payments
    .filter((p) => p.student_id === payment.student_id && p.month_year === payment.month_year)
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const row = obligations.find((o) => o.student_id === payment.student_id && o.month === month);
  if (!row) {
    const student = students.find((s) => s.id === payment.student_id);
    const room = student && rooms.find((r) => r.id === student.room_id);
    const due = Number(room?.rent_per_bed || 0);
    obligations.push(hydrate('monthly_obligations', {
      id: newId(), student_id: payment.student_id, month, amount_due: due, amount_paid: paid,
      status: statusFor(paid, due), due_date: month,
    }));
    return;
  }
  const due = Number(row.amount_due || 0);
  Object.assign(row, { amount_paid: paid, status: statusFor(paid, due), balance: due - paid, updated_at: new Date().toISOString() });
}

/** students, after insert, per row — trg_new_student_obligation. */
function createObligationForNewStudent(store, student) {
  const { rooms, monthly_obligations: obligations } = store.tables;
  const room = rooms.find((r) => r.id === student.room_id);
  if (!room || room.rent_per_bed == null) return;
  const month = currentMonthStart();
  if (obligations.some((o) => o.student_id === student.id && o.month === month)) return;
  obligations.push(hydrate('monthly_obligations', {
    id: newId(), student_id: student.id, month, amount_due: Number(room.rent_per_bed), amount_paid: 0,
    status: 'OVERDUE', due_date: month,
  }));
}

/**
 * Run after a write has been applied.
 * @param {'insert'|'update'|'delete'|'upsert'} op
 * @param {object[]} rows the rows that were written (or removed)
 */
export function runTriggers(store, table, op, rows) {
  if (rows.length === 0) return;
  if (table === 'payments') {
    if (op !== 'delete') rows.forEach((row) => updateMonthlyObligation(store, row));
    recalculateStudentBalances(store); // payments_recalculate_trigger (per statement)
  }
  if (table === 'students' && (op === 'insert' || op === 'upsert')) {
    rows.forEach((row) => createObligationForNewStudent(store, row));
  }
}
