import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildProps } from '../parts/p2_helpers.jsx';
import { collectLedger, monthlyTotals, receivedInMonth } from './incomeLedger.js';

/**
 * Money received is a fact about PAYMENTS, not about who holds a bed today.
 *
 * Regression guard for the accounting mismatch reported 2026-12-07: vacating a
 * tenant (or removing their room) made every payment they had ever made vanish
 * from "Collected" and from the monthly received figures, because the totals
 * were summed only over tenants currently in a bed.
 */

const NOW = new Date(2026, 11, 7); // 7 Dec 2026, local time

const pay = (id, amount, date) => ({
  id, amount, payment_date: date, payment_method: 'Cash', receipt_number: null, month_year: date.slice(0, 7), notes: null,
});

const student = (id, status, payments, extra = {}) => ({
  id, full_name: `Tenant ${id}`, status, check_in_date: '2026-06-01', check_out_date: status === 'VACATED' ? '2026-12-03' : null,
  monthly_obligations: [], payments, ...extra,
});

/** One property, one 2-bed room at 110, two tenants who each paid in Nov and Dec. */
const portfolio = (statusOfB = 'ACTIVE') => [{
  id: 'p1', name: 'King Fisher', location: 'Riverside',
  rooms: [{
    id: 'r1', room_number: 'Room 1', bed_capacity: 2, rent_per_bed: 110, is_active: true,
    students: [
      student('a', 'ACTIVE', [pay('a-nov', 110, '2026-11-02'), pay('a-dec', 110, '2026-12-01')]),
      student('b', statusOfB, [pay('b-nov', 110, '2026-11-03'), pay('b-dec', 110, '2026-12-02')]),
    ],
  }],
}];

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); });

describe('buildProps — vacating a tenant keeps their money in the figures', () => {
  it('still counts a vacated tenant\'s payment in this month\'s Collected', () => {
    const before = buildProps(portfolio('ACTIVE'))[0];
    const after = buildProps(portfolio('VACATED'))[0];

    expect(before.collected).toBe(220);
    expect(after.collected).toBe(220); // was 110 before the fix
    expect(after.collectedFormer).toBe(110);
  });

  it('removes the vacated tenant from occupancy, expected rent and the room', () => {
    const after = buildProps(portfolio('VACATED'))[0];

    expect(after.students).toBe(1);
    expect(after.expected).toBe(110);
    expect(after.vacantBeds).toBe(1);
    expect(after.rooms[0].students.map((s) => s.id)).toEqual(['a', 'vacant-r1-0']);
    expect(after.overdue).toHaveLength(0);
  });

  it('measures the collection rate against current tenants only, so it cannot pass 100% on a former tenant\'s money', () => {
    const after = buildProps(portfolio('VACATED'))[0];
    expect(after.collectionRate).toBe(100); // 110 of 110, not 220 of 110
  });

  it('keeps the vacated tenant and their full payment history as a former tenant of the property', () => {
    const after = buildProps(portfolio('VACATED'))[0];

    expect(after.formerTenants).toHaveLength(1);
    expect(after.formerTenants[0]).toMatchObject({ id: 'b', name: 'Tenant b', room: 'Room 1', dbStatus: 'VACATED', checkOut: '2026-12-03' });
    expect(after.formerTenants[0].payHistory.map((p) => p.id)).toEqual(['b-nov', 'b-dec']);
  });

  it('keeps payments from tenants of a removed (inactive) room under the same property', () => {
    const raw = portfolio('ACTIVE');
    raw[0].inactive_rooms = [{
      id: 'r9', room_number: 'Room 9', bed_capacity: 1, rent_per_bed: 130, is_active: false,
      students: [student('z', 'VACATED', [pay('z-dec', 130, '2026-12-04'), pay('z-oct', 130, '2026-10-04')])],
    }];
    const built = buildProps(raw)[0];

    expect(built.rooms).toHaveLength(1);          // the removed room is not shown
    expect(built.totalBeds).toBe(2);              // nor counted as capacity
    expect(built.collected).toBe(350);            // 220 + this month's 130
    expect(built.formerTenants.map((t) => t.id)).toEqual(['z']);
  });
});

describe('income ledger — monthly received is unchanged by removing people or rooms', () => {
  const totalsFor = (raw, unallocated = []) =>
    monthlyTotals(collectLedger(buildProps(raw), unallocated), NOW).filter((m) => m.collected > 0);

  it('reports the same monthly received before and after a tenant is vacated', () => {
    const before = totalsFor(portfolio('ACTIVE'));
    const after = totalsFor(portfolio('VACATED'));

    expect(before).toEqual([
      { key: '2026-11', label: 'Nov', collected: 220 },
      { key: '2026-12', label: 'Dec', collected: 220 },
    ]);
    expect(after).toEqual(before);
  });

  it('still reports the money when the tenant\'s room was deleted and they have no room at all', () => {
    const raw = portfolio('ACTIVE');
    const [b] = raw[0].rooms[0].students.splice(1, 1); // tenant b's room is gone
    const unallocated = [{ ...b, status: 'VACATED' }];

    expect(totalsFor(raw, unallocated)).toEqual(totalsFor(portfolio('ACTIVE')));
  });

  it('labels each ledger entry with who paid, where, and whether they have since left', () => {
    const raw = portfolio('VACATED');
    const orphan = student('o', 'VACATED', [pay('o-may', 130, '2026-05-10')]);
    const ledger = collectLedger(buildProps(raw), [orphan]);

    expect(ledger).toHaveLength(5);
    expect(ledger.find((e) => e.id === 'a-dec')).toMatchObject({ studentId: 'a', studentName: 'Tenant a', property: 'King Fisher', room: 'Room 1', amount: 110, date: '2026-12-01', former: false });
    expect(ledger.find((e) => e.id === 'b-dec')).toMatchObject({ property: 'King Fisher', room: 'Room 1', former: true });
    expect(ledger.find((e) => e.id === 'o-may')).toMatchObject({ studentName: 'Tenant o', propertyId: null, former: true });
  });

  it('never counts a payment twice', () => {
    const ledger = collectLedger(buildProps(portfolio('VACATED')), []);
    expect(new Set(ledger.map((e) => e.id)).size).toBe(ledger.length);
  });

  it('sums one month on request', () => {
    const ledger = collectLedger(buildProps(portfolio('VACATED')), []);
    expect(receivedInMonth(ledger, '2026-12')).toBe(220);
    expect(receivedInMonth(ledger, '2026-11')).toBe(220);
    expect(receivedInMonth(ledger, '2026-10')).toBe(0);
  });

  it('always returns twelve months ending with the current one', () => {
    const months = monthlyTotals([], NOW);
    expect(months).toHaveLength(12);
    expect(months[0].key).toBe('2026-01');
    expect(months[11].key).toBe('2026-12');
  });
});
