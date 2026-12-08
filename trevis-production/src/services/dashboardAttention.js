/**
 * Coverage Views — TD-2 & TD-3 (Stabilization)
 *
 * Pure transformations that turn the raw `getAllStudentsCoverage()` result into the
 * row shapes used by the coverage-driven UI views:
 *   - Dashboard "Attention Required" table  → buildAttentionList   (TD-2)
 *   - Finances / Arrears page               → buildFinanceRecords  (TD-3)
 *
 * Both share ONE per-student mapper (toCoverageRow) and ONE outstanding formula
 * (coverageOutstanding = days_overdue × daily_rate), so the Dashboard, the Finances
 * page, and the KPI strip can never disagree about a student's status or the money
 * they owe (Rules 1 & 3 — coverage engine is the single source of truth, no
 * duplicate status systems). No database access, no side effects — unit-testable.
 *
 * (Filename kept as dashboardAttention.js to avoid import churn; scope is now both
 * coverage views.)
 *
 * @module dashboardAttention
 */

import { classifyStudent } from './statusClassifier.js';
import { ATTENTION_COVERAGE_STATUSES, FINANCE_STATUS_FILTERS as VOCAB_FINANCE_FILTERS, DISPLAY_STATUS } from './statusVocabulary.js';
import { parseLocalDate, toLocalISO } from './dateUtil.js';
import { isFullMonthGrant } from './coverageModel.js';
import { computeFullMonthCoverage, formatCycleRange, cycleMonthLabel } from './fullMonthCoverage.js';
import { computeGroundedPartials } from './groundedPartials.js';

// A student needs operator attention when their COVERAGE has expired, expires today,
// or expires within the next 7 days. Sourced from the single status vocabulary (TD-10).
export const ATTENTION_STATUSES = ATTENTION_COVERAGE_STATUSES;

/**
 * Coverage outstanding = days overdue × daily rate (NOT month cash owed).
 * SINGLE definition of "outstanding" reused by every coverage view (Dashboard
 * Attention, Finances) and parity-checked against getDashboardKPIs's
 * total_overdue_amount. Do not re-derive this anywhere else (Rule 1).
 *
 * @param {object} classification - result of classifyStudent(student)
 * @param {number|string|null} dailyRate - student.daily_rate
 * @returns {number} outstanding amount, rounded to cents (0 if not overdue)
 */
export function coverageOutstanding(classification, dailyRate) {
  if (!classification.daysOverdue) return 0;
  return Math.round(classification.daysOverdue * (Number(dailyRate) || 0) * 100) / 100;
}

// The engine's month: daily rate = rent / 30, a full month = 30 coverage days,
// NO calendar assumptions (rentCycleCalculator rules 2-4). Balance math below
// speaks the same 30-day-block language.
export const CYCLE_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Most recent payment_date across a ledger (for "days since payment"). */
function lastPaymentIso(payments) {
  if (!Array.isArray(payments)) return null;
  let latest = null;
  for (const p of payments) {
    const d = p && p.payment_date ? String(p.payment_date) : null;
    if (d && (latest === null || d > latest)) latest = d;
  }
  return latest;
}

/**
 * Balance owed — the SINGLE definition of what a tenant owes, reused by every
 * view (Attention, Finance, Tenants, tenant profile, record-payment). Do not
 * re-derive anywhere else (Rule 1). Pure cache read — never re-computes coverage.
 *
 * THE MODEL (owner-locked; bounded to RECORDED coverage — never accrues from
 * check-in, because payment history in production does not go back to check-in
 * and month×rent accrual invented tens of thousands in phantom debt).
 *
 *   OVERDUE (time)  — stayed PAST paid coverage: one daily_rate per unpaid
 *     elapsed day since coverage_end, growing daily. Zero while covered.
 *   PARTIAL (money) — the current opened rent month isn't fully paid: owes
 *     `rent − paid-into-this-month`. Amount-based, so $100 on a $150 room is
 *     exactly $50 short. Zero once the month is paid in full or for an advance.
 *
 *   balance = overdueAmount + partialShortAmount
 *
 * Everything is derived from the per-payment ledger and coverage cache, so the
 * numbers are bounded by what was actually recorded — no phantom months.
 *
 * Guards (never invent debt): never-paid with check-in → owes days stayed since
 * check-in (bounded, one daily rate/day); no check-in → one month due; end
 * without start, or rate <= 0 → 0; non-ACTIVE → 0.
 *
 * @param {object} s - a getAllStudentsCoverage() record
 * @param {Date} [today] - injectable clock for tests
 */
