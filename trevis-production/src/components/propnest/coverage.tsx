import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { money } from "./fmt";

type CoverageStatus = "CURRENT" | "EXPIRING_SOON" | "DUE_TODAY" | "OVERDUE" | "EXCLUDED";

// Permissive on input — the engine returns a string and we map unknown values
// to EXCLUDED. Tightening the union would force every callsite to cast.
type Coverage = {
  status: string;
  daysRemaining?: number | null;
  daysOverdue?: number | null;
  coverageEnd?: string | null;
};

function normalize(status: string): CoverageStatus {
  return (["CURRENT", "EXPIRING_SOON", "DUE_TODAY", "OVERDUE", "EXCLUDED"] as const).includes(status as CoverageStatus)
    ? (status as CoverageStatus)
    : "EXCLUDED";
}

const LABEL: Record<CoverageStatus, string> = {
  CURRENT: "Current",
  EXPIRING_SOON: "Expiring soon",
  DUE_TODAY: "Due today",
  OVERDUE: "Overdue",
  EXCLUDED: "Inactive",
};

const VARIANT: Record<CoverageStatus, "default" | "secondary" | "destructive" | "outline"> = {
  CURRENT: "secondary",
  EXPIRING_SOON: "secondary",
  DUE_TODAY: "destructive",
  OVERDUE: "destructive",
  EXCLUDED: "outline",
};

const BAR_TONE: Record<CoverageStatus, string> = {
  CURRENT: "bg-emerald-500",
  EXPIRING_SOON: "bg-amber-500",
  DUE_TODAY: "bg-orange-500",
  OVERDUE: "bg-red-500",
  EXCLUDED: "bg-muted-foreground/30",
};

export function CoverageStatusBadge({ coverage }: { coverage?: Coverage | null }) {
  const status = normalize(coverage?.status ?? "EXCLUDED");
  return <Badge variant={VARIANT[status]}>{LABEL[status]}</Badge>;
}

/**
 * A 30-day battery showing coverage runway. Mirrors legacy CoverageBar but
 * styled with Tailwind so it sits naturally in the new shell.
 */
export function CoverageRunwayBar({ coverage, className }: { coverage?: Coverage | null; className?: string }) {
  if (!coverage) return null;
  const status = normalize(coverage.status);
  if (status === "EXCLUDED") return null;
  const CAP = 30;
  const days = coverage.daysRemaining ?? 0;
  const overdue = status === "OVERDUE";
  const pct = overdue ? 12 : Math.max(6, Math.min(100, Math.round((days / CAP) * 100)));
  const title = overdue
    ? `${coverage.daysOverdue ?? Math.abs(days)} days overdue`
    : `${days} days of coverage remaining`;

  return (
    <div title={title} className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div
        className={cn("h-full rounded-full transition-[width]", BAR_TONE[status])}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/* ── Display status (time + money merged — see DISPLAY_STATUS vocabulary) ── */

type DisplayStatus = "OVERDUE" | "DUE_TODAY" | "PARTIAL" | "EXPIRING_SOON" | "PAID_UP";

/** Row slice needed to render the unified status + its explanation. */
export type DisplayStatusRow = {
  displayStatus: string;
  balanceDue: number;
  balanceDays: number;
  paidUntil: string | null;
  monthEnd: string | null;
  noCoverage: boolean;
  daysRemaining: number | null;
  daysOverdue: number | null;
  overdueAmount?: number;
  partialShortDays?: number;
  partialShortAmount?: number;
  cyclePaid?: number;
  roomRent?: number;
  lastPaymentDate?: string | null;
};

const DISPLAY_LABEL: Record<DisplayStatus, string> = {
  OVERDUE: "Overdue",
  DUE_TODAY: "Due today",
  PARTIAL: "Partial",
  EXPIRING_SOON: "Expiring soon",
  PAID_UP: "Paid up",
};

const DISPLAY_TONE: Record<DisplayStatus, string> = {
  OVERDUE: "bg-rose-600 text-white dark:bg-rose-600",
  DUE_TODAY: "bg-orange-500 text-white dark:bg-orange-500",
  PARTIAL: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  EXPIRING_SOON: "bg-muted text-muted-foreground",
  PAID_UP: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
};

export function DisplayStatusBadge({ row }: { row?: DisplayStatusRow | null }) {
  if (!row) return <Badge variant="outline">Inactive</Badge>;
  const s = (row.displayStatus in DISPLAY_LABEL ? row.displayStatus : "PAID_UP") as DisplayStatus;
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold", DISPLAY_TONE[s])}>
      {DISPLAY_LABEL[s]}
    </span>
  );
}

/** Short date for sublabels (e.g. "27 Jul"). */
function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}


