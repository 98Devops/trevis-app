import { describe, it, expect } from 'vitest';
import {
  monthlyMoney, costInMonth, costsInMonth, refundsInMonth, refundedTo, isRunning, COST_CATEGORIES,
} from './moneyLedger.js';
import { monthlyTotals } from './incomeLedger.js';

const NOW = new Date(2026, 11, 8); // 8 December 2026
const CUR = '2026-12';

const ledger = [
  { id: 'p1', amount: 100, date: '2026-12-01', propertyId: 'A' },
  { id: 'p2', amount: 150, date: '2026-12-05', propertyId: 'B' },
  { id: 'p3', amount: 120, date: '2026-11-20', propertyId: 'A' },
  { id: 'p4', amount: 80, date: '2026-11-02', propertyId: null }, // room since removed
  { id: 'p5', amount: 999, date: '2025-11-30', propertyId: 'A' }, // outside the 12 months
];

const refunds = [
  { id: 'r1', student_id: 's1', amount: 50, refund_date: '2026-12-08', property_id: 'A' },
  { id: 'r2', student_id: 's2', amount: 25.5, refund_date: '2026-11-15', property_id: 'B' },
  { id: 'r3', student_id: 's1', amount: 10, refund_date: '2026-11-30', property_id: 'A' },
];

const costs = [
  { id: 'c1', kind: 'fixed', amount: 600, cost_date: '2026-10-01', ends_on: null, property_id: null, category: 'Salaries and wages' },
  { id: 'c2', kind: 'fixed', amount: 200, cost_date: '2026-09-15', ends_on: '2026-11-03', property_id: 'A', category: 'Internet' },
  { id: 'c3', kind: 'variable', amount: 400, cost_date: '2026-12-05', property_id: 'A', category: 'Repairs and maintenance' },
  { id: 'c4', kind: 'variable', amount: 75, cost_date: '2026-11-11', property_id: null, category: 'Supplies' },
];

const row = (rows, key) => rows.find((r) => r.key === key);

describe('costInMonth', () => {
  it('a variable cost counts once, in its own month', () => {
    expect(costInMonth(costs[2], '2026-12', CUR)).toBe(400);
    expect(costInMonth(costs[2], '2026-11', CUR)).toBe(0);
  });

  it('a fixed cost with no end counts every month from its start to the current month', () => {
    expect(costInMonth(costs[0], '2026-09', CUR)).toBe(0);
    expect(costInMonth(costs[0], '2026-10', CUR)).toBe(600);
    expect(costInMonth(costs[0], '2026-11', CUR)).toBe(600);
    expect(costInMonth(costs[0], '2026-12', CUR)).toBe(600); // current month, in full
    expect(costInMonth(costs[0], '2027-01', CUR)).toBe(0);   // never a future month
  });

  it('a fixed cost with an end counts through the month it ends in, then stops', () => {
    expect(costInMonth(costs[1], '2026-08', CUR)).toBe(0);
    expect(costInMonth(costs[1], '2026-09', CUR)).toBe(200); // started mid-month: still the full month
    expect(costInMonth(costs[1], '2026-11', CUR)).toBe(200); // ended on the 3rd: still counts
    expect(costInMonth(costs[1], '2026-12', CUR)).toBe(0);
  });

  it('a fixed cost due to start next month counts nowhere yet', () => {
    const next = { kind: 'fixed', amount: 300, cost_date: '2027-01-01', ends_on: null };
    expect(costInMonth(next, '2026-12', CUR)).toBe(0);
    expect(costInMonth(next, '2027-01', CUR)).toBe(0);
  });

  it('a zero, negative or undated cost counts for nothing', () => {
    expect(costInMonth({ kind: 'variable', amount: 0, cost_date: '2026-12-01' }, '2026-12', CUR)).toBe(0);
    expect(costInMonth({ kind: 'variable', amount: -5, cost_date: '2026-12-01' }, '2026-12', CUR)).toBe(0);
    expect(costInMonth({ kind: 'variable', amount: 5, cost_date: null }, '2026-12', CUR)).toBe(0);
    expect(costInMonth(null, '2026-12', CUR)).toBe(0);
  });
});

