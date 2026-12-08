import { describe, it, expect } from 'vitest';
import { buildResidenceTimeline, buildTenantRecord } from './tenantRecord.js';

const T = (date, from, to, extra = {}) => ({
  transferDate: date,
  fromPropertyName: from[0], fromRoomNumber: from[1],
  toPropertyName: to[0], toRoomNumber: to[1],
  ...extra,
});

describe('buildResidenceTimeline — proof of where the tenant has stayed', () => {
  it('no transfers → one stay in the current room, open-ended while active', () => {
    const stays = buildResidenceTimeline({
      checkIn: '2026-01-05', checkOut: null, status: 'ACTIVE',
      current: { property: 'King Fisher', room: '5', rent: 150 }, transfers: [],
    });
    expect(stays).toEqual([{
      from: '2026-01-05', to: null, property: 'King Fisher', room: '5', rent: 150,
      isCurrent: true, viaTransfer: false, reason: null, performedBy: null,
    }]);
  });

  it('vacated with no transfers → the single stay closes on check-out', () => {
    const [stay] = buildResidenceTimeline({
      checkIn: '2026-01-05', checkOut: '2026-06-30', status: 'VACATED',
      current: { property: 'King Fisher', room: '5', rent: 150 }, transfers: [],
    });
    expect(stay.to).toBe('2026-06-30');
    expect(stay.isCurrent).toBe(false);
  });

  it('two transfers → three stays chained by transfer dates, last one current', () => {
    const stays = buildResidenceTimeline({
      checkIn: '2026-01-05', checkOut: null, status: 'ACTIVE',
      current: { property: 'The Chase', room: '12', rent: 180 },
      transfers: [
        // Deliberately out of order — the timeline must sort.
        T('2026-05-01', ['King Fisher', '7'], ['The Chase', '12'], { reason: 'Closer to campus', performedByName: 'Trevis' }),
        T('2026-03-01', ['King Fisher', '5'], ['King Fisher', '7']),
      ],
    });
    expect(stays.map((s) => [s.from, s.to, s.property, s.room])).toEqual([
      ['2026-01-05', '2026-03-01', 'King Fisher', '5'],
      ['2026-03-01', '2026-05-01', 'King Fisher', '7'],
      ['2026-05-01', null, 'The Chase', '12'],
    ]);
    expect(stays[2].isCurrent).toBe(true);
    expect(stays[2].rent).toBe(180);
    expect(stays[2].reason).toBe('Closer to campus');
    expect(stays[2].performedBy).toBe('Trevis');
    // Historical rooms carry no rent — it is not stored on the transfer row.
    expect(stays[0].rent).toBeNull();
    expect(stays[1].rent).toBeNull();
  });

  it('vacated after a transfer → the last stay closes on check-out and is not current', () => {
    const stays = buildResidenceTimeline({
      checkIn: '2026-01-05', checkOut: '2026-08-15', status: 'VACATED',
      current: { property: 'The Chase', room: '12', rent: 180 },
      transfers: [T('2026-03-01', ['King Fisher', '5'], ['The Chase', '12'])],
    });
    expect(stays[1]).toMatchObject({ from: '2026-03-01', to: '2026-08-15', isCurrent: false, rent: null });
  });

  it('missing check-in is preserved as null rather than invented', () => {
    const [stay] = buildResidenceTimeline({
      checkIn: null, checkOut: null, status: 'ACTIVE',
      current: { property: 'P', room: '1', rent: 100 }, transfers: [],
    });
    expect(stay.from).toBeNull();
  });
});

