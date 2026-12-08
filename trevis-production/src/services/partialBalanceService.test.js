/**
 * Partial Balance Ledger — engine-derived. Pins the pure transforms that turn
 * coverage rows (with per-cycle shortfalls) into the Finance "Partial balances"
 * panel lines. No DB, no month_year — the phantom-May bug cannot recur.
 */

import { describe, it, expect } from 'vitest';
import { buildPartialLedger, studentPartialCycles, summarizePartials } from './partialBalanceService.js';

const cycle = (over) => ({
  cycleStart: '2026-07-31', cycleEnd: '2026-08-29',
  rangeLabel: '31 Jul → 29 Aug 2026', monthLabel: 'Jul 2026',
  rent: 150, applied: 100, shortfall: 50, ...over,
});
const row = (over) => ({
  id: 's1', name: 'Sasha', room: 'R1', property: 'King Fisher', propertyColor: '#123',
  displayStatus: 'PARTIAL', cycles: [cycle()], ...over,
});

describe('buildPartialLedger', () => {
  it('emits one line per open shortfall cycle for covered partial payers', () => {
    const lines = buildPartialLedger([row()]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      studentId: 's1', name: 'Sasha', rangeLabel: '31 Jul → 29 Aug 2026',
      rent: 150, applied: 100, shortfall: 50,
    });
  });

  it('INCLUDES overdue tenants who owe a partial, flagged isOverdue (track every partial)', () => {
    const lines = buildPartialLedger([row({ id: 'o', displayStatus: 'OVERDUE', overdueAmount: 48 })]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ studentId: 'o', shortfall: 50, isOverdue: true });
  });

  it('flags a covered partial payer as NOT overdue', () => {
    const lines = buildPartialLedger([row()]);
    expect(lines[0].isOverdue).toBe(false);
  });

  it('EXCLUDES cycles with no shortfall', () => {
    const lines = buildPartialLedger([row({ cycles: [cycle({ shortfall: 0, applied: 150 })] })]);
    expect(lines).toEqual([]);
  });

  it('sorts biggest shortfall first', () => {
    const lines = buildPartialLedger([
      row({ id: 'a', cycles: [cycle({ shortfall: 20 })] }),
      row({ id: 'b', cycles: [cycle({ shortfall: 80 })] }),
      row({ id: 'c', cycles: [cycle({ shortfall: 50 })] }),
    ]);
    expect(lines.map((l) => l.studentId)).toEqual(['b', 'c', 'a']);
  });

  it('is tolerant of missing / non-array input', () => {
    expect(buildPartialLedger(null)).toEqual([]);
    expect(buildPartialLedger([{ id: 'x', displayStatus: 'PARTIAL' }])).toEqual([]);
  });
});

describe('studentPartialCycles', () => {
  it('returns a tenant’s open shortfall cycles', () => {
    expect(studentPartialCycles(row())).toHaveLength(1);
    expect(studentPartialCycles(row({ cycles: [cycle({ shortfall: 0 })] }))).toEqual([]);
    expect(studentPartialCycles(null)).toEqual([]);
  });
});

describe('summarizePartials', () => {
  it('totals the shortfall and counts distinct tenants', () => {
    const lines = buildPartialLedger([
      row({ id: 's1', cycles: [cycle({ shortfall: 50 })] }),
      row({ id: 's2', cycles: [cycle({ shortfall: 30 })] }),
    ]);
    const s = summarizePartials(lines);
    expect(s).toMatchObject({ totalOwed: 80, linesCount: 2, tenantsOwing: 2 });
  });

  it('empty ledger → zeros; tolerant of non-array', () => {
    expect(summarizePartials([])).toMatchObject({ totalOwed: 0, linesCount: 0, tenantsOwing: 0 });
    expect(summarizePartials(null).totalOwed).toBe(0);
  });
});
