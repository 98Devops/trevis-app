import { createContext, useContext, useMemo, type ReactNode } from "react";
// Engine modules (brief §3) — consumed without modification.
import { useCoverageStore } from "@/hooks/useCoverageStore.js";
import { classifyStudent } from "@/services/statusClassifier.js";
import { buildAttentionList, countAttentionByProperty, buildFinanceRecords, buildCoverageRow } from "@/services/dashboardAttention.js";
import type { PartialCycle } from "@/services/dashboardAttention";
import { isConfigured } from "@/lib/supabase";

/**
 * Single app-level coverage source — mirrors legacy's one shared store (Phase 4C-C).
 * Every coverage consumer (dashboard, finance, tenants, property detail, calendar,
 * settings) reads from THIS provider, so they all see the same classification and
 * can never disagree about a tenant's status — the legacy TD-2 invariant.
 */

type CoverageStatus = "CURRENT" | "EXPIRING_SOON" | "DUE_TODAY" | "OVERDUE" | "EXCLUDED";

type Classification = {
  status: string;
  excludeFromMetrics?: boolean;
  displayLabel?: string;
  daysRemaining?: number;
  daysOverdue?: number;
  coverageEnd?: string;
};

export type AttentionRow = {
  id: string;
  name: string;
  property: string;
  propertyColor: string | null;
  room: string;
  roomRent: number;
  dailyRate: number;
  coverageEnd: string | null;
  coverageStatus: string;
  daysLabel: string;
  daysRemaining: number | null;
  daysOverdue: number | null;
  outstanding: number;
  /** Outstanding balance = overdue accrual + partial shortfall (balanceOwed). */
  balanceDue: number;
  balanceDays: number;
  paidUntil: string | null;
  /** For a covered partial payer: where a full month would reach (paidUntil + shortfall). */
  monthEnd: string | null;
  noCoverage: boolean;
  /** Overdue component (days past coverage × daily rate). */
  overdueAmount: number;
  /** Partial component: money short on the current month (rent − paid-into-it). */
  partialShortDays: number;
  partialShortAmount: number;
  cyclePaid: number;
  /** Open shortfall lines (full-month-grant model); [] under the legacy flag. */
  cycles: PartialCycle[];
  lastPaymentDate: string | null;
  /** Why this row is on the Attention list (absent on Finance records). */
  attentionReason?: "COVERAGE" | "BALANCE";
  /** The single manager-facing status (time + money merged): OVERDUE / DUE_TODAY / PARTIAL / EXPIRING_SOON / PAID_UP. */
  displayStatus: string;
  source: "coverage";
};

type CoverageStore = {
  students: unknown[] | null;
  coverageMap: Map<string, Classification>;
  loading: boolean;
  /** Non-null when the coverage fetch failed (after retries) — show a banner, not silent zeros. */
  error: string | null;
  refresh: () => void;
};

const CoverageCtx = createContext<CoverageStore | null>(null);

export function CoverageProvider({ children }: { children: ReactNode }) {
  const store = useCoverageStore(isConfigured) as unknown as CoverageStore;
  return <CoverageCtx.Provider value={store}>{children}</CoverageCtx.Provider>;
}

function useCoverageStoreCtx(): CoverageStore {
  const v = useContext(CoverageCtx);
  if (!v) {
    throw new Error("usePortfolioCoverage/usePortfolioAttention must be used within <CoverageProvider>");
  }
  return v;
}

/** The shared coverage map (id → classifyStudent result), as before. */
export function usePortfolioCoverage() {
  return useCoverageStoreCtx();
}

/**
 * Coverage-derived attention — the SINGLE source of truth for "who needs
 * follow-up", reusing the same engine services the legacy dashboard uses
 * (buildAttentionList / countAttentionByProperty). A tenant needs attention when
 * coverage is OVERDUE / DUE_TODAY / EXPIRING_SOON. Returns the list (sorted by
 * outstanding, desc), the per-property counts, the total count, the total
 * coverage outstanding, and the whole-portfolio status counts for the KPI strip.
 */
