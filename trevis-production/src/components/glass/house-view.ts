// Engine modules — consumed without modification. Every figure on the glass
// dashboard is one the engine already produces; this file only narrows them to
// the house the manager picked.
import { monthlyTotals } from "@/services/incomeLedger.js";
import type { AttentionRow } from "@/components/propnest/coverage-context";
import type { LedgerEntry, PortfolioRow, PortfolioTotals } from "@/components/propnest/use-portfolio";

export type StatusCounts = {
  total: number;
  CURRENT: number;
  EXPIRING_SOON: number;
  DUE_TODAY: number;
  OVERDUE: number;
};

export type MonthTotal = {
  /** 2026-08 */
  key: string;
  /** Aug */
  label: string;
  /** August 2026 */
  title: string;
  collected: number;
  payments: number;
  /** The part of `collected` paid by tenants who have since left. */
  former: number;
};

export type HouseView = {
  /** The house in view, or null for the whole portfolio. */
  house: PortfolioRow | null;
  scopeName: string;
  months: MonthTotal[];
  /** This month's rent position — what current tenants owe and have paid. */
  expected: number;
  collectionRate: number;
  occupiedBeds: number;
  totalBeds: number;
  occupancyRate: number;
  activeTenants: number;
  statusCounts: StatusCounts;
  outstanding: number;
  owingCount: number;
  attentionRows: AttentionRow[];
  recentPayments: LedgerEntry[];
};

type Inputs = {
  houseId: string | null;
  properties: PortfolioRow[];
  totals: PortfolioTotals;
  ledger: LedgerEntry[];
  /** Portfolio-wide figures from usePortfolioAttention(). */
  attention: {
    rows: AttentionRow[];
    statusCounts: StatusCounts;
    totalBalanceDue: number;
    owingCount: number;
  };
  /** Every active tenant's coverage record, from usePortfolioFinance(). */
  records: AttentionRow[];
  today?: Date;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function monthTitle(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

export function buildHouseView({
  houseId, properties, totals, ledger, attention, records, today = new Date(),
}: Inputs): HouseView {
  const house = houseId ? properties.find((p) => p.id === houseId) ?? null : null;
  const scoped = house ? ledger.filter((e) => e.propertyId === house.id) : ledger;

  const perMonth = new Map<string, { payments: number; former: number }>();
  for (const e of scoped) {
    const key = e.date.slice(0, 7);
    const m = perMonth.get(key) ?? { payments: 0, former: 0 };
    m.payments += 1;
    if (e.former) m.former += e.amount;
    perMonth.set(key, m);
  }
  const months: MonthTotal[] = (monthlyTotals(scoped, today) as Array<{ key: string; label: string; collected: number }>)
    .map((m) => ({
      ...m,
      title: monthTitle(m.key),
      payments: perMonth.get(m.key)?.payments ?? 0,
      former: perMonth.get(m.key)?.former ?? 0,
    }));

  // "Recent" means received up to today. Entries dated in the future are typing
  // slips; Reports lists them for correction, they don't belong in a feed.
  const todayKey = localDay(today);
  const recentPayments = scoped
    .filter((e) => e.date.slice(0, 10) <= todayKey)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);

  if (!house) {
    return {
      house: null,
      scopeName: "All houses",
      months,
      expected: totals.expected,
      collectionRate: totals.collectionRate,
      occupiedBeds: totals.occupiedBeds,
      totalBeds: totals.totalBeds,
      occupancyRate: totals.occupancyRate,
      activeTenants: totals.activeStudents,
      statusCounts: attention.statusCounts,
      outstanding: attention.totalBalanceDue,
      owingCount: attention.owingCount,
      attentionRows: attention.rows,
      recentPayments,
    };
  }

  const mine = records.filter((r) => r.property === house.name);
  const statusCounts: StatusCounts = { total: 0, CURRENT: 0, EXPIRING_SOON: 0, DUE_TODAY: 0, OVERDUE: 0 };
  for (const r of mine) {
    const s = r.coverageStatus as keyof Omit<StatusCounts, "total">;
    if (statusCounts[s] === undefined) continue;
    statusCounts[s] += 1;
    statusCounts.total += 1;
  }
  const owing = mine.filter((r) => r.balanceDue > 0);
  const occupiedBeds = house.totalBeds - house.vacantBeds;

  return {
    house,
    scopeName: house.name,
    months,
    expected: house.expected,
    collectionRate: house.collectionRate,
    occupiedBeds,
    totalBeds: house.totalBeds,
    occupancyRate: house.totalBeds > 0 ? Math.round((occupiedBeds / house.totalBeds) * 100) : 0,
    activeTenants: house.students,
    statusCounts,
    outstanding: round2(owing.reduce((sum, r) => sum + r.balanceDue, 0)),
    owingCount: owing.length,
    attentionRows: attention.rows.filter((r) => r.property === house.name),
    recentPayments,
  };
}
