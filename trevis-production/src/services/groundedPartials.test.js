import { describe, it, expect } from 'vitest';
import { computeGroundedPartials } from './groundedPartials.js';

// Helper: a payment with a coverage window (the sacred engine stamps these).
function pay(id, amount, start, end, extra = {}) {
  return { id, amount, payment_date: start, coverage_start_date: start, coverage_end_date: end, ...extra };
}

describe('computeGroundedPartials — the money truth, traceable to real payments', () => {
  it('Sasha: only the real $100 short payment counts → $50 on that month', () => {
    // rent $150; three payments, chain 1 Jun → 19 Aug (contiguous).
    const payments = [
      pay('a', 150, '2026-06-01', '2026-06-30'),
      pay('b', 100, '2026-07-01', '2026-07-20'), // SHORT: $100 of $150
      pay('c', 150, '2026-07-21', '2026-08-19'),
    ];
    const { cycles, partialShortAmount } = computeGroundedPartials(payments, 150);
    expect(partialShortAmount).toBe(50);
    expect(cycles).toHaveLength(1);
    expect(cycles[0].paymentId).toBe('b');
    expect(cycles[0].applied).toBe(100);
    expect(cycles[0].shortfall).toBe(50);
  });

  it('Taedza: every payment >= rent (incl. old higher-rent ones) → $0, no fiction', () => {
    // rent now $110; payments $130,$130,$110,$110. Old $130s were the old rent.
    // The rolling model invented $70 here; grounded correctly shows nothing.
    const payments = [
      pay('a', 130, '2026-01-07', '2026-03-07'), // old chain (gap after)
      pay('b', 130, '2026-05-06', '2026-06-04'),
      pay('c', 110, '2026-06-06', '2026-07-05'),
      pay('d', 110, '2026-07-06', '2026-08-04'),
    ];
    const { cycles, partialShortAmount } = computeGroundedPartials(payments, 110);
    expect(partialShortAmount).toBe(0);
    expect(cycles).toHaveLength(0);
  });

  it('Polite: his $46 is his FIRST (move-in) payment, then full → $0 (opening-month rule)', () => {
    // Real data: $46 (17 Jun, first) then $100 full. Same class as Dennise — the
    // short opening payment is the tenancy start, superseded by the full month.
    const payments = [
      pay('a', 46, '2026-06-17', '2026-07-16'), // short FIRST payment (move-in)
      pay('b', 100, '2026-07-17', '2026-08-15'), // full → supersedes it
    ];
    const { cycles, partialShortAmount } = computeGroundedPartials(payments, 100);
    expect(partialShortAmount).toBe(0);
    expect(cycles).toHaveLength(0);
  });

  it('a LATER short payment is tracked and labelled its own month', () => {
    const payments = [
      pay('full', 100, '2026-05-17', '2026-06-15'), // full first month (sets tenancy)
      pay('short', 46, '2026-06-16', '2026-06-29'), // later short → tracked $54
    ];
    const { cycles, partialShortAmount } = computeGroundedPartials(payments, 100);
    expect(partialShortAmount).toBe(54);
    expect(cycles[0].paymentId).toBe('short');
    expect(cycles[0].start).toBe('2026-06-16');
    expect(cycles[0].shortfall).toBe(54);
  });

  it('a payment exactly equal to rent is a full month (no partial)', () => {
    const { partialShortAmount } = computeGroundedPartials(
      [pay('a', 100, '2026-07-01', '2026-07-30')], 100,
    );
    expect(partialShortAmount).toBe(0);
  });

  it('overflow above rent is prepayment, never a synthetic shortfall', () => {
    // $300 on a $150 room = 2 months prepaid; not short.
    const { partialShortAmount, cycles } = computeGroundedPartials(
      [pay('a', 300, '2026-07-01', '2026-08-29')], 150,
    );
    expect(partialShortAmount).toBe(0);
    expect(cycles).toHaveLength(0);
  });

  it('current-tenancy scope: a short payment in an EXPIRED chain is excluded', () => {
    // Old short payment (Jan) then a coverage gap, then a fresh full-paid chain.
    const payments = [
      pay('old', 40, '2026-01-01', '2026-01-08'), // short, but old chain
      pay('new', 150, '2026-06-01', '2026-06-30'), // gap before this → new chain, full
    ];
    const { partialShortAmount } = computeGroundedPartials(payments, 150);
    expect(partialShortAmount).toBe(0); // the Jan short is not the current tenancy
  });

  it('explicit remainder (settles_payment_id) clears the target and is not its own line', () => {
    const payments = [
      pay('a', 100, '2026-07-01', '2026-07-20'), // short $50
      // remainder recorded against payment "a": tops it up to $150
      { id: 'b', amount: 50, payment_date: '2026-07-25', settles_payment_id: 'a' },
    ];
    const { partialShortAmount, cycles } = computeGroundedPartials(payments, 150);
    expect(partialShortAmount).toBe(0);
    expect(cycles).toHaveLength(0);
  });

  it('a partially-applied remainder reduces (but does not clear) the balance', () => {
    const payments = [
      pay('a', 100, '2026-07-01', '2026-07-20'), // short $50
      { id: 'b', amount: 30, payment_date: '2026-07-25', settles_payment_id: 'a' }, // $30 toward it
    ];
    const { partialShortAmount, cycles } = computeGroundedPartials(payments, 150);
    expect(partialShortAmount).toBe(20); // 150 - (100 + 30)
    expect(cycles).toHaveLength(1);
    expect(cycles[0].applied).toBe(130);
  });

  it('Makanaka: $150 full, then $100 + $50 are ONE month’s installments → $0 (BUG A)', () => {
    // rent $150. Current chain: a full month (25 May), then two installments that
    // TOGETHER complete the next month ($100 + $50 = $150). The old per-payment rule
    // wrongly emitted two short lines ($50 + $100 = $150). Installment-aware = $0.
    const payments = [
      pay('jan', 150, '2026-01-01', '2026-01-30'),  // expired chain (gap after)
      pay('may', 150, '2026-05-25', '2026-06-23'),  // current chain: full month
      pay('p100', 100, '2026-06-24', '2026-07-13'), // installment 1 of next month
      pay('p50', 50, '2026-07-14', '2026-07-23'),   // installment 2 → completes it
    ];
    const { partialShortAmount, cycles } = computeGroundedPartials(payments, 150);
    expect(partialShortAmount).toBe(0);
    expect(cycles).toHaveLength(0);
  });

  it('Tinashe: full month then a lone $40 installment → $60, one line', () => {
    const payments = [
      pay('a', 100, '2026-07-01', '2026-07-30'),
      pay('b', 40, '2026-07-31', '2026-08-11'),
    ];
    const { partialShortAmount, cycles } = computeGroundedPartials(payments, 100);
    expect(partialShortAmount).toBe(60);
    expect(cycles).toHaveLength(1);
    expect(cycles[0].paymentId).toBe('b');
  });

  it('Alfred: two full months then a lone $70 installment → $60, one line', () => {
    const payments = [
      pay('a', 130, '2026-05-01', '2026-05-30'),
      pay('b', 130, '2026-05-31', '2026-06-29'),
      pay('c', 70, '2026-06-30', '2026-07-13'),
    ];
    const { partialShortAmount, cycles } = computeGroundedPartials(payments, 130);
    expect(partialShortAmount).toBe(60);
    expect(cycles).toHaveLength(1);
    expect(cycles[0].paymentId).toBe('c');
  });

  it('Sasha with NO coverage_end_date (derives end from days_covered) → still $50', () => {
    // Regression: the coverage query omitted coverage_end_date; without a fallback
    // every payment collapsed to a zero-width point, the chain split per-payment,
    // and a middle short (Sasha's $100, with a full $150 after) was dropped → $0.
    const payments = [
      { id: 'p1', amount: 150, payment_date: '2026-06-01', coverage_start_date: '2026-06-01', days_covered: 30 },
      { id: 'p2', amount: 100, payment_date: '2026-07-01', coverage_start_date: '2026-07-01', days_covered: 20 },
      { id: 'p3', amount: 150, payment_date: '2026-07-01', coverage_start_date: '2026-07-21', days_covered: 30 },
    ];
    const { partialShortAmount, cycles } = computeGroundedPartials(payments, 150);
    expect(partialShortAmount).toBe(50);
    expect(cycles).toHaveLength(1);
    expect(cycles[0].paymentId).toBe('p2');
  });

  it('opening-month rule (Dennise): short FIRST payment, then full months → $0', () => {
    // $110 (move-in, short of $150) then two full months, covered ahead. The
    // opening short is the tenancy start, not a debt → $0 (owner-locked).
    const payments = [
      pay('d1', 110, '2026-05-21', '2026-06-11'), // short first payment (move-in)
      pay('d2', 150, '2026-06-12', '2026-07-11'), // full → supersedes the opening
      pay('d3', 150, '2026-07-06', '2026-08-10'), // full
    ];
    const { partialShortAmount, cycles } = computeGroundedPartials(payments, 150);
    expect(partialShortAmount).toBe(0);
    expect(cycles).toHaveLength(0);
  });

  it('a still-current short FIRST payment IS tracked (not yet superseded)', () => {
    // Only payment is short → it is their current standing, so it counts. (The
    // exemption applies only once a LATER month supersedes the opening one.)
    const { partialShortAmount } = computeGroundedPartials(
      [pay('only', 100, '2026-07-01', '2026-07-20')], 150,
    );
    expect(partialShortAmount).toBe(50);
  });

  it('short → full → short: opening short is move-in (exempt); the LATER short is tracked', () => {
    const payments = [
      pay('m1', 100, '2026-05-01', '2026-05-20'), // short FIRST → move-in, exempt
      pay('m2', 150, '2026-05-21', '2026-06-19'), // full — supersedes m1
      pay('m3', 100, '2026-06-20', '2026-07-09'), // later short → tracked $50
    ];
    const { partialShortAmount, cycles } = computeGroundedPartials(payments, 150);
    expect(partialShortAmount).toBe(50);
    expect(cycles).toHaveLength(1);
    expect(cycles[0].paymentId).toBe('m3');
  });

  it('at most ONE partial line per student (installments never double-count)', () => {
    // $120 + $100 = $220 across a $150 month = one full month + overflow → $0.
    const payments = [
      pay('a', 120, '2026-06-01', '2026-06-24'),
      pay('b', 100, '2026-06-25', '2026-07-14'),
    ];
    const { partialShortAmount, cycles } = computeGroundedPartials(payments, 150);
    expect(partialShortAmount).toBe(0);
    expect(cycles.length).toBeLessThanOrEqual(1);
  });
});
