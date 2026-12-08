/**
 * Typed contract for the coverage-views engine (implementation in
 * dashboardAttention.js). Declares every export so the .js consumers that import
 * from it keep resolving. The single coverage-row shape (CoverageRow) is the one
 * the Dashboard Attention table and the Finances page both consume.
 */

import type { Classification } from "./statusClassifier";

/**
 * One open partial-balance line. GROUNDED model: each line maps 1:1 to a real
 * short payment (amount < rent) in the student's current coverage chain.
 */
export interface PartialCycle {
  cycleStart: string | null;
  cycleEnd: string | null;
  /** The payment_date of the short payment this line comes from (traceability). */
  paidOn?: string | null;
  /** The id of the short payment (target for an explicit remainder settlement). */
  paymentId?: string;
  /** Primary panel label — the payment's coverage window, e.g. "1 Jul → 20 Jul". */
  rangeLabel: string;
  /** Calendar-month label derived from the cycle start, e.g. "Jul 2026". */
  monthLabel: string;
  rent: number;
  applied: number;
  shortfall: number;
}

/** The one row shape shared by every coverage view (Dashboard / Finances). */
export interface CoverageRow {
  id: string;
  name: string;
  property: string;
  propertyColor: string | null;
  room: string;
  roomRent: number;
  dailyRate: number;
  coverageEnd: string | null;
  /** A CoverageStatus value, kept as string for friction-free downstream compares. */
  coverageStatus: string;
  daysLabel: string;
  daysRemaining: number | null;
  daysOverdue: number | null;
  outstanding: number;
  /** Balance owed = overdue accrual + partial shortfall, bounded to coverage (balanceOwed). */
  balanceDue: number;
  balanceDays: number;
  paidUntil: string | null;
  monthEnd: string | null;
  noCoverage: boolean;
  /** Overdue component (days past coverage × daily rate). */
  overdueAmount: number;
  /** Partial component: money short on the current month (rent − paid-into-it). */
  partialShortDays: number;
  partialShortAmount: number;
  cyclePaid: number;
  /** Open shortfall lines (full-month-grant model); empty under the legacy flag. */
  cycles: PartialCycle[];
  lastPaymentDate: string | null;
  /** Present on Attention rows only: why the row is on the list. */
  attentionReason?: "COVERAGE" | "BALANCE";
  /** The single manager-facing status (DISPLAY_STATUS): time + money merged. */
  displayStatus: string;
  source: "coverage";
}

export const ATTENTION_STATUSES: string[];
export const CYCLE_DAYS: number;

/** Balance owed = overdue + partial, bounded to recorded coverage (see JSDoc). */
export function balanceOwed(
  student: unknown,
  today?: Date,
): {
  balance: number;
  owedDays: number;
  overdueDays: number;
  overdueAmount: number;
  partialDays: number;
  partialShortAmount: number;
  cyclePaid: number;
  covered?: boolean;
  rate: number;
  paidUntil: string | null;
  monthEnd: string | null;
  noCoverage: boolean;
  sinceCheckIn?: string;
  lastPaymentDate: string | null;
  cycles?: PartialCycle[];
};

export function displayStatusFor(coverageStatus: string, partialShortAmount?: number): string;

/** One coverage record → shared row (classification included); null for non-ACTIVE. */
export function buildCoverageRow(student: unknown): CoverageRow | null;

export function coverageOutstanding(
  classification: Classification,
  dailyRate: number | string | null,
): number;

export function buildAttentionList(coverageStudents: unknown[]): CoverageRow[];
export function buildFinanceRecords(coverageStudents: unknown[]): CoverageRow[];

export const FINANCE_STATUS_FILTERS: string[];

export function filterFinanceRecords(records: CoverageRow[], status: string): CoverageRow[];
export function sortByCoverageEnd(records: CoverageRow[]): CoverageRow[];
export function countAttentionByProperty(attentionRows: CoverageRow[]): Record<string, number>;
