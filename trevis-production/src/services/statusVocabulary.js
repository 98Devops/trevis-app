/**
 * Status Vocabulary — the single source of truth for TREVIS status strings (TD-10).
 *
 * There are TWO separate vocabularies that were previously scattered as magic
 * strings and easily confused. This module names them once, with docs, so a
 * future engineer doesn't invent bugs guessing which set a value belongs to.
 *
 * 1) LIFECYCLE STATUS — the persisted `students.status` column. Describes the
 *    tenancy, NOT payment/coverage. Only ACTIVE students are counted in metrics.
 *
 * 2) COVERAGE STATUS — computed by classifyStudent() from coverage_end. Describes
 *    where an ACTIVE student sits in their paid-through window. Never stored.
 *
 * @module statusVocabulary
 */

/** Persisted tenancy status (`students.status`). */
export const LIFECYCLE_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',         // live tenant — the only status included in coverage metrics
  VACATED: 'VACATED',       // checked out / removed (history kept)
  VACANT: 'VACANT',         // synthetic placeholder for an empty bed (not a real row)
  CHECKED_OUT: 'CHECKED_OUT', // legacy synonym for VACATED in some docs/data
});

/** Lifecycle statuses excluded from operational coverage metrics. */
export const NON_ACTIVE_STATUSES = Object.freeze([
  LIFECYCLE_STATUS.VACATED,
  LIFECYCLE_STATUS.VACANT,
  LIFECYCLE_STATUS.CHECKED_OUT,
]);

/** Computed coverage status (from classifyStudent). */
export const COVERAGE_STATUS = Object.freeze({
  CURRENT: 'CURRENT',             // > EXPIRING_THRESHOLD_DAYS remaining
  EXPIRING_SOON: 'EXPIRING_SOON', // 1..EXPIRING_THRESHOLD_DAYS remaining
  DUE_TODAY: 'DUE_TODAY',         // coverage_end is today
  OVERDUE: 'OVERDUE',             // coverage_end is in the past (or no coverage)
  EXCLUDED: 'EXCLUDED',           // non-ACTIVE student — not in metrics
});

/**
 * Coverage statuses that need owner attention. Owner rule (2026-07-24): a tenant
 * still comfortably covered is treated like a fully-paid student — only coverage
 * that has EXPIRED or expires TODAY needs chasing. Expiring-soon (1–7 days) is
 * informational (shown in the coverage strip), not "attention". Partial payers
 * who are still covered are NOT attention — their balance is tracked separately.
 */
export const ATTENTION_COVERAGE_STATUSES = Object.freeze([
  COVERAGE_STATUS.OVERDUE,
  COVERAGE_STATUS.DUE_TODAY,
]);

/** Coverage statuses considered "covered" for room coverage-rate math. */
export const COVERED_STATUSES = Object.freeze([
  COVERAGE_STATUS.CURRENT,
  COVERAGE_STATUS.EXPIRING_SOON,
  COVERAGE_STATUS.DUE_TODAY,
]);

/** Days-remaining boundary between EXPIRING_SOON and CURRENT. */
export const EXPIRING_THRESHOLD_DAYS = 7;

/**
 * 3) DISPLAY STATUS — the ONE manager-facing status shown in the UI. Coverage
 *    status answers "has the paid-up date passed?" and balanceOwed answers "is
 *    the month fully paid?" — showing both raw caused contradictions ("Current"
 *    next to red money). Display status merges them with a strict priority so
 *    every ACTIVE tenant gets EXACTLY ONE, and statuses partition cleanly:
 *
 *      OVERDUE       — paid-up date has passed (or never paid). Overdue accrual;
 *                      may also carry a partial shortfall (both shown in balance).
 *      DUE_TODAY     — paid-up date is today
 *      EXPIRING_SOON — covered; runway ends within 7 days
 *      PARTIAL       — covered and on time, but the current rent month is short
 *                      (partialShortAmount > 0) — owes the remainder
 *      PAID_UP       — covered and the month is fully paid
 *
 *    Computed by displayStatusFor() in dashboardAttention.js. Never stored.
 *    NOTE: the badge is not the Partial FILTER — a tenant short on the month is
 *    caught by the Partial filter even when the badge reads Overdue.
 */
export const DISPLAY_STATUS = Object.freeze({
  OVERDUE: 'OVERDUE',
  DUE_TODAY: 'DUE_TODAY',
  PARTIAL: 'PARTIAL',
  EXPIRING_SOON: 'EXPIRING_SOON',
  PAID_UP: 'PAID_UP',
});

/**
 * Filter chips for the Finances/Tenants pages. Overdue and Partial are the two
 * ways to owe, each its own lens: OVERDUE matches the badge (coverage lapsed);
 * PARTIAL is money-based (partialShortAmount > 0) and catches under-payers even
 * when also overdue. The other three match the badge. (No 'OWING' chip.)
 */
export const FINANCE_STATUS_FILTERS = Object.freeze([
  'ALL',
  DISPLAY_STATUS.OVERDUE,
  DISPLAY_STATUS.DUE_TODAY,
  DISPLAY_STATUS.PARTIAL,
  DISPLAY_STATUS.EXPIRING_SOON,
  DISPLAY_STATUS.PAID_UP,
]);