describe('buildTenantRecord — assembles the ledger without re-deriving engine numbers', () => {
  const student = {
    id: 'a1b2c3d4-0000-0000-0000-000000000000',
    full_name: 'Sasha Sirika', phone: '+263 77 000 0000', national_id: '63-123456A63',
    status: 'ACTIVE', check_in_date: '2026-06-01', check_out_date: null,
    emergency_contact_name: 'R. Sirika', emergency_contact_phone: '+263 71 000 0000',
    notes: 'Prefers EcoCash', created_at: '2026-06-01T08:00:00Z',
  };
  const payHistory = [
    { id: 'p3', date: '2026-07-01', amount: 150, method: 'Cash', coverStart: '2026-07-21', coverEnd: '2026-08-19', coverDays: 30 },
    { id: 'p1', date: '2026-06-01', amount: '150', method: 'EcoCash', receipt: 'R-1', coverStart: '2026-06-01', coverEnd: '2026-06-30', coverDays: 30 },
    { id: 'p2', date: '2026-07-01', amount: 100, method: 'Cash', coverStart: '2026-07-01', coverEnd: '2026-07-20', coverDays: 20 },
    { id: 'bad', date: null, amount: 999 }, // undated rows never reach the statement
  ];
  const coverageRow = {
    displayStatus: 'Partial', paidUntil: '2026-08-19', daysRemaining: 25, daysOverdue: 0,
    balanceDue: 50, noCoverage: false,
    cycles: [
      { rangeLabel: '01 Jul → 20 Jul 2026', rent: 150, applied: 100, shortfall: 50 },
      { rangeLabel: '21 Jul → 19 Aug 2026', rent: 150, applied: 150, shortfall: 0 },
    ],
  };
  const breakdown = { totalDays: 80, coverageEnd: '2026-08-19', chains: [{ isCurrent: true, steps: [] }] };

  const rec = buildTenantRecord({
    student, property: { name: 'King Fisher' }, room: { no: '5', rent: 150 },
    payHistory, transfers: [], coverageRow, breakdown,
    generatedBy: 'trevis@example.com', now: new Date('2026-11-07T10:00:00Z'),
  });

  it('sorts payments ascending, coerces amounts, drops undated rows, totals exactly', () => {
    expect(rec.payments.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(rec.payments[0].amount).toBe(150);
    expect(rec.totals).toEqual({ count: 3, amount: 400, firstPayment: '2026-06-01', lastPayment: '2026-07-01' });
  });

  it('passes engine coverage through untouched and keeps only open partial lines', () => {
    expect(rec.coverage.balanceDue).toBe(50);
    expect(rec.coverage.paidUntil).toBe('2026-08-19');
    expect(rec.coverage.totalDaysBought).toBe(80);
    expect(rec.coverage.partials).toEqual([{ rangeLabel: '01 Jul → 20 Jul 2026', rent: 150, applied: 100, shortfall: 50 }]);
    expect(rec.chains).toBe(breakdown.chains);
  });

  it('carries identity, contacts and a stable reference', () => {
    expect(rec.tenant).toMatchObject({
      name: 'Sasha Sirika', nationalId: '63-123456A63', status: 'ACTIVE',
      checkIn: '2026-06-01', checkOut: null, emergencyName: 'R. Sirika',
    });
    expect(rec.reference).toBe('PN-A1B2C3D4-20261107');
    expect(rec.generatedBy).toBe('trevis@example.com');
    expect(rec.residence.stays).toHaveLength(1);
    expect(rec.residence.stays[0]).toMatchObject({ property: 'King Fisher', room: '5', from: '2026-06-01', to: null });
  });

  it('tolerates a null coverage row and breakdown (vacated / never paid)', () => {
    const empty = buildTenantRecord({
      student: { ...student, status: 'VACATED', check_out_date: '2026-09-01' },
      property: { name: 'King Fisher' }, room: { no: '5', rent: 150 },
      payHistory: [], transfers: [], coverageRow: null, breakdown: null,
    });
    expect(empty.coverage.balanceDue).toBe(0);
    expect(empty.coverage.partials).toEqual([]);
    expect(empty.chains).toEqual([]);
    expect(empty.totals.amount).toBe(0);
    expect(empty.residence.stays[0].to).toBe('2026-09-01');
  });
});
