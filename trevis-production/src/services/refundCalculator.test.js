import { describe, it, expect } from 'vitest';
import {
  suggestRefund, unusedDaysBetween, latestPaidUntil, refundLimit, leavingDateError, refundFacts,
} from './refundCalculator.js';
import { computeFullMonthCoverage } from './fullMonthCoverage.js';
import { processPayment } from './paymentProcessor.js';
import { toLocalISO } from './dateUtil.js';

/** Replay payments the way rebuildStudentCoverage does (original model); returns the final paid-until date. */
function paidUntilAfter(payments, monthlyRent) {
  let end = null;
  for (const p of payments) {
    const r = processPayment(p, { coverage_end: end, monthly_rent: monthlyRent, status: 'ACTIVE' });
    end = toLocalISO(r.coverageEnd);
  }
  return end;
}

describe('suggestRefund — the worked cases in the design', () => {
  it('$100 rent, paid $100 on 1 June, leaves 15 June → $50.00', () => {
    const paidUntil = paidUntilAfter([{ amount: 100, payment_date: '2026-06-01' }], 100);
    expect(paidUntil).toBe('2026-06-30');
    expect(suggestRefund({ paidUntil, leftOn: '2026-06-15', monthlyRent: 100 }))
      .toEqual({ suggested: 50, unusedDays: 15, unusedValue: 50 });
  });

  it('$150 rent, paid $100 on 1 July, leaves 15 July → $25.00', () => {
    const paidUntil = paidUntilAfter([{ amount: 100, payment_date: '2026-07-01' }], 150);
    expect(paidUntil).toBe('2026-07-20');
    expect(suggestRefund({ paidUntil, leftOn: '2026-07-15', monthlyRent: 150 }))
      .toEqual({ suggested: 25, unusedDays: 5, unusedValue: 25 });
  });

  it('$100 rent, three months from 1 June, leaves 15 August → $46.67', () => {
    const paidUntil = paidUntilAfter([
      { amount: 100, payment_date: '2026-06-01' },
      { amount: 100, payment_date: '2026-06-20' },
      { amount: 100, payment_date: '2026-07-25' },
    ], 100);
    expect(paidUntil).toBe('2026-08-29');
    expect(suggestRefund({ paidUntil, leftOn: '2026-08-15', monthlyRent: 100 }))
      .toEqual({ suggested: 46.67, unusedDays: 14, unusedValue: 46.67 });
  });

  it('a late top-up after unpaid days follows the paid-until date → $13.33', () => {
    // $50 covers 1–15 June; unpaid 16–19; $50 on 20 June covers 20 June–4 July.
    const paidUntil = paidUntilAfter([
      { amount: 50, payment_date: '2026-06-01' },
      { amount: 50, payment_date: '2026-06-20' },
    ], 100);
    expect(paidUntil).toBe('2026-07-04');
    expect(suggestRefund({ paidUntil, leftOn: '2026-06-30', monthlyRent: 100 }))
      .toEqual({ suggested: 13.33, unusedDays: 4, unusedValue: 13.33 });
  });

  it('leaving on or after the paid-until date → $0', () => {
    expect(suggestRefund({ paidUntil: '2026-06-30', leftOn: '2026-06-30', monthlyRent: 100 }).suggested).toBe(0);
    expect(suggestRefund({ paidUntil: '2026-06-30', leftOn: '2026-07-09', monthlyRent: 100 }))
      .toEqual({ suggested: 0, unusedDays: 0, unusedValue: 0 });
  });

  it('never paid (no paid-until date) → $0', () => {
    expect(suggestRefund({ paidUntil: null, leftOn: '2026-06-15', monthlyRent: 100 }))
      .toEqual({ suggested: 0, unusedDays: 0, unusedValue: 0 });
  });

  it('full-month model: $150 rent, paid $100 ($50 carried), leaves 15 July → $25.00', () => {
    const cov = computeFullMonthCoverage([{ id: 'a', amount: 100, payment_date: '2026-07-01' }], 150);
    expect(cov.coverageEnd).toBe('2026-07-30');
    const carried = cov.cycles.reduce((sum, c) => sum + c.shortfall, 0);
    expect(carried).toBe(50);
    expect(suggestRefund({ paidUntil: cov.coverageEnd, leftOn: '2026-07-15', monthlyRent: 150, carriedShortfall: carried }))
      .toEqual({ suggested: 25, unusedDays: 15, unusedValue: 75 });
  });
});