export function balanceOwed(s, today = new Date()) {
  const none = { balance: 0, owedDays: 0, overdueDays: 0, overdueAmount: 0, partialDays: 0, partialShortAmount: 0, cyclePaid: 0, rate: 0, paidUntil: null, monthEnd: null, noCoverage: false, lastPaymentDate: null, cycles: [] };
  if (!s || s.status !== 'ACTIVE') return none;

  const rent = Number(s.rooms?.rent_per_bed) || 0;
  const rate = Number(s.daily_rate) || (rent > 0 ? Math.round((rent / CYCLE_DAYS) * 100) / 100 : 0);

  const t0 = new Date(today);
  t0.setHours(0, 0, 0, 0);

  const lastPaymentDate = lastPaymentIso(s.payments);

  // Never paid: owes for every day STAYED since check-in (bounded day accrual,
  // one daily rate per day). No check-in → one month due. No open cycle → no partial.
  if (!s.coverage_end) {
    const checkIn = parseLocalDate(s.check_in_date);
    if (checkIn && rate > 0) {
      const daysStayed = Math.max(0, Math.round((t0 - checkIn) / MS_PER_DAY));
      const amt = Math.round(daysStayed * rate * 100) / 100;
      return {
        balance: amt, owedDays: daysStayed, overdueDays: daysStayed, overdueAmount: amt,
        partialDays: 0, partialShortAmount: 0, cyclePaid: 0, rate, paidUntil: null,
        monthEnd: null, noCoverage: true, sinceCheckIn: toLocalISO(checkIn), lastPaymentDate: null,
      };
    }
    return { ...none, balance: rent, owedDays: rent > 0 ? CYCLE_DAYS : 0, overdueDays: rent > 0 ? CYCLE_DAYS : 0, overdueAmount: rent, rate, noCoverage: true };
  }

  // FULL-MONTH-GRANT model (owner-locked, flag-gated). A short opening payment
  // grants a full 30-day month and tracks the shortfall as a per-cycle balance;
  // the tracked balance is Σ open shortfalls (invariant: at most the last cycle).
  // OVERDUE (time) accrues on top once coverage lapses. See fullMonthCoverage.js.
  if (isFullMonthGrant()) {
    return balanceOwedFullMonth(s, t0, rent, rate, lastPaymentDate);
  }

  const start = parseLocalDate(s.coverage_start);
  const end = parseLocalDate(s.coverage_end);
  if (!start || !end || end < start || rate <= 0) return { ...none, rate, paidUntil: end ? toLocalISO(end) : null, lastPaymentDate };

  const t = t0;

  // PARTIAL (money) — GROUNDED, traceable 1:1 to real payments. A recorded
  // payment SHORT of a full month's rent (amount < rent), within the current
  // coverage chain, owes rent − amount. No pooling / re-slicing (the old
  // `cycleDays += days` rolling pool invented shortfalls when payments didn't
  // divide evenly into the current rent — a rent change or a multi-month
  // payment). Coverage stays exactly as the sacred engine wrote it; only this
  // read-side derivation changed. See groundedPartials.js.
  const grounded = computeGroundedPartials(s.payments, rent);
  const partialShortAmount = grounded.partialShortAmount;
  const partialShortDays = rate > 0 ? Math.round(partialShortAmount / rate) : 0;
  // "cyclePaid" = the most recent short month's paid-so-far (for the sublabel).
  const cyclePaid = grounded.cycles.length ? grounded.cycles[0].applied : 0;

  // OVERDUE (time): days stayed past paid coverage × daily rate, grows daily.
  const overdueDays = Math.max(0, Math.round((t - end) / MS_PER_DAY));
  const overdueAmount = Math.round(overdueDays * rate * 100) / 100;

  const balance = Math.round((overdueAmount + partialShortAmount) * 100) / 100;

  // Per-payment open shortfall lines for the drawer + Finance "Partial balances"
  // panel. Primary label is the payment's own coverage window (matches the
  // "covers X → Y" line in Payment history); monthLabel is derived from it.
  const cycles = grounded.cycles.map((c) => {
    const s0 = c.start || c.paidOn;
    return {
      cycleStart: s0,
      cycleEnd: c.end,
      paidOn: c.paidOn,
      paymentId: c.paymentId,
      rangeLabel: c.end ? formatCycleRange(s0, c.end) : (s0 ? formatCycleRange(s0, s0) : ''),
      monthLabel: cycleMonthLabel(s0),
      rent: c.rent,
      applied: c.applied,
      shortfall: c.shortfall,
    };
  });

  const monthEnd = partialShortAmount > 0 && overdueDays === 0 ? toLocalISO(end) : null;

  return {
    balance,
    owedDays: overdueDays,
    overdueDays,
    overdueAmount,
    partialDays: partialShortDays,
    partialShortAmount,
    cyclePaid: Math.round(cyclePaid * 100) / 100,
    covered: end >= t,
    rate,
    paidUntil: toLocalISO(end),
    monthEnd,
    noCoverage: false,
    lastPaymentDate,
    cycles,
  };
}