/**
 * One plain-language line explaining the unified status. The anchor is the
 * MONTH WINDOW: a rent month starts when the student pays (or when the last
 * one ends) and its end day is fixed from that moment — payments only move
 * "paid until" toward it. Showing both dates lets partials, overdues and
 * balances all read against the same visible window, so time and money never
 * contradict.
 */
export function displaySubLabel(row?: DisplayStatusRow | null): string {
  if (!row) return "Not active";
  if (row.noCoverage) {
    return row.balanceDays > 0
      ? `No payments yet · ${row.balanceDays} day${row.balanceDays === 1 ? "" : "s"} owed`
      : "No payments yet";
  }
  const until = row.paidUntil ? `paid until ${shortDate(row.paidUntil)}` : "";
  switch (row.displayStatus) {
    case "OVERDUE": {
      // Owner preference: just "N days overdue" — no dates, no partial/full lead.
      const d = row.daysOverdue ?? 0;
      return `${d} day${d === 1 ? "" : "s"} overdue`;
    }
    case "DUE_TODAY":
      return "Due today";
    case "PARTIAL": {
      // Owner preference: just days-left + amount-short, no "paid until" date.
      const shortAmt = row.partialShortAmount ?? 0;
      const left = row.daysRemaining ?? 0;
      return `${left} day${left === 1 ? "" : "s"} left${shortAmt > 0 ? ` · ${money(shortAmt)} short` : ""}`;
    }
    case "EXPIRING_SOON": {
      const d = row.daysRemaining ?? 0;
      return `${until} · ${d} day${d === 1 ? "" : "s"} left`;
    }
    default:
      return until || "Fully paid";
  }
}

/**
 * One short line under a balance amount saying WHAT the money is — in the
 * plainest possible English, shared by every balance cell (Finance, Tenants,
 * Attention). Null when nothing is owed.
 */
export function balanceNote(row?: (DisplayStatusRow & { dailyRate?: number }) | null): string | null {
  if (!row || row.balanceDue <= 0) return null;
  // Show whichever component(s) apply so the number is never a mystery: overdue
  // grows daily; a partial says how much of the rent is paid; both → the split.
  if (row.noCoverage) return "no payments yet";
  const overdue = row.overdueAmount ?? 0;
  const partial = row.partialShortAmount ?? 0;
  const rate = Number(row.dailyRate) || 0;
  // When a tenant owes BOTH, show the split so the total is never a mystery — it
  // says exactly how the balance accumulated ("$48 overdue + $60 partial").
  if (overdue > 0 && partial > 0) return `${money(overdue)} overdue + ${money(partial)} partial`;
  if (overdue > 0) return rate > 0 ? `$${rate}/day` : "overdue";
  return `${money(partial)} short`;
}

export function coverageSubLabel(coverage?: Coverage | null): string {
  if (!coverage) return "";
  const status = normalize(coverage.status);
  if (status === "EXCLUDED") return "Not active";
  if (status === "OVERDUE") {
    const d = coverage.daysOverdue ?? Math.abs(coverage.daysRemaining ?? 0);
    return `${d} day${d === 1 ? "" : "s"} overdue`;
  }
  if (status === "DUE_TODAY") return "Due today";
  const d = coverage.daysRemaining ?? 0;
  return `${d} day${d === 1 ? "" : "s"} remaining`;
}
