/**
 * TD-2: Dashboard Unification — Attention list is coverage-derived
 *
 * BUSINESS RISK REMOVED:
 *   The Dashboard had TWO clocks. The KPI strip read the coverage engine
 *   (classifyPortfolio), but the "Attention Required" table, the per-row badges,
 *   and the per-property "Alerts" count read the LEGACY month-based status from
 *   buildProps (paid >= rent ? PAID : paid > 0 ? PARTIAL : OVERDUE). A student who
 *   prepaid 90 days but paid $0 THIS calendar month showed "Current" in the KPI
 *   strip yet appeared as OVERDUE in the Attention table with a full month's
 *   "balance" — two contradictory definitions of overdue on one screen.
 *
 *   buildAttentionList is the single, coverage-engine-driven source for that table.
 *   These tests pin the classification, exclusion, and outstanding-amount math so the
 *   Attention list can never silently diverge from the KPI strip again.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  buildAttentionList,
  countAttentionByProperty,
  ATTENTION_STATUSES,
  buildFinanceRecords,
  filterFinanceRecords,
  sortByCoverageEnd,
  coverageOutstanding,
  balanceOwed,
  buildCoverageRow,
  displayStatusFor,
  FINANCE_STATUS_FILTERS,
} from './dashboardAttention.js';
import { __setFullMonthGrant } from './coverageModel.js';
import { buildPartialLedger } from './partialBalanceService.js';

// classifyStudent compares coverage_end against "today", so we pin the clock.
const TODAY = new Date('2026-06-15T12:00:00Z');

function student(overrides) {
  return {
    id: 'stu',
    full_name: 'Test Student',
    status: 'ACTIVE',
    coverage_end: null,
    daily_rate: 5,
    rooms: { rent_per_bed: 150, room_number: 'Room 1', properties: { name: 'King Fisher' } },
    ...overrides,
  };
}

// coverage_end N days from today (negative = expired)
function endInDays(n) {
  const d = new Date(TODAY);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().split('T')[0];
}

describe('dashboardAttention.buildAttentionList', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(TODAY); });
  afterEach(() => { vi.useRealTimers(); });

  it('returns [] for non-array input (loading / fetch-failed)', () => {
    expect(buildAttentionList(null)).toEqual([]);
    expect(buildAttentionList(undefined)).toEqual([]);
  });

  it('INCLUDES overdue and due-today; EXCLUDES expiring-soon (still covered = treated like paid)', () => {
    const list = buildAttentionList([
      student({ id: 'overdue', coverage_end: endInDays(-3) }),
      student({ id: 'today', coverage_end: endInDays(0) }),
      student({ id: 'soon', coverage_end: endInDays(5) }),
    ]);
    // Owner rule: only expired/ends-today needs chasing; expiring-soon is still covered.
    expect(list.map(s => s.id).sort()).toEqual(['overdue', 'today']);
    const byId = Object.fromEntries(list.map(s => [s.id, s.coverageStatus]));
    expect(byId.overdue).toBe('OVERDUE');
    expect(byId.today).toBe('DUE_TODAY');
  });

  it('EXCLUDES CURRENT students with no balance (the prepaid case that caused the two-clocks bug)', () => {
    // Prepaid 90 days: classifier says CURRENT, so they must NOT be in Attention,
    // even though month-based buildProps would have flagged them OVERDUE for $0 this month.
    // (No coverage_start in this fixture → balanceOwed reports 0 — partial data
    // must never invent debt — so the balance path can't include them either.)
    const list = buildAttentionList([student({ id: 'prepaid', coverage_end: endInDays(85) })]);
    expect(list).toEqual([]);
  });

  it('EXCLUDES non-ACTIVE students (CHECKED_OUT / VACATED never need attention)', () => {
    const list = buildAttentionList([
      student({ id: 'checked-out', status: 'CHECKED_OUT', coverage_end: endInDays(-10) }),
    ]);
    expect(list).toEqual([]);
  });

  it('computes outstanding = daysOverdue × daily_rate (coverage, not month cash)', () => {
    const list = buildAttentionList([
      student({ id: 'o', coverage_end: endInDays(-4), daily_rate: 5 }),
    ]);
    expect(list[0].outstanding).toBe(20); // 4 days × $5
  });

  it('expiring-soon is NOT on the attention list (still covered)', () => {
    const list = buildAttentionList([student({ id: 's', coverage_end: endInDays(3) })]);
    expect(list).toEqual([]);
  });

  it('treats missing coverage_end on an ACTIVE student as OVERDUE with 0 outstanding', () => {
    const list = buildAttentionList([student({ id: 'new', coverage_end: null })]);
    expect(list).toHaveLength(1);
    expect(list[0].coverageStatus).toBe('OVERDUE');
    expect(list[0].outstanding).toBe(0); // no daysOverdue without a coverage_end
  });

  it('maps room / property / rent fields for display', () => {
    const list = buildAttentionList([student({ coverage_end: endInDays(-1) })]);
    expect(list[0]).toMatchObject({
      name: 'Test Student',
      property: 'King Fisher',
      room: 'Room 1',
      roomRent: 150,
      source: 'coverage',
    });
  });
});

describe('dashboardAttention.countAttentionByProperty', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(TODAY); });
  afterEach(() => { vi.useRealTimers(); });

  it('counts attention rows per property name', () => {
    const list = buildAttentionList([
      student({ id: 'a', coverage_end: endInDays(-1), rooms: { rent_per_bed: 150, room_number: 'R1', properties: { name: 'King Fisher' } } }),
      student({ id: 'b', coverage_end: endInDays(0),  rooms: { rent_per_bed: 150, room_number: 'R2', properties: { name: 'King Fisher' } } }), // DUE_TODAY
      student({ id: 'c', coverage_end: endInDays(-5), rooms: { rent_per_bed: 120, room_number: 'R3', properties: { name: 'The Chase' } } }),
      student({ id: 'd', coverage_end: endInDays(40), rooms: { rent_per_bed: 120, room_number: 'R4', properties: { name: 'The Chase' } } }), // CURRENT, excluded
      student({ id: 'e', coverage_end: endInDays(3),  rooms: { rent_per_bed: 120, room_number: 'R5', properties: { name: 'The Chase' } } }), // EXPIRING_SOON, excluded
    ]);
    expect(countAttentionByProperty(list)).toEqual({ 'King Fisher': 2, 'The Chase': 1 });
  });

  it('ATTENTION_STATUSES is the agreed vocabulary (guards against drift)', () => {
    expect(ATTENTION_STATUSES).toEqual(['OVERDUE', 'DUE_TODAY']);
  });
});

describe('TD-3 Finances — buildFinanceRecords / filter / sort', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(TODAY); });
  afterEach(() => { vi.useRealTimers(); });

  it('INCLUDES CURRENT students (Finances shows everyone, unlike Attention)', () => {
    const records = buildFinanceRecords([
      student({ id: 'current', coverage_end: endInDays(40) }),
      student({ id: 'overdue', coverage_end: endInDays(-2) }),
    ]);
    expect(records.map(r => r.id).sort()).toEqual(['current', 'overdue']);
    const byId = Object.fromEntries(records.map(r => [r.id, r.coverageStatus]));
    expect(byId.current).toBe('CURRENT');
    expect(byId.overdue).toBe('OVERDUE');
  });

  it('EXCLUDES non-ACTIVE students from Finances', () => {
    const records = buildFinanceRecords([
      student({ id: 'vacated', status: 'VACATED', coverage_end: endInDays(10) }),
      student({ id: 'checked-out', status: 'CHECKED_OUT', coverage_end: endInDays(-1) }),
      student({ id: 'active', coverage_end: endInDays(10) }),
    ]);
    expect(records.map(r => r.id)).toEqual(['active']);
  });

  it('outstanding parity with the Attention table (same formula, same numbers)', () => {
    const input = [student({ id: 'o', coverage_end: endInDays(-6), daily_rate: 5 })];
    const fin = buildFinanceRecords(input).find(r => r.id === 'o');
    const att = buildAttentionList(input).find(r => r.id === 'o');
    expect(fin.outstanding).toBe(30); // 6 × $5
    expect(fin.outstanding).toBe(att.outstanding); // never diverges
  });

  it('coverageOutstanding is 0 when not overdue', () => {
    expect(coverageOutstanding({ daysOverdue: 0 }, 5)).toBe(0);
    expect(coverageOutstanding({ daysOverdue: null }, 5)).toBe(0);
    expect(coverageOutstanding({ daysOverdue: 3 }, 5)).toBe(15);
  });

  it('filterFinanceRecords filters by display status; ALL returns everything', () => {
    // No coverage_start in these fixtures → balanceDue 0 → display status maps
    // straight from coverage urgency (CURRENT becomes PAID_UP).
    const records = buildFinanceRecords([
      student({ id: 'a', coverage_end: endInDays(40) }),  // PAID_UP
      student({ id: 'b', coverage_end: endInDays(3) }),   // EXPIRING_SOON
      student({ id: 'c', coverage_end: endInDays(-1) }),  // OVERDUE
      student({ id: 'd', coverage_end: endInDays(0) }),   // DUE_TODAY
    ]);
    expect(filterFinanceRecords(records, 'ALL')).toHaveLength(4);
    expect(filterFinanceRecords(records, 'PAID_UP').map(r => r.id)).toEqual(['a']);
    expect(filterFinanceRecords(records, 'EXPIRING_SOON').map(r => r.id)).toEqual(['b']);
    expect(filterFinanceRecords(records, 'OVERDUE').map(r => r.id)).toEqual(['c']);
    expect(filterFinanceRecords(records, 'DUE_TODAY').map(r => r.id)).toEqual(['d']);
  });

  it('sortByCoverageEnd: soonest-to-expire first, null (no payment) most urgent', () => {
    const records = buildFinanceRecords([
      student({ id: 'far', coverage_end: endInDays(40) }),
      student({ id: 'soon', coverage_end: endInDays(2) }),
      student({ id: 'expired', coverage_end: endInDays(-5) }),
      student({ id: 'none', coverage_end: null }),
    ]);
    expect(sortByCoverageEnd(records).map(r => r.id)).toEqual(['none', 'expired', 'soon', 'far']);
  });

  it('FINANCE_STATUS_FILTERS is the agreed vocabulary (guards against drift)', () => {
    expect(FINANCE_STATUS_FILTERS).toEqual(['ALL', 'OVERDUE', 'DUE_TODAY', 'PARTIAL', 'EXPIRING_SOON', 'PAID_UP']);
  });

  it('TD-4: Students list uses same classifyStudent as PropertyDetail — status cannot diverge', async () => {
    // The same student record classified once produces the same status everywhere.
    // This test pins the contract: if PropertyDetail shows "Current", Students must too.
    const { classifyStudent: cs } = await import('./statusClassifier.js');
    const s = student({ id: 'cross-view', coverage_end: endInDays(15) });
    const fromClassifier = cs(s);
    const fromFinance = buildFinanceRecords([s]).find(r => r.id === 'cross-view');
    expect(fromClassifier.status).toBe('CURRENT');
    expect(fromFinance.coverageStatus).toBe('CURRENT');
    // Both views derive from the same function — no third interpretation possible.
  });

  it('rows carry balance fields (balanceDue/partialShortAmount/paidUntil) for the UI', () => {
    const r = buildFinanceRecords([
      student({ id: 'p', coverage_start: endInDays(-2), coverage_end: endInDays(15), daily_rate: 5,
        payments: [{ coverage_start_date: endInDays(-2), payment_date: endInDays(-2), days_covered: 18, amount: 90 }] }),
    ])[0];
    // $90 of a $150 month (18 days), still covered → owes the $60 partial shortfall.
    expect(r.balanceDue).toBe(60);
    expect(r.overdueAmount).toBe(0);
    expect(r.partialShortAmount).toBe(60);
    expect(r.paidUntil).toBe(endInDays(15));
  });

  it('Finances overdue count == classifyPortfolio.overdue (Dashboard KPI parity)', async () => {
    const { classifyPortfolio } = await import('./statusClassifier.js');
    const input = [
      student({ id: 'a', coverage_end: endInDays(40) }),  // CURRENT
      student({ id: 'b', coverage_end: endInDays(3) }),   // EXPIRING_SOON
      student({ id: 'c', coverage_end: endInDays(-1) }),  // OVERDUE
      student({ id: 'd', coverage_end: endInDays(0) }),   // DUE_TODAY (counted as overdue)
      student({ id: 'e', status: 'VACATED', coverage_end: endInDays(-9) }), // excluded
    ];
    const records = buildFinanceRecords(input);
    const financesInArrears = records.filter(r => ['OVERDUE', 'DUE_TODAY'].includes(r.coverageStatus)).length;
    const dashboardOverdue = classifyPortfolio(input).overdue;
    expect(financesInArrears).toBe(dashboardOverdue); // same money truth on both pages
  });
});

describe('balanceOwed — overdue + partial, bounded to recorded coverage', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(TODAY); });
  afterEach(() => { vi.useRealTimers(); });

  // $150 room → $5/day. Per-payment ledger with real amounts (partial is
  // money-based: rent − paid-into-the-open-month). Bounded to recorded coverage —
  // NEVER accrues from check-in (that invented phantom months in production).
  function pay(startISO, days, amount) {
    return { coverage_start_date: startISO, payment_date: startISO, days_covered: days, amount };
  }
  const room = (over) => student({ daily_rate: 5, rooms: { rent_per_bed: 150, room_number: 'R8', properties: { name: 'Prices' } }, ...over });

  it('COVERED partial payer owes the SHORTFALL (partial), no overdue yet', () => {
    // $90 of a $150 month (18 days), still covered → owes $150 − $90 = $60.
    const b = balanceOwed(room({ coverage_start: endInDays(-2), coverage_end: endInDays(15), payments: [pay(endInDays(-2), 18, 90)] }));
    expect(b.balance).toBe(60);
    expect(b.overdueAmount).toBe(0);
    expect(b.partialShortAmount).toBe(60);
    expect(b.covered).toBe(true);
    expect(b.cyclePaid).toBe(90);
  });

  it('fully paid & covered: balance 0, no shortfall', () => {
    const b = balanceOwed(room({ coverage_start: endInDays(-5), coverage_end: endInDays(24), payments: [pay(endInDays(-5), 30, 150)] }));
    expect(b.balance).toBe(0);
    expect(b.partialShortAmount).toBe(0);
    expect(b.overdueAmount).toBe(0);
  });

  it('OVERDUE only (full months then lapsed): owes days past coverage, no partial', () => {
    // Paid a full month, coverage ended 12 days ago → 12 × $5 = $60, partial $0.
    const b = balanceOwed(room({ coverage_start: endInDays(-42), coverage_end: endInDays(-12), payments: [pay(endInDays(-42), 30, 150)] }));
    expect(b.balance).toBe(60);
    expect(b.overdueDays).toBe(12);
    expect(b.overdueAmount).toBe(60);
    expect(b.partialShortAmount).toBe(0);
    expect(b.covered).toBe(false);
  });

  it('BOTH: overdue days past coverage AND a partial month → summed', () => {
    // $90 of $150 (18 days), coverage ended 11 days ago. Partial $60 + overdue
    // 11 × $5 = $55 → $115.
    const b = balanceOwed(room({ coverage_start: endInDays(-28), coverage_end: endInDays(-11), payments: [pay(endInDays(-28), 18, 90)] }));
    expect(b.overdueAmount).toBe(55);
    expect(b.partialShortAmount).toBe(60);
    expect(b.balance).toBe(115);
  });

  it('ADVANCE payer (paid > a month) owes nothing and is not partial', () => {
    const b = balanceOwed(room({ coverage_start: endInDays(-10), coverage_end: endInDays(29), payments: [pay(endInDays(-10), 40, 200)] }));
    expect(b.balance).toBe(0);
    expect(b.partialShortAmount).toBe(0);
  });

  it('never paid, WITH check-in: bounded day accrual since move-in (all overdue)', () => {
    const b = balanceOwed(room({ coverage_start: null, coverage_end: null, check_in_date: endInDays(-20) }));
    expect(b.balance).toBe(100); // 20 × $5, bounded — not months × rent
    expect(b.overdueDays).toBe(20);
    expect(b.overdueAmount).toBe(100);
    expect(b.partialShortAmount).toBe(0);
    expect(b.noCoverage).toBe(true);
    expect(b.sinceCheckIn).toBe(endInDays(-20));
  });

  it('never paid, NO check-in: falls back to one full month due', () => {
    const b = balanceOwed(room({ coverage_start: null, coverage_end: null }));
    expect(b.balance).toBe(150);
    expect(b.owedDays).toBe(30);
    expect(b.noCoverage).toBe(true);
  });

  it('NEVER invents debt from partial data (end without start) or non-ACTIVE', () => {
    expect(balanceOwed(room({ coverage_end: endInDays(5) })).balance).toBe(0);
    expect(balanceOwed(room({ status: 'VACATED', coverage_start: endInDays(-40), coverage_end: endInDays(-20) })).balance).toBe(0);
  });

  it('missing daily_rate falls back to rent/30 for the pricing', () => {
    const b = balanceOwed(room({ daily_rate: null, coverage_start: endInDays(-2), coverage_end: endInDays(15), payments: [pay(endInDays(-2), 18, 90)] }));
    expect(b.rate).toBe(5);
    expect(b.balance).toBe(60);
    expect(b.partialShortAmount).toBe(60);
  });

  it('Overdue and Partial partition owing cleanly (a lapsed under-payer is OVERDUE, not Partial)', () => {
    const records = buildFinanceRecords([
      room({ id: 'covered-partial', coverage_start: endInDays(-2), coverage_end: endInDays(15), payments: [pay(endInDays(-2), 18, 90)] }), // covered & owing → PARTIAL
      room({ id: 'both', coverage_start: endInDays(-28), coverage_end: endInDays(-11), payments: [pay(endInDays(-28), 18, 90)] }),         // lapsed → OVERDUE (its partial rolls into overdue)
      room({ id: 'overdue-only', coverage_start: endInDays(-42), coverage_end: endInDays(-12), payments: [pay(endInDays(-42), 30, 150)] }), // lapsed → OVERDUE
      room({ id: 'square', coverage_start: endInDays(-5), coverage_end: endInDays(24), payments: [pay(endInDays(-5), 30, 150)] }),          // paid up
    ]);
    // Partial = EVERY partial-ower (money-based), covered OR overdue — the panel
    // tracks who owes across the whole system.
    expect(filterFinanceRecords(records, 'PARTIAL').map((r) => r.id).sort())
      .toEqual(records.filter((r) => (r.partialShortAmount || 0) > 0).map((r) => r.id).sort());
    expect(filterFinanceRecords(records, 'OVERDUE').map((r) => r.id).sort()).toEqual(['both', 'overdue-only']);
    expect(filterFinanceRecords(records, 'PAID_UP').map((r) => r.id)).toEqual(['square']);
    // Money reconciles by COMPONENT: Outstanding = Σ overdue$ + Σ partial$ (each
    // dollar once, in its own component — a "both" tenant is split, not doubled).
    const overdue$ = records.reduce((a, r) => a + (r.overdueAmount || 0), 0);
    const partial$ = records.reduce((a, r) => a + (r.partialShortAmount || 0), 0);
    const outstanding = records.reduce((a, r) => a + r.balanceDue, 0);
    expect(Math.round((overdue$ + partial$) * 100) / 100).toBe(Math.round(outstanding * 100) / 100);
  });

  it('Outstanding total spans every owing tenant (covered partials included)', () => {
    const records = buildFinanceRecords([
      room({ id: 'covered-partial', coverage_start: endInDays(-2), coverage_end: endInDays(15), payments: [pay(endInDays(-2), 18, 90)] }), // $60
      room({ id: 'overdue', coverage_start: endInDays(-42), coverage_end: endInDays(-12), payments: [pay(endInDays(-42), 30, 150)] }),      // $60
      room({ id: 'square', coverage_start: endInDays(-5), coverage_end: endInDays(24), payments: [pay(endInDays(-5), 30, 150)] }),          // $0
    ]);
    expect(records.reduce((a, r) => a + r.balanceDue, 0)).toBe(120);
    expect(records.filter((r) => r.balanceDue > 0).length).toBe(2);
  });

  it('attention list = coverage urgency only (covered partial payers are NOT chased)', () => {
    const list = buildAttentionList([
      room({ id: 'covered-partial', coverage_start: endInDays(-2), coverage_end: endInDays(20), payments: [pay(endInDays(-2), 18, 90)] }),
      room({ id: 'late', coverage_start: endInDays(-42), coverage_end: endInDays(-12), payments: [pay(endInDays(-42), 30, 150)] }),
    ]);
    expect(list.map((r) => r.id)).toEqual(['late']);
    expect(list[0].attentionReason).toBe('COVERAGE');
  });

  it('displayStatusFor: OVERDUE first, then PARTIAL for any covered owing tenant', () => {
    expect(displayStatusFor('OVERDUE', 60)).toBe('OVERDUE');       // lapsed wins
    expect(displayStatusFor('OVERDUE', 0)).toBe('OVERDUE');
    expect(displayStatusFor('CURRENT', 60)).toBe('PARTIAL');        // covered & owing
    expect(displayStatusFor('EXPIRING_SOON', 60)).toBe('PARTIAL');  // owing beats runway
    expect(displayStatusFor('DUE_TODAY', 60)).toBe('PARTIAL');      // owing beats due-today
    expect(displayStatusFor('DUE_TODAY', 0)).toBe('DUE_TODAY');     // covered, not owing
    expect(displayStatusFor('EXPIRING_SOON', 0)).toBe('EXPIRING_SOON');
    expect(displayStatusFor('CURRENT', 0)).toBe('PAID_UP');
  });

  it('every row gets exactly one display badge (badges partition ALL)', () => {
    const records = buildFinanceRecords([
      room({ id: 'a', coverage_start: endInDays(-2), coverage_end: endInDays(20), payments: [pay(endInDays(-2), 18, 90)] }),  // PARTIAL
      room({ id: 'b', coverage_start: endInDays(-42), coverage_end: endInDays(-12), payments: [pay(endInDays(-42), 30, 150)] }), // OVERDUE
      room({ id: 'c', coverage_start: endInDays(-5), coverage_end: endInDays(24), payments: [pay(endInDays(-5), 30, 150)] }),  // PAID_UP
      room({ id: 'd', coverage_start: endInDays(-26), coverage_end: endInDays(4), payments: [pay(endInDays(-26), 30, 150)] }), // EXPIRING_SOON
      room({ id: 'e', coverage_start: null, coverage_end: null }),                     // OVERDUE (never paid)
    ]);
    const statuses = ['OVERDUE', 'DUE_TODAY', 'PARTIAL', 'EXPIRING_SOON', 'PAID_UP'];
    for (const r of records) expect(statuses).toContain(r.displayStatus);
    const byBadge = statuses.reduce((a, s) => a + records.filter((r) => r.displayStatus === s).length, 0);
    expect(byBadge).toBe(records.length);
  });
});

describe('FULL-MONTH-GRANT model (flag ON) — Sasha Sirika, the real production case', () => {
  // Owner-locked model: a short opening payment grants a full 30-day month and
  // tracks the shortfall. Flag OFF = legacy pooling ($0). Flag ON = $50 tracked.
  const SASHA_TODAY = new Date('2026-07-25T12:00:00Z');
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(SASHA_TODAY); });
  afterEach(() => { vi.useRealTimers(); __setFullMonthGrant(null); });

  const room = (over) => student({ daily_rate: 5, rooms: { rent_per_bed: 150, room_number: 'R8', properties: { name: 'Prices' } }, ...over });

  // $150 room → $5/day. P2 & P3 share 1 Jul (P2 first in coverage order).
  const sasha = () => student({
    id: 'sasha', full_name: 'Sasha Sirika', daily_rate: 5,
    rooms: { rent_per_bed: 150, room_number: 'R8', properties: { name: 'Prices' } },
    coverage_start: '2026-06-01', coverage_end: '2026-08-29',
    payments: [
      { coverage_start_date: '2026-06-01', payment_date: '2026-06-01', days_covered: 30, amount: 150 },
      { coverage_start_date: '2026-07-01', payment_date: '2026-07-01', days_covered: 20, amount: 100 },
      { coverage_start_date: '2026-07-21', payment_date: '2026-07-01', days_covered: 30, amount: 150 },
    ],
  });

  it('flag OFF (grounded, default): reports Sasha\'s real $50 short — one traceable line', () => {
    // Was the owner-rejected bug ($0 via legacy pooling). The grounded model now
    // reports the real shortfall from his $100 payment (short of the $150 month),
    // even though a full $150 payment follows it — the fix, coverage untouched.
    __setFullMonthGrant(false);
    const b = balanceOwed(sasha());
    expect(b.balance).toBe(50);
    expect(b.partialShortAmount).toBe(50);
    expect(b.cycles).toHaveLength(1);
    expect(b.cycles[0].shortfall).toBe(50);
  });

  it('flag ON: owes exactly the $50 shortfall, badge PARTIAL, still covered', () => {
    __setFullMonthGrant(true);
    const row = buildCoverageRow(sasha());
    expect(row.balanceDue).toBe(50);
    expect(row.overdueAmount).toBe(0);
    expect(row.partialShortAmount).toBe(50);
    expect(row.displayStatus).toBe('PARTIAL');
    expect(row.coverageStatus).toBe('CURRENT'); // covered through 29 Aug
  });

  it('flag ON: exactly ONE open cycle line (Cycle C, date range, $50) — no phantom May', () => {
    __setFullMonthGrant(true);
    const row = buildCoverageRow(sasha());
    expect(row.cycles).toHaveLength(1);
    expect(row.cycles[0]).toMatchObject({
      cycleStart: '2026-07-31', cycleEnd: '2026-08-29',
      rangeLabel: '31 Jul → 29 Aug 2026', rent: 150, applied: 100, shortfall: 50,
    });
    // The Finance "Partial balances" panel shows the same one line, same $50.
    const ledger = buildPartialLedger([row]);
    expect(ledger).toHaveLength(1);
    expect(ledger[0].shortfall).toBe(50);
    expect(ledger.map((l) => l.monthLabel)).not.toContain('May 2026');
  });

  it('flag ON: a payment whose month_year disagrees with coverage produces NO May balance', () => {
    __setFullMonthGrant(true);
    const s = sasha();
    s.payments[1].month_year = '2026-05'; // the free-text trigger bug — ignored by the engine
    const row = buildCoverageRow(s);
    expect(row.partialShortAmount).toBe(50);
    expect(buildPartialLedger([row]).some((l) => l.monthLabel === 'May 2026')).toBe(false);
  });

  it('flag ON: reconciliation — KPI total == Σ panel lines for a multi-tenant fixture', () => {
    __setFullMonthGrant(true);
    const records = buildFinanceRecords([
      sasha(), // covered partial → $50
      room({ id: 'full', coverage_start: '2026-07-01', coverage_end: '2026-07-30', payments: [{ payment_date: '2026-07-01', amount: 150 }] }), // paid up
      room({ id: 'short2', coverage_start: '2026-07-10', coverage_end: '2026-08-08', payments: [{ payment_date: '2026-07-10', amount: 120 }] }), // $30 short, covered
    ]);
    const partialLines = buildPartialLedger(records);
    const panelTotal = partialLines.reduce((a, l) => a + l.shortfall, 0);
    const partialKpi = records.filter((r) => r.displayStatus === 'PARTIAL').reduce((a, r) => a + r.balanceDue, 0);
    expect(panelTotal).toBe(80); // $50 + $30
    expect(partialKpi).toBe(panelTotal); // panel reconciles with the KPI to the cent
  });
});