/**
 * Balance under the FULL-MONTH-GRANT model (flag ON). Replays the ledger through
 * the deterministic engine and reads the per-cycle shortfalls it exposes. Same
 * return shape as legacy balanceOwed PLUS a `cycles` array (open shortfall lines)
 * that the tenant drawer and Finance "Partial balances" panel render directly —
 * so every screen shows the ONE engine number (Rule 1: no second source).
 *
 * @param {object} s - coverage record (must be ACTIVE with coverage present)
 * @param {Date} t0 - today at local midnight
 * @param {number} rent - monthly rent
 * @param {number} rate - daily rate
 * @param {string|null} lastPaymentDate
 */
function balanceOwedFullMonth(s, t0, rent, rate, lastPaymentDate) {
  const cov = computeFullMonthCoverage(s.payments, rent);

  // Overdue clock reads the cached coverage_end so the badge (classifyStudent,
  // which reads the cache) and this balance agree; fall back to the computed end
  // when the cache is not yet rebuilt.
  const end = parseLocalDate(s.coverage_end) || (cov.coverageEnd ? parseLocalDate(cov.coverageEnd) : null);
  if (!end || rate <= 0) {
    return { balance: 0, owedDays: 0, overdueDays: 0, overdueAmount: 0, partialDays: 0, partialShortAmount: 0, cyclePaid: 0, rate, paidUntil: end ? toLocalISO(end) : null, monthEnd: null, noCoverage: false, lastPaymentDate, cycles: [] };
  }

  // Tracked balance = Σ open shortfalls across opened cycles (≤ 1 by construction).
  const openCycles = cov.cycles.filter((c) => c.shortfall > 0);
  const partialShortAmount = Math.round(openCycles.reduce((a, c) => a + c.shortfall, 0) * 100) / 100;
  const partialShortDays = rate > 0 ? Math.round(partialShortAmount / rate) : 0;
  const cyclePaid = cov.cycles.length ? cov.cycles[cov.cycles.length - 1].applied : 0;

  // OVERDUE (time): days stayed past paid coverage × daily rate, grows daily.
  const overdueDays = Math.max(0, Math.round((t0 - end) / MS_PER_DAY));
  const overdueAmount = Math.round(overdueDays * rate * 100) / 100;
  const balance = Math.round((overdueAmount + partialShortAmount) * 100) / 100;

  // Per-cycle lines for the panels. Primary label is the date RANGE (owner choice)
  // to avoid the calendar-vs-rolling mislabel; monthLabel is derived from dates.
  const cycles = openCycles.map((c) => ({
    cycleStart: c.start,
    cycleEnd: c.end,
    rangeLabel: formatCycleRange(c.start, c.end),
    monthLabel: cycleMonthLabel(c.start),
    rent: c.rent,
    applied: c.applied,
    shortfall: c.shortfall,
  }));

  // For a covered partial payer, the full month already reaches coverage end.
  const monthEnd = partialShortAmount > 0 && overdueDays === 0 ? toLocalISO(end) : null;

  return {
    balance,
    owedDays: overdueDays,
    overdueDays,
    overdueAmount,
    partialDays: partialShortDays,
    partialShortAmount,
    cyclePaid: Math.round(cyclePaid * 100) / 100,
    covered: end >= t0,
    rate,
    paidUntil: toLocalISO(end),
    monthEnd,
    noCoverage: false,
    lastPaymentDate,
    cycles,
  };
}