export function usePortfolioAttention() {
  const { students, loading } = useCoverageStoreCtx();

  return useMemo(() => {
    // Engine rows are untyped (.js) — treat as any[] at this single boundary.
    const list = (students ?? []) as unknown[] as Array<Record<string, unknown>>;
    const rows = buildAttentionList(list) as AttentionRow[];
    // Biggest balance first (the collect-this number); lateness breaks ties.
    rows.sort((a, b) => b.balanceDue - a.balanceDue || b.outstanding - a.outstanding);

    const byProperty = countAttentionByProperty(rows) as Record<string, number>;
    const totalOutstanding = rows.reduce((a, r) => a + r.outstanding, 0);
    // Outstanding spans the WHOLE portfolio and PARTITIONS cleanly so the numbers
    // reconcile: every owing tenant is either OVERDUE (coverage lapsed) or a
    // covered partial. Money and counts both add up — Outstanding = overdue +
    // partial, and owing = overdueCount + partialCount (no overlap, no double count).
    const financeRows = buildFinanceRecords(list) as AttentionRow[];
    const owingRows = financeRows.filter((r) => r.balanceDue > 0);
    const overdueOwing = owingRows.filter((r) => r.displayStatus === "OVERDUE");
    const partialOwing = owingRows.filter((r) => r.displayStatus !== "OVERDUE");
    const overdueTotal = Math.round(overdueOwing.reduce((a, r) => a + r.balanceDue, 0) * 100) / 100;
    const partialTotal = Math.round(partialOwing.reduce((a, r) => a + r.balanceDue, 0) * 100) / 100;
    const totalBalanceDue = Math.round((overdueTotal + partialTotal) * 100) / 100;
    const owingCount = owingRows.length;
    const overdueCount = overdueOwing.length;
    const partialCount = partialOwing.length;

    const statusCounts: Record<CoverageStatus, number> & { total: number } = {
      CURRENT: 0, EXPIRING_SOON: 0, DUE_TODAY: 0, OVERDUE: 0, EXCLUDED: 0, total: 0,
    };
    for (const s of list) {
      const c = classifyStudent(s as Parameters<typeof classifyStudent>[0]) as Classification;
      if (c.excludeFromMetrics) continue;
      statusCounts.total += 1;
      const st = c.status as CoverageStatus;
      if (statusCounts[st] !== undefined) statusCounts[st] += 1;
    }

    return {
      rows,
      byProperty,
      count: rows.length,
      totalOutstanding,
      totalBalanceDue,
      owingCount,
      overdueTotal,
      partialTotal,
      overdueCount,
      partialCount,
      statusCounts,
      ready: Array.isArray(students),
      loading,
    };
  }, [students, loading]);
}

/**
 * ONE tenant's coverage row (status, outstanding, balanceDue, paidUntil) from the
 * shared store — for the profile drawer and the record-payment sheet, so the
 * balance they show is byte-identical to the Attention/Finance lists.
 */
export function useTenantCoverageRow(id: string | null | undefined): AttentionRow | null {
  const { students } = useCoverageStoreCtx();
  return useMemo(() => {
    if (!id || !Array.isArray(students)) return null;
    const s = (students as Array<Record<string, unknown>>).find((x) => x.id === id);
    return s ? (buildCoverageRow(s) as AttentionRow | null) : null;
  }, [id, students]);
}

/**
 * The RAW coverage record for one tenant (coverage_start/end, daily_rate,
 * rooms.rent_per_bed, payments[]) — what the settlement helpers need to preview
 * outcomes. Distinct from useTenantCoverageRow, which returns the derived row.
 */
export function useRawCoverageStudent(id: string | null | undefined): Record<string, unknown> | null {
  const { students } = useCoverageStoreCtx();
  return useMemo(() => {
    if (!id || !Array.isArray(students)) return null;
    return (students as Array<Record<string, unknown>>).find((x) => x.id === id) ?? null;
  }, [id, students]);
}

/**
 * Every ACTIVE tenant as a coverage record (status / outstanding / days / coverage
 * end), via the same engine builder the legacy Finances page uses. The Finance
 * screen filters and sorts these itself, so its status chips and amounts can never
 * disagree with the dashboard.
 */
export function usePortfolioFinance() {
  const { students, loading } = useCoverageStoreCtx();
  return useMemo(() => {
    const list = (students ?? []) as unknown[] as Array<Record<string, unknown>>;
    const records = buildFinanceRecords(list) as AttentionRow[];
    return { records, ready: Array.isArray(students), loading };
  }, [students, loading]);
}
