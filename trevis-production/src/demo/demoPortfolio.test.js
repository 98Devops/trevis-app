// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import snapshot from './snapshot.json';

/**
 * The whole point of the demo: the REAL app code, running on the built-in
 * snapshot, shows the same figures the source system showed on the snapshot
 * date — and keeps working when a visitor records, vacates or transfers.
 *
 * The expected figures come from demo-data/raw-export-<date>.check.json, which
 * holds totals counted by the source database itself, independently of this code.
 */
const AS_OF = snapshot.meta.asOf;
const checkPath = fileURLToPath(new URL(`../../demo-data/raw-export-${AS_OF}.check.json`, import.meta.url));
const source = existsSync(checkPath) ? JSON.parse(readFileSync(checkPath, 'utf8')) : null;

const [Y, M, D] = AS_OF.split('-').map(Number);

/** A fresh, untouched copy of the demo for every test. */
async function loadApp() {
  vi.resetModules();
  const [{ supabase }, property, student, coverage, transfer, authSvc, ledger, helpers, classifier] = await Promise.all([
    import('../lib/supabase.js'),
    import('../services/propertyService.js'),
    import('../services/studentService.js'),
    import('../services/coverageDatabaseService.js'),
    import('../services/transferService.js'),
    import('../services/authService.js'),
    import('../services/incomeLedger.js'),
    import('../parts/p2_helpers.jsx'),
    import('../services/statusClassifier.js'),
  ]);
  const figures = async () => {
    const { data, error, unallocated } = await property.getProperties();
    if (error) throw new Error(error.message);
    const props = helpers.buildProps(data);
    const entries = ledger.collectLedger(props, unallocated);
    return { raw: data, props, unallocated, entries, months: ledger.monthlyTotals(entries, new Date(), 12) };
  };
  const payment = await import('../services/paymentService.js');
  return { supabase, property, student, coverage, transfer, authSvc, ledger, classifier, payment, figures };
}

/** What the dashboard's "Collected this month" card adds up (before room-less tenants). */
const collectedCard = (f) => f.props.reduce((a, p) => a + p.collected, 0);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Y, M - 1, D, 10, 0, 0));
});
afterEach(() => { vi.useRealTimers(); });

describe('the demo shows the source system\'s figures', () => {
  it.runIf(source)('every month\'s money received matches the source database', async () => {
    const { months, entries } = await (await loadApp()).figures();
    expect(months).toHaveLength(12);
    for (const m of months) {
      expect([m.key, m.collected]).toEqual([m.key, source.byMonth[m.key]?.received ?? 0]);
    }
    // Every payment is reachable through the screens' own data path — none lost
    // because its tenant has left or its room was removed.
    expect(entries).toHaveLength(source.payments);
    expect(entries.reduce((a, e) => a + e.amount, 0)).toBe(source.received);
  });

  it.runIf(source)('the portfolio has the same shape', async () => {
    const { props, unallocated, raw } = await (await loadApp()).figures();
    expect(props).toHaveLength(source.properties);
    expect(props.reduce((a, p) => a + p.rooms.length, 0)).toBe(source.rooms);
    expect(props.reduce((a, p) => a + p.students, 0)).toBe(source.active);
    expect(unallocated).toHaveLength(source.roomless);
    expect(raw.flatMap((p) => p.rooms).reduce((a, r) => a + r.bed_capacity, 0)).toBe(source.beds);
    expect(props.reduce((a, p) => a + p.totalBeds, 0)).toBe(source.beds);
    // Expected rent is what the people holding a bed today owe for the month.
    expect(props.reduce((a, p) => a + p.expected, 0)).toBe(source.expectedRent);
  });

  it.runIf(source)('sorts tenants into the same current / expiring / overdue groups', async () => {
    const { coverage, classifier } = await loadApp();
    const rows = await coverage.getAllStudentsCoverageStrict();
    const summary = classifier.classifyPortfolio(rows);
    const byStatus = {};
    for (const d of summary.details) byStatus[d.classification.status] = (byStatus[d.classification.status] || 0) + 1;
    expect(summary.total).toBe(source.active);
    expect(byStatus).toEqual({
      OVERDUE: source.coverage.overdue,
      DUE_TODAY: source.coverage.endsToday,
      EXPIRING_SOON: source.coverage.endsWithin7,
      CURRENT: source.coverage.endsLater,
    });
  });
});