/**
 * Map ONE coverage record into the shared UI row shape used by both the Dashboard
 * Attention table and the Finances page. Pure; classification is supplied so callers
 * can reuse it. Returns null for non-ACTIVE (EXCLUDED) students.
 *
 * @param {object} s - a getAllStudentsCoverage() record
 * @param {object} c - classifyStudent(s)
 */
function toCoverageRow(s, c) {
  if (c.excludeFromMetrics) return null;
  const bal = balanceOwed(s);
  return {
    id: s.id,
    name: s.full_name,
    property: s.rooms?.properties?.name || '—',
    propertyColor: s.rooms?.properties?.color_accent || null,
    room: s.rooms?.room_number || '—',
    roomRent: Number(s.rooms?.rent_per_bed) || 0,
    dailyRate: Number(s.daily_rate) || 0,
    coverageEnd: s.coverage_end || null,
    coverageStatus: c.status,
    daysLabel: c.displayLabel,
    daysRemaining: c.daysRemaining,
    daysOverdue: c.daysOverdue,
    outstanding: coverageOutstanding(c, s.daily_rate),
    // Balance owed (balanceOwed = overdue + partial), bounded to recorded
    // coverage. paidUntil mirrors coverage_end as the "paid until" date.
    balanceDue: bal.balance,
    balanceDays: bal.owedDays,
    paidUntil: bal.paidUntil,
    monthEnd: bal.monthEnd,
    noCoverage: bal.noCoverage,
    // Same number, split for colour/label: lapsed → overdue, covered-short → partial.
    overdueAmount: bal.overdueAmount || 0,
    partialShortDays: bal.partialDays || 0,
    partialShortAmount: bal.partialShortAmount || 0,
    cyclePaid: bal.cyclePaid || 0,
    // Per-cycle open shortfalls (full-month-grant model). Empty under the legacy
    // flag; the drawer + Finance "Partial balances" panel render these directly.
    cycles: bal.cycles || [],
    lastPaymentDate: bal.lastPaymentDate || null,
    // The single UI-facing status — one per tenant, contradiction-free.
    displayStatus: displayStatusFor(c.status, bal.partialShortAmount || 0),
    source: 'coverage',
  };
}

/** One coverage record → shared row (classification included). For single-tenant
 *  consumers (profile drawer, record-payment sheet); list views use the builders. */
export function buildCoverageRow(s) {
  return toCoverageRow(s, classifyStudent(s));
}

/**
 * Build the Attention Required list from coverage records.
 *
 * @param {Array<object>} coverageStudents - result of getAllStudentsCoverage()
 * @returns {Array<object>} attention rows (CURRENT/EXCLUDED students filtered out)
 */
export function buildAttentionList(coverageStudents) {
  if (!Array.isArray(coverageStudents)) return [];

  return coverageStudents
    .map((s) => {
      const c = classifyStudent(s);
      const row = toCoverageRow(s, c);
      if (!row) return null;
      // Attention = coverage urgency: overdue / due today / expiring within 7
      // days. A covered partial payer is comfortable on TIME (they owe money for
      // an under-paid month, but their coverage hasn't lapsed) — they are tracked
      // via the Partial filter and counted in Outstanding, not on this list.
      if (ATTENTION_STATUSES.includes(c.status)) return { ...row, attentionReason: 'COVERAGE' };
      return null;
    })
    .filter(Boolean);
}

/**
 * Build the full Finances record list from coverage records (TD-3).
 *
 * Unlike the Attention list, this returns EVERY ACTIVE student (including CURRENT)
 * so the Finances page can filter by coverage status itself. Status, outstanding,
 * and days all come from the SAME coverage engine the Dashboard uses — there is no
 * longer a separate month-based "balance = rent − paid" definition on this page.
 *
 * @param {Array<object>} coverageStudents - result of getAllStudentsCoverage()
 * @returns {Array<object>} one coverage row per ACTIVE student
 */
export function buildFinanceRecords(coverageStudents) {
  if (!Array.isArray(coverageStudents)) return [];
  return coverageStudents
    .map((s) => toCoverageRow(s, classifyStudent(s)))
    .filter(Boolean);
}

