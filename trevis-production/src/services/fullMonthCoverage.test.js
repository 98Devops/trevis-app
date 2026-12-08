/**
 * Full-Month-Grant engine — the owner-locked model. Pins the exact Sasha Sirika
 * production case (§2 of the fix brief) plus fill-forward and over-payment.
 */

import { describe, it, expect } from 'vitest';
import { computeFullMonthCoverage, formatCycleRange, cycleMonthLabel } from './fullMonthCoverage.js';

// $150 room → $5/day.
const RENT = 150;

describe('computeFullMonthCoverage — Sasha Sirika (§2 worked example)', () => {
  // P1 $150 @1 Jun, P2 $100 @1 Jul, P3 $150 @1 Jul (coverage order).
  const payments = [
    { id: 'p1', amount: 150, payment_date: '2026-06-01' },
    { id: 'p2', amount: 100, payment_date: '2026-07-01' },
    { id: 'p3', amount: 150, payment_date: '2026-07-01' },
  ];

  it('grants three full months, coverage 1 Jun → 29 Aug (90 days)', () => {
    const r = computeFullMonthCoverage(payments, RENT);
    expect(r.coverageStart).toBe('2026-06-01');
    expect(r.coverageEnd).toBe('2026-08-29'); // NOT 19 Aug (80d) — full-month grants
    expect(r.dailyRate).toBe(5);
    expect(r.cycles).toHaveLength(3);
  });

  it('exactly one open cycle (Cycle C) with a $50 shortfall — the tracked balance', () => {
    const r = computeFullMonthCoverage(payments, RENT);
    const open = r.cycles.filter((c) => c.shortfall > 0);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ start: '2026-07-31', end: '2026-08-29', rent: 150, applied: 100, shortfall: 50 });
    // Total tracked balance across the ledger = $50.
    expect(r.cycles.reduce((a, c) => a + c.shortfall, 0)).toBe(50);
  });

  it('Cycle A full, Cycle B filled to full by P3 (no lingering May/June balance)', () => {
    const r = computeFullMonthCoverage(payments, RENT);
    expect(r.cycles[0]).toMatchObject({ start: '2026-06-01', end: '2026-06-30', applied: 150, shortfall: 0 });
    expect(r.cycles[1]).toMatchObject({ start: '2026-07-01', end: '2026-07-30', applied: 150, shortfall: 0 });
  });

  it('per-payment stamps: each opening payment stamps a 30-day window', () => {
    const r = computeFullMonthCoverage(payments, RENT);
    const byId = Object.fromEntries(r.stamps.map((s) => [s.id, s]));
    expect(byId.p1).toMatchObject({ coverage_start_date: '2026-06-01', coverage_end_date: '2026-06-30', days_covered: 30 });
    expect(byId.p2).toMatchObject({ coverage_start_date: '2026-07-01', coverage_end_date: '2026-07-30', days_covered: 30 });
    // P3 fills B's $50 then opens Cycle C — its coverage contribution is Cycle C.
    expect(byId.p3).toMatchObject({ coverage_start_date: '2026-07-31', coverage_end_date: '2026-08-29', days_covered: 30 });
  });

  it('phantom-month proof: month_year on a payment is IGNORED — no May balance', () => {
    // P2 carries the wrong free-text month_year (the DB trigger bug). The engine
    // never reads it; cycle labels come from coverage dates only.
    const withBadMonth = payments.map((p) => (p.id === 'p2' ? { ...p, month_year: '2026-05' } : p));
    const r = computeFullMonthCoverage(withBadMonth, RENT);
    // No cycle is anchored in May — labels derive from coverage dates, never month_year.
    const monthLabels = r.cycles.map((c) => cycleMonthLabel(c.start));
    expect(monthLabels).not.toContain('May 2026');
    // Cycle C spans 31 Jul → 29 Aug, so its calendar-MONTH label ("Jul") collides
    // with Cycle B — precisely why the panel's PRIMARY label is the date RANGE.
    const ranges = r.cycles.map((c) => formatCycleRange(c.start, c.end));
    expect(ranges).toEqual(['1 Jun → 30 Jun 2026', '1 Jul → 30 Jul 2026', '31 Jul → 29 Aug 2026']);
  });
});

describe('computeFullMonthCoverage — fill-forward & over-payment', () => {
  it('paying the $50 remainder clears the open cycle to $0', () => {
    const r = computeFullMonthCoverage([
      { id: 'p1', amount: 150, payment_date: '2026-06-01' },
      { id: 'p2', amount: 100, payment_date: '2026-07-01' },
      { id: 'p3', amount: 150, payment_date: '2026-07-01' },
      { id: 'p4', amount: 50, payment_date: '2026-08-05' }, // pays Cycle C's shortfall
    ], RENT);
    expect(r.cycles.reduce((a, c) => a + c.shortfall, 0)).toBe(0);
    expect(r.cycles.filter((c) => c.shortfall > 0)).toHaveLength(0);
    // No new cycle opened by a pure fill → coverage end unchanged.
    expect(r.coverageEnd).toBe('2026-08-29');
  });

  it('over-payment opens the next full month (and may track its own shortfall)', () => {
    // $200 on a $150 room: Cycle 1 full ($150), remainder $50 opens Cycle 2
    // (full 30-day grant, applied $50, shortfall $100).
    const r = computeFullMonthCoverage([{ id: 'p1', amount: 200, payment_date: '2026-06-01' }], RENT);
    expect(r.cycles).toHaveLength(2);
    expect(r.coverageEnd).toBe('2026-07-30'); // 60 days
    expect(r.cycles[0]).toMatchObject({ applied: 150, shortfall: 0 });
    expect(r.cycles[1]).toMatchObject({ applied: 50, shortfall: 100 });
  });

  it('two exact months → two full cycles, no shortfall', () => {
    const r = computeFullMonthCoverage([{ id: 'p1', amount: 300, payment_date: '2026-06-01' }], RENT);
    expect(r.cycles).toHaveLength(2);
    expect(r.cycles.reduce((a, c) => a + c.shortfall, 0)).toBe(0);
    expect(r.coverageEnd).toBe('2026-07-30');
  });

  it('a real gap starts a fresh chain at the payment date (no back-dating)', () => {
    const r = computeFullMonthCoverage([
      { id: 'p1', amount: 150, payment_date: '2026-06-01' }, // 1–30 Jun
      { id: 'p2', amount: 150, payment_date: '2026-09-01' }, // gap → fresh 1–30 Sep
    ], RENT);
    expect(r.coverageStart).toBe('2026-09-01');
    expect(r.coverageEnd).toBe('2026-09-30');
    expect(r.cycles.reduce((a, c) => a + c.shortfall, 0)).toBe(0);
  });

  it('empty / invalid ledgers return no coverage', () => {
    expect(computeFullMonthCoverage([], RENT).coverageEnd).toBeNull();
    expect(computeFullMonthCoverage([{ amount: 0, payment_date: '2026-06-01' }], RENT).cycles).toHaveLength(0);
    expect(computeFullMonthCoverage([{ amount: 150, payment_date: '2026-06-01' }], 0).coverageEnd).toBeNull();
  });
});

describe('label helpers', () => {
  it('formatCycleRange renders the date-range primary label', () => {
    expect(formatCycleRange('2026-07-31', '2026-08-29')).toBe('31 Jul → 29 Aug 2026');
  });
  it('cycleMonthLabel is derived from the cycle start date', () => {
    expect(cycleMonthLabel('2026-07-31')).toBe('Jul 2026');
    expect(cycleMonthLabel('2026-08-01')).toBe('Aug 2026');
  });
});