describe('monthlyMoney — all houses', () => {
  const rows = monthlyMoney({ ledger, refunds, costs, now: NOW });

  it('covers twelve months, oldest first, ending with the current month', () => {
    expect(rows).toHaveLength(12);
    expect(rows[0].key).toBe('2026-01');
    expect(rows[11].key).toBe('2026-12');
    expect(rows[11].label).toBe('Dec 2026');
  });

  it('"received" is exactly the income ledger figure for every month', () => {
    const income = monthlyTotals(ledger, NOW, 12);
    expect(rows.map((r) => [r.key, r.received])).toEqual(income.map((m) => [m.key, m.collected]));
  });

  it('December: received, refunds, net rent, costs and what is left', () => {
    expect(row(rows, '2026-12')).toMatchObject({
      received: 250, refunds: 50, netRent: 200, fixed: 600, variable: 400, costs: 1000, left: -800, shared: 0,
    });
  });

  it('November: two refunds, an ended fixed cost in its last month, a shared variable cost', () => {
    expect(row(rows, '2026-11')).toMatchObject({
      received: 200, refunds: 35.5, netRent: 164.5, fixed: 800, variable: 75, costs: 875, left: -710.5,
    });
  });

  it('a month before any cost started has no costs', () => {
    expect(row(rows, '2026-08')).toMatchObject({ received: 0, refunds: 0, netRent: 0, costs: 0, left: 0 });
  });

  it('recording a refund never changes a month\'s received figure', () => {
    const without = monthlyMoney({ ledger, refunds: [], costs, now: NOW });
    expect(rows.map((r) => r.received)).toEqual(without.map((r) => r.received));
  });

  it('works with no refunds and no costs at all', () => {
    const bare = monthlyMoney({ ledger, now: NOW });
    expect(row(bare, '2026-12')).toMatchObject({ received: 250, refunds: 0, netRent: 250, costs: 0, left: 250 });
  });
});

describe('monthlyMoney — one house', () => {
  const rows = monthlyMoney({ ledger, refunds, costs, now: NOW, propertyId: 'A' });

  it('shows only that house\'s payments, refunds and its own costs', () => {
    expect(row(rows, '2026-12')).toMatchObject({
      received: 100, refunds: 50, netRent: 50, fixed: 0, variable: 400, costs: 400, left: -350,
    });
    expect(row(rows, '2026-11')).toMatchObject({
      received: 120, refunds: 10, netRent: 110, fixed: 200, variable: 0, costs: 200, left: -90,
    });
  });

  it('leaves whole-business costs out and reports their total separately', () => {
    expect(row(rows, '2026-12').shared).toBe(600);
    expect(row(rows, '2026-11').shared).toBe(675);
  });

  it('a house with nothing recorded is all zeros', () => {
    const empty = monthlyMoney({ ledger, refunds, costs, now: NOW, propertyId: 'Z' });
    expect(row(empty, '2026-12')).toMatchObject({ received: 0, refunds: 0, costs: 0, left: 0, shared: 600 });
  });
});

describe('lists under the table', () => {
  it('costsInMonth lists what counts in the month, fixed first', () => {
    expect(costsInMonth(costs, '2026-12', CUR).map((c) => [c.id, c.counted])).toEqual([['c1', 600], ['c3', 400]]);
    expect(costsInMonth(costs, '2026-11', CUR).map((c) => c.id)).toEqual(['c1', 'c2', 'c4']);
    expect(costsInMonth(costs, '2026-11', CUR, 'A').map((c) => c.id)).toEqual(['c2']);
  });

  it('refundsInMonth lists the month\'s refunds, newest first', () => {
    expect(refundsInMonth(refunds, '2026-11').map((r) => r.id)).toEqual(['r3', 'r2']);
    expect(refundsInMonth(refunds, '2026-11', 'B').map((r) => r.id)).toEqual(['r2']);
    expect(refundsInMonth(refunds, '2026-10')).toEqual([]);
  });

  it('refundedTo totals one tenant\'s refunds', () => {
    expect(refundedTo(refunds, 's1')).toBe(60);
    expect(refundedTo(refunds, 'nobody')).toBe(0);
  });

  it('isRunning is true only for a fixed cost still counting this month', () => {
    expect(isRunning(costs[0], CUR)).toBe(true);
    expect(isRunning(costs[1], CUR)).toBe(false);
    expect(isRunning(costs[2], CUR)).toBe(false);
  });
});

describe('categories', () => {
  it('has the eleven categories the database accepts, ending with Other', () => {
    expect(COST_CATEGORIES).toHaveLength(11);
    expect(COST_CATEGORIES[COST_CATEGORIES.length - 1]).toBe('Other');
  });
});
