import { hydrate, newId } from './store.js';

/**
 * The database functions the app calls, re-written in JavaScript from their
 * production definitions so the demo behaves the same with no database.
 */

const fail = (message, code = 'P0001') => ({ data: null, error: { code, message, details: null, hint: null } });
const done = (data) => ({ data, error: null });

const OCCUPYING = (s) => s.status !== 'VACANT' && s.status !== 'VACATED';
const BILLABLE = ['ACTIVE', 'PAID', 'PARTIAL', 'OVERDUE'];

function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const monthStart = (iso) => `${iso.slice(0, 7)}-01`;

/**
 * recalculate_student_balances(): for every tenant holding a bed in an active
 * room, set this month's paid amount to what they paid this month (by payment
 * date) and the status that follows from it. Also run by the database after
 * every payment write (see triggers.js). Returns how many tenants it covered.
 */
export function recalculateStudentBalances(store) {
  const { students, rooms, payments, monthly_obligations: obligations } = store.tables;
  const month = monthStart(localDate());
  const now = new Date().toISOString();

  const paidBy = new Map();
  for (const p of payments) {
    if (!p.payment_date || monthStart(p.payment_date) !== month) continue;
    paidBy.set(p.student_id, (paidBy.get(p.student_id) || 0) + Number(p.amount || 0));
  }
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const rowBy = new Map(obligations.filter((o) => o.month === month).map((o) => [o.student_id, o]));

  let count = 0;
  for (const student of students) {
    if (!BILLABLE.includes(student.status)) continue;
    const room = roomById.get(student.room_id);
    if (!room || room.is_active === false) continue;
    const rent = Number(room.rent_per_bed);
    const paid = paidBy.get(student.id) || 0;
    const status = paid >= rent ? 'PAID' : paid > 0 ? 'PARTIAL' : 'OVERDUE';
    const row = rowBy.get(student.id);
    if (row) {
      Object.assign(row, { amount_paid: paid, status, balance: Number(row.amount_due || 0) - paid, updated_at: now });
    } else {
      obligations.push(hydrate('monthly_obligations', {
        id: newId(), student_id: student.id, month, amount_due: rent, amount_paid: paid, status, updated_at: now,
      }));
    }
    count += 1;
  }
  return count;
}

const FUNCTIONS = {
  /** The signed-in user's profile row. */
  get_my_profile(store, auth) {
    const user = auth.currentUser();
    return done(user ? store.tables.profiles.find((p) => p.id === user.id) || null : null);
  },

  /** Move a tenant to another room and record the move. */
  execute_student_transfer(store, _auth, args) {
    const { p_student_id, p_from_room_id, p_to_room_id, p_transfer_date, p_reason = null, p_performed_by = null } = args;
    const { students, rooms, student_transfers: transfers, monthly_obligations: obligations } = store.tables;
    const refuse = (why) => fail(`Transfer failed: ${why}`);

    if (p_from_room_id === p_to_room_id) return refuse('Cannot transfer student to the same room');
    const student = students.find((s) => s.id === p_student_id && OCCUPYING(s));
    if (!student) return refuse('Student not found or inactive');
    if (student.room_id !== p_from_room_id) return refuse('Student is not currently in the specified from_room');
    const from = rooms.find((r) => r.id === p_from_room_id);
    const to = rooms.find((r) => r.id === p_to_room_id);
    if (!from) return refuse('Source room not found');
    if (!to) return refuse('Target room not found');

    const occupied = students.filter((s) => s.room_id === to.id && OCCUPYING(s) && s.id !== student.id).length;
    if (to.bed_capacity - occupied <= 0) {
      return refuse(`Target room is full (capacity: ${to.bed_capacity}, occupied: ${occupied})`);
    }

    const now = new Date().toISOString();
    const transfer = hydrate('student_transfers', {
      id: newId(), student_id: student.id, from_room_id: from.id, to_room_id: to.id,
      transfer_date: p_transfer_date, reason: p_reason, performed_by: p_performed_by, created_at: now,
    });
    transfers.push(transfer);
    student.room_id = to.id;
    student.updated_at = now;

    let obligationUpdated = false;
    if (Number(from.rent_per_bed) !== Number(to.rent_per_bed)) {
      const month = monthStart(localDate());
      const row = obligations.find((o) => o.student_id === student.id && o.month === month);
      if (row) {
        row.amount_due = Number(to.rent_per_bed);
        row.balance = row.amount_due - Number(row.amount_paid || 0);
        row.updated_at = now;
        obligationUpdated = true;
      }
    }

    return done({
      transfer_id: transfer.id,
      obligation_updated: obligationUpdated,
      from_property: from.property_id,
      to_property: to.property_id,
      same_property: from.property_id === to.property_id,
    });
  },

  /** This month's due / paid / status for everyone holding a bed. */
  recalculate_student_balances(store) {
    return done(recalculateStudentBalances(store));
  },

  /** Create the month's rent rows for tenants who do not have one yet. */
  generate_monthly_obligations(store, _auth, { p_month }) {
    const { students, rooms, monthly_obligations: obligations } = store.tables;
    const month = String(p_month).slice(0, 10);
    let count = 0;
    for (const student of students) {
      if (!BILLABLE.includes(student.status)) continue;
      const room = rooms.find((r) => r.id === student.room_id);
      if (!room || room.is_active === false) continue;
      if (obligations.some((o) => o.student_id === student.id && o.month === month)) continue;
      obligations.push(hydrate('monthly_obligations', {
        id: newId(), student_id: student.id, month, amount_due: Number(room.rent_per_bed), amount_paid: 0, status: 'OVERDUE',
      }));
      count += 1;
    }
    return done(count);
  },
};

// Older screens ask for these by other names.
FUNCTIONS.recalculate_all_balances = FUNCTIONS.recalculate_student_balances;

export function runRpc(store, auth, name, args = {}) {
  const fn = FUNCTIONS[name];
  const result = fn
    ? fn(store, auth, args || {})
    : fail(`Could not find the function public.${name} in the schema cache`, 'PGRST202');
  return Promise.resolve(result);
}

export const RPC_NAMES = Object.keys(FUNCTIONS);