describe('the demo carries no real identities', () => {
  it('has no contact details, ID numbers, notes or receipts in the snapshot', () => {
    for (const s of snapshot.students) {
      for (const col of ['phone', 'national_id', 'emergency_contact_name', 'emergency_contact_phone', 'notes']) {
        expect(s[col] ?? null).toBeNull();
      }
    }
    for (const p of snapshot.payments) {
      expect(p.notes ?? null).toBeNull();
      expect(p.receipt_number ?? null).toBeNull();
    }
    for (const t of snapshot.student_transfers) expect(t.reason ?? null).toBeNull();
  });

  it('gives every tenant a different invented name', () => {
    const names = snapshot.students.map((s) => s.full_name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('a visitor can use it like the real thing', () => {
  it('signs in as the demo admin', async () => {
    const { authSvc } = await loadApp();
    const { data, error } = await authSvc.signIn('anyone@example.com', 'anything');
    expect(error).toBeNull();
    expect(data).toMatchObject({ email: 'demo@propnest.app', role: 'ADMIN' });
    expect((await authSvc.getCurrentUser()).data.role).toBe('ADMIN');
  });

  it('recording a payment extends cover and adds to this month only', async () => {
    const app = await loadApp();
    const before = await app.figures();
    const room = before.raw.flatMap((p) => p.rooms).find((r) => r.students.some((s) => s.status === 'ACTIVE'));
    const tenant = room.students.find((s) => s.status === 'ACTIVE');
    const rent = room.rent_per_bed;
    const { data: was } = await app.student.getStudentById(tenant.id);

    const result = await app.coverage.recordPaymentWithCoverage({
      studentId: tenant.id, amount: rent, paymentDate: AS_OF, paymentMethod: 'Cash', recordedBy: null,
    });
    expect(result.rebuildError).toBeNull();
    expect(result.payment.amount).toBe(rent);

    const { data: now } = await app.student.getStudentById(tenant.id);
    expect(now.coverage_end > (was.coverage_end || '')).toBe(true);

    const after = await app.figures();
    const last = (f) => f.months[f.months.length - 1].collected;
    expect(last(after) - last(before)).toBe(rent);
    expect(after.months.slice(0, -1)).toEqual(before.months.slice(0, -1));
    expect(after.entries).toHaveLength(before.entries.length + 1);
    // The dashboard's "Collected this month" card moves too. It reads the
    // per-tenant month rows the database keeps in step with triggers.
    expect(collectedCard(after) - collectedCard(before)).toBe(rent);

    // ...and comes back down when the payment is deleted.
    const removed = await app.payment.deletePayment(result.payment.id);
    expect(removed.error).toBeNull();
    const undone = await app.figures();
    expect(collectedCard(undone)).toBe(collectedCard(before));
    expect(undone.months).toEqual(before.months);
  });

  it.runIf(source)('opens on the month-to-date figure the source system shows', async () => {
    const { props, months } = await (await loadApp()).figures();
    const thisMonth = months[months.length - 1];
    expect(thisMonth.collected).toBe(source.byMonth[thisMonth.key].received);
    // Card = tenants in a bed + former tenants; room-less former tenants are
    // added by the portfolio hook, so the card can only be at or below the month.
    expect(collectedCard({ props })).toBeLessThanOrEqual(thisMonth.collected);
  });

  it('vacating a tenant frees the bed and changes no month\'s total', async () => {
    const app = await loadApp();
    const before = await app.figures();
    const tenant = before.props.flatMap((p) => p.rooms).flatMap((r) => r.students).find((s) => s.payHistory.length > 2);

    const { error } = await app.student.removeStudent(tenant.id);
    expect(error).toBeNull();

    const after = await app.figures();
    expect(after.months).toEqual(before.months);
    expect(after.props.reduce((a, p) => a + p.students, 0)).toBe(before.props.reduce((a, p) => a + p.students, 0) - 1);
    const { data: row } = await app.student.getStudentById(tenant.id);
    expect(row).toMatchObject({ status: 'VACATED', check_out_date: AS_OF, coverage_end: null });
  });

  it('transfers a tenant to a free bed and shows it in their history', async () => {
    const app = await loadApp();
    const { raw } = await app.figures();
    const property = raw[0];
    const fromRoom = property.rooms.find((r) => r.students.some((s) => s.status === 'ACTIVE'));
    const tenant = fromRoom.students.find((s) => s.status === 'ACTIVE');
    const { data: free } = await app.transfer.getAvailableRooms(property.id, tenant.id);
    const toRoom = free.find((r) => r.id !== fromRoom.id);
    expect(toRoom).toBeTruthy();

    const result = await app.transfer.executeTransfer({
      studentId: tenant.id, fromRoomId: fromRoom.id, toRoomId: toRoom.id, transferDate: AS_OF, reason: 'Closer to the kitchen',
      performedBy: snapshot.profiles[0].id,
    });
    expect(result).toMatchObject({ success: true });
    expect(result.rebuildError ?? null).toBeNull();

    const { data: moved } = await app.student.getStudentById(tenant.id);
    expect(moved.room_id).toBe(toRoom.id);
    const { data: history, error } = await app.transfer.getTransferHistory(tenant.id);
    expect(error).toBeNull();
    expect(history[0]).toMatchObject({ reason: 'Closer to the kitchen', toRoomNumber: toRoom.roomNumber, performedByName: 'Demo Admin' });
  });

  it('archives a room former tenants paid in, and refuses an occupied one', async () => {
    const app = await loadApp();
    const { raw } = await app.figures();
    const rooms = raw.flatMap((p) => p.rooms);
    const occupied = rooms.find((r) => r.students.some((s) => s.status === 'ACTIVE'));
    expect((await app.property.removeRoom(occupied.id)).error.message).toMatch(/Cannot remove room/);

    const emptied = rooms.find((r) => r.students.length > 0 && r.students.every((s) => s.status === 'VACATED'));
    if (emptied) {
      const before = await app.figures();
      const res = await app.property.removeRoom(emptied.id);
      expect(res).toMatchObject({ error: null, archived: true });
      expect((await app.figures()).months).toEqual(before.months);
    }

    const dup = await app.property.addRoom(occupied.property_id, occupied.room_number, 2, 100, null);
    expect(dup.error.code).toBe('23505');
  });

  it('adds a tenant to a room with a free bed', async () => {
    const app = await loadApp();
    const { data: free } = await app.transfer.getAllAvailableRooms();
    expect(free.length).toBeGreaterThan(0);
    const before = await app.figures();
    const { data, error } = await app.student.addStudent({ full_name: 'New Tenant', room_id: free[0].id, check_in_date: AS_OF, status: 'ACTIVE' });
    expect(error).toBeNull();
    expect(data.id).toBeTruthy();
    const after = await app.figures();
    expect(after.props.reduce((a, p) => a + p.students, 0)).toBe(before.props.reduce((a, p) => a + p.students, 0) + 1);
    // Their rent joins this month's expected figure straight away.
    const expected = (f) => f.props.reduce((a, p) => a + p.expected, 0);
    expect(expected(after) - expected(before)).toBe(free[0].rentPerBed);
    const { data: month } = await app.supabase.from('monthly_obligations').select('amount_due, amount_paid, status').eq('student_id', data.id);
    expect(month).toEqual([{ amount_due: free[0].rentPerBed, amount_paid: 0, status: 'OVERDUE' }]);
  });
});