describe('suggestRefund — edges', () => {
  it('takes off a refund already recorded since they left', () => {
    expect(suggestRefund({ paidUntil: '2026-06-30', leftOn: '2026-06-15', monthlyRent: 100, alreadyRefunded: 20 }).suggested).toBe(30);
    expect(suggestRefund({ paidUntil: '2026-06-30', leftOn: '2026-06-15', monthlyRent: 100, alreadyRefunded: 80 }).suggested).toBe(0);
  });

  it('ignores a carried shortfall unless one is supplied', () => {
    expect(suggestRefund({ paidUntil: '2026-07-30', leftOn: '2026-07-15', monthlyRent: 150 }).suggested).toBe(75);
  });

  it('a carried shortfall larger than the unused value gives $0, never a negative', () => {
    expect(suggestRefund({ paidUntil: '2026-07-30', leftOn: '2026-07-28', monthlyRent: 150, carriedShortfall: 50 }).suggested).toBe(0);
  });

  it('no rent, or nonsense input, suggests nothing', () => {
    expect(suggestRefund({ paidUntil: '2026-06-30', leftOn: '2026-06-15', monthlyRent: 0 }).suggested).toBe(0);
    expect(suggestRefund({ paidUntil: 'not a date', leftOn: '2026-06-15', monthlyRent: 100 }).suggested).toBe(0);
  });

  it('accepts Date objects and timestamps as well as day strings', () => {
    expect(unusedDaysBetween(new Date(2026, 5, 15, 23, 59), '2026-06-30T00:00:00')).toBe(15);
  });

  it('counts days across a month end and a year end', () => {
    expect(unusedDaysBetween('2026-12-20', '2027-01-04')).toBe(15);
    expect(unusedDaysBetween('2026-02-27', '2026-03-02')).toBe(3);
  });
});

describe('latestPaidUntil', () => {
  it('is the stamp on the latest payment, which is what the screens showed before they left', () => {
    const history = [
      { date: '2026-06-01', coverEnd: '2026-06-30' },
      { date: '2026-07-25', coverEnd: '2026-08-29' },
      { date: '2026-06-20', coverEnd: '2026-07-30' },
    ];
    expect(latestPaidUntil(history)).toBe('2026-08-29');
  });

  it('matches the replay: the last payment processed carries the final paid-until date', () => {
    const payments = [
      { amount: 50, payment_date: '2026-06-01' },
      { amount: 50, payment_date: '2026-06-20' },
    ];
    let end = null;
    const history = payments.map((p) => {
      const r = processPayment(p, { coverage_end: end, monthly_rent: 100, status: 'ACTIVE' });
      end = toLocalISO(r.coverageEnd);
      return { date: p.payment_date, coverEnd: end };
    });
    expect(latestPaidUntil(history)).toBe(end);
  });

  it('two payments on one day → the later stamp', () => {
    expect(latestPaidUntil([
      { date: '2026-06-01', coverEnd: '2026-06-30' },
      { date: '2026-06-01', coverEnd: '2026-07-30' },
    ])).toBe('2026-07-30');
  });

  it('no payments, or payments never stamped → null', () => {
    expect(latestPaidUntil([])).toBeNull();
    expect(latestPaidUntil(undefined)).toBeNull();
    expect(latestPaidUntil([{ date: '2026-06-01', coverEnd: null }])).toBeNull();
  });
});

describe('refundLimit', () => {
  it('is what they paid less what was already refunded, never below zero', () => {
    expect(refundLimit(300, 46.67)).toBe(253.33);
    expect(refundLimit(100, 100)).toBe(0);
    expect(refundLimit(50, 80)).toBe(0);
    expect(refundLimit(undefined, undefined)).toBe(0);
  });
});

describe('leavingDateError', () => {
  const today = new Date(2026, 11, 8);
  it('accepts today and a past day after check-in', () => {
    expect(leavingDateError('2026-12-08', { checkIn: '2026-08-23', today })).toBeNull();
    expect(leavingDateError('2026-12-01', { checkIn: '2026-08-23', today })).toBeNull();
    expect(leavingDateError('2026-08-23', { checkIn: '2026-08-23', today })).toBeNull();
  });
  it('refuses a future date', () => {
    expect(leavingDateError('2026-12-09', { today })).toMatch(/future/);
  });
  it('refuses a date before check-in', () => {
    expect(leavingDateError('2026-08-22', { checkIn: '2026-08-23', today })).toMatch(/before check-in/);
  });
  it('refuses an empty or broken date', () => {
    expect(leavingDateError('', { today })).toMatch(/Enter/);
  });
  it('a missing or placeholder check-in date does not block', () => {
    expect(leavingDateError('2026-12-01', { checkIn: null, today })).toBeNull();
    expect(leavingDateError('2026-12-01', { checkIn: '—', today })).toBeNull();
  });
});