/** Coverage status filter chips for the Finances page (TD-3). */
export const FINANCE_STATUS_FILTERS = VOCAB_FINANCE_FILTERS;

/**
 * The ONE manager-facing badge (see DISPLAY_STATUS in statusVocabulary). It is
 * coverage-urgency first, with a PARTIAL overlay for a covered tenant who hasn't
 * fully paid the current month — so every ACTIVE tenant gets exactly one,
 * contradiction-free label:
 *
 *   OVERDUE  — coverage has lapsed (or never paid). May ALSO carry a partial
 *              component; the balance shows both, the badge says Overdue.
 *   DUE_TODAY — coverage ends today.
 *   EXPIRING_SOON — covered, runway ends within 7 days.
 *   PARTIAL — covered and comfortable on time, but the current month is short.
 *   PAID_UP — covered and the month is fully paid.
 *
 * Note the badge is NOT the Partial FILTER: a tenant short on the month is found
 * by the Partial filter (partialShortAmount > 0) even when their badge is Overdue.
 *
 * @param {string} coverageStatus - classifyStudent status (CURRENT/…/OVERDUE)
 * @param {number} partialShortAmount - balanceOwed().partialShortAmount
 * @returns {string} one of DISPLAY_STATUS
 */
export function displayStatusFor(coverageStatus, partialShortAmount = 0) {
  // Clean partition so the numbers reconcile: every OWING tenant is exactly one of
  // OVERDUE (coverage lapsed) or PARTIAL (still covered but paid short). The three
  // non-owing badges only ever apply to tenants who owe $0. Therefore
  // Outstanding = Σ(OVERDUE) + Σ(PARTIAL), and owing = overdue + partial counts.
  if (coverageStatus === 'OVERDUE') return DISPLAY_STATUS.OVERDUE;
  if (partialShortAmount > 0) return DISPLAY_STATUS.PARTIAL; // covered & owing
  if (coverageStatus === 'DUE_TODAY') return DISPLAY_STATUS.DUE_TODAY;
  if (coverageStatus === 'EXPIRING_SOON') return DISPLAY_STATUS.EXPIRING_SOON;
  return DISPLAY_STATUS.PAID_UP;
}

/**
 * Filter finance records. 'ALL' returns everything.
 *
 * 'PARTIAL' is money-based: everyone short on their current month
 * (partialShortAmount > 0), INCLUDING overdue tenants who also under-paid — the
 * lens for "who owes because they didn't pay in full". Every other value matches
 * the row's displayStatus badge. There is no 'OWING' chip anymore — Overdue and
 * Partial are the two ways to owe and each has its own filter.
 *
 * @param {Array<object>} records - output of buildFinanceRecords
 * @param {string} status - one of FINANCE_STATUS_FILTERS
 */
export function filterFinanceRecords(records, status) {
  if (!status || status === 'ALL') return records;
  // PARTIAL is money-based: EVERY tenant with an unpaid short month (partialShort
  // > 0), whether still covered OR now overdue — the whole point is to track who
  // owes a partial across the system. Other chips match the coverage badge.
  if (status === DISPLAY_STATUS.PARTIAL) return records.filter((r) => (r.partialShortAmount || 0) > 0);
  return records.filter((r) => r.displayStatus === status);
}

/**
 * Sort finance records by coverage_end ascending (soonest-to-expire first) — the
 * operationally useful order for collections. Null coverage_end (no payment) sorts
 * first as the most urgent. Stable for equal dates.
 * @param {Array<object>} records
 */
export function sortByCoverageEnd(records) {
  return [...records].sort((a, b) => {
    if (a.coverageEnd === b.coverageEnd) return 0;
    if (!a.coverageEnd) return -1;
    if (!b.coverageEnd) return 1;
    return a.coverageEnd < b.coverageEnd ? -1 : 1;
  });
}

/**
 * Count attention rows per property name (for the property-card "Alerts" badge).
 *
 * @param {Array<object>} attentionRows - output of buildAttentionList
 * @returns {Record<string, number>} property name → attention count
 */
export function countAttentionByProperty(attentionRows) {
  const map = {};
  for (const s of attentionRows) {
    map[s.property] = (map[s.property] || 0) + 1;
  }
  return map;
}