describe('refundFacts — what the refund form shows', () => {
  const history = [
    { id: 'a', amount: 100, date: '2026-06-01', coverEnd: '2026-06-30' },
  ];

  it('a tenant who has left: paid-until comes from the latest payment stamp', () => {
    expect(refundFacts({ payHistory: history, monthlyRent: 100, leftOn: '2026-06-15', checkIn: '2026-06-01', fullMonth: false }))
      .toEqual({
        paidUntil: '2026-06-30', unusedDays: 15, unusedValue: 50, suggested: 50,
        totalPaid: 100, refunded: 0, limit: 100, daysHere: 15, carriedShortfall: 0,
      });
  });

  it('a tenant being vacated now: the paid-until date on screen is used as given', () => {
    const f = refundFacts({ payHistory: history, monthlyRent: 100, leftOn: '2026-06-20', paidUntil: '2026-06-25', fullMonth: false });
    expect(f.paidUntil).toBe('2026-06-25');
    expect(f.unusedDays).toBe(5);
    expect(f.suggested).toBe(16.67);
  });

  it('takes off what was already refunded, and lowers the limit by the same amount', () => {
    const f = refundFacts({ payHistory: history, monthlyRent: 100, leftOn: '2026-06-15', refunded: 20, fullMonth: false });
    expect(f.suggested).toBe(30);
    expect(f.limit).toBe(80);
  });

  it('never suggests more than the tenant has paid', () => {
    // A stale stamp far in the future must not suggest more than the $100 paid.
    const f = refundFacts({ payHistory: [{ id: 'a', amount: 100, date: '2026-06-01', coverEnd: '2026-12-30' }], monthlyRent: 100, leftOn: '2026-06-15', fullMonth: false });
    expect(f.unusedValue).toBeGreaterThan(100);
    expect(f.suggested).toBe(100);
  });

  it('never paid: nothing to suggest and nothing that could be refunded', () => {
    expect(refundFacts({ payHistory: [], monthlyRent: 100, leftOn: '2026-06-15', fullMonth: false }))
      .toMatchObject({ paidUntil: null, unusedDays: 0, suggested: 0, totalPaid: 0, limit: 0 });
  });

  it('days here counts both the check-in day and the leaving day; unknown check-in → null', () => {
    expect(refundFacts({ payHistory: history, monthlyRent: 100, leftOn: '2026-06-30', checkIn: '2026-06-01', fullMonth: false }).daysHere).toBe(30);
    expect(refundFacts({ payHistory: history, monthlyRent: 100, leftOn: '2026-06-30', checkIn: '—', fullMonth: false }).daysHere).toBeNull();
    expect(refundFacts({ payHistory: history, monthlyRent: 100, leftOn: '2026-05-30', checkIn: '2026-06-01', fullMonth: false }).daysHere).toBeNull();
  });

  it('full-month model: the carried shortfall comes off the suggestion', () => {
    const cov = computeFullMonthCoverage([{ id: 'a', amount: 100, payment_date: '2026-07-01' }], 150);
    const f = refundFacts({
      payHistory: [{ id: 'a', amount: 100, date: '2026-07-01', coverEnd: cov.coverageEnd }],
      monthlyRent: 150, leftOn: '2026-07-15', fullMonth: true,
    });
    expect(f).toMatchObject({ paidUntil: '2026-07-30', unusedDays: 15, unusedValue: 75, carriedShortfall: 50, suggested: 25 });
  });

  it('follows the live coverage model when not told which (the suite pins it OFF)', () => {
    const f = refundFacts({ payHistory: [{ id: 'a', amount: 100, date: '2026-07-01', coverEnd: '2026-07-20' }], monthlyRent: 150, leftOn: '2026-07-15' });
    expect(f.carriedShortfall).toBe(0);
    expect(f.suggested).toBe(25);
  });
});
