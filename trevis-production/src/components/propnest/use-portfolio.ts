import { useMemo } from "react";
// Engine modules (brief §3) — JS-typed, consumed without modification.
import { useData } from "@/parts/p1_imports_context.jsx";
import { buildProps } from "@/parts/p2_helpers.jsx";
import { collectLedger, monthlyTotals, receivedInMonth, monthKey } from "@/services/incomeLedger.js";

// Coverage now flows through the shared CoverageProvider (one fetch for the whole
// tree) — re-exported here so existing `import { usePortfolioCoverage } from "./use-portfolio"`
// call-sites keep working unchanged.
export { usePortfolioCoverage, usePortfolioAttention, usePortfolioFinance } from "./coverage-context";

export type PortfolioRow = {
  id: string;
  name: string;
  location: string;
  color: string;
  /** ALL money received this month — current tenants plus tenants who have since left. */
  collected: number;
  /** The part of `collected` that came from tenants who have since left. */
  collectedFormer: number;
  /** 0..100 — what current tenants paid against what current tenants owe. */
  collectionRate: number;
  expected: number;
  students: number;
  totalBeds: number;
  vacantBeds: number;
  /** Tenants who have left (vacated, or their room was removed) — kept for the money they paid. */
  formerTenants: Array<{
    id: string;
    name: string;
    room: string;
    /** The room's monthly rent today (there is no rent history). */
    roomRent?: number;
    dbStatus?: string | null;
    /** Check-in date, or "—" when none is recorded. */
    date?: string;
    checkOut?: string | null;
    payHistory: Array<{ id: string; amount: number; date: string; method?: string; receipt?: string; coverEnd?: string | null }>;
  }>;
  overdue: Array<{
    id: string;
    name: string;
    room: string;
    balance: number;
    paid: number;
    roomRent: number;
    status: string;
  }>;
  rooms: Array<{
    id: string;
    no: string;
    beds: number;
    rent: number;
    students: Array<{
      id: string;
      name: string;
      paid: number;
      balance: number;
      status: string;
      /** Persisted lifecycle status (ACTIVE/VACATED) — use for badges, not `status`. */
      dbStatus?: string | null;
      date: string;
      notes?: string | null;
      phone?: string | null;
      idNumber?: string | null;
      payHistory: Array<{
        id: string;
        amount: number;
        date: string;
        method?: string;
        receipt?: string;
        notes?: string;
        /** Engine-stamped covered period for this payment (the balance trace). */
        coverStart?: string | null;
        coverEnd?: string | null;
        coverDays?: number | null;
      }>;
    }>;
  }>;
};

export type PortfolioTotals = {
  collected: number;       // all money received this month, incl. from tenants who have since left
  collectedFormer: number; // the part of `collected` from tenants who have since left
  expected: number;
  outstanding: number;
  collectionRate: number;  // 0..100 — current tenants' payments vs current tenants' rent
  occupancyRate: number;   // 0..100 (beds can't exceed 100% — over-capacity is tracked separately)
  occupiedBeds: number;    // physical beds in use = min(tenants, capacity), so always <= totalBeds
  totalBeds: number;
  activeStudents: number;  // headcount of active tenants (may exceed totalBeds if a room is over capacity)
  overCapacity: number;    // tenants beyond physical bed capacity (a data-integrity signal)
};

export type FlatTenant = {
  id: string;
  name: string;
  property: string;
  propertyId: string;
  propertyColor: string;
  room: string;
  rent: number;
  paid: number;
  // NOTE: no `balance` here on purpose. The tenant's balance is the engine's
  // balanceOwed (via finance records / useTenantCoverageRow), NEVER the legacy
  // calendar-month rent−paid. Keeping it off this shape stops it being wired
  // back into a screen by accident.
  status: string;
  checkIn: string;
  phone?: string | null;
};

export type MonthlyPoint = {
  key: string;       // 2026-05
  label: string;     // May
  collected: number;
};

export type RecentPayment = {
  id: string;
  studentName: string;
  property: string;
  room: string;
  amount: number;
  date: string;
  method?: string;
};

/** One payment in the income ledger (see services/incomeLedger.js). */
export type LedgerEntry = {
  id: string;
  amount: number;
  date: string;
  method?: string;
  receipt?: string;
  studentId: string;
  studentName: string;
  property: string;
  propertyId: string | null;
  room: string;
  /** True when the tenant has since left (vacated, or their room was removed). */
  former: boolean;
};

/**
 * Adapter — turns the raw `useData()` rows into the shapes the PropNest
 * dashboard tiles want. Keeps engine reads in one place so each tile component
 * stays a pure presenter.
 */
export function usePortfolio() {
  const { properties: rawProps, unallocated, loading } = useData() as unknown as {
    properties: unknown[]; unallocated?: unknown[]; loading: boolean;
  };

  const properties = useMemo<PortfolioRow[]>(
    () => (rawProps.length ? buildProps(rawProps) : []),
    [rawProps],
  );

  // Every payment ever received — including from tenants who have since been
  // vacated or whose room was removed. Money-received figures read THIS, never
  // the current-occupancy tree, so removing a tenant can't change past months.
  const ledger = useMemo<LedgerEntry[]>(
    () => collectLedger(properties, unallocated ?? []) as LedgerEntry[],
    [properties, unallocated],
  );

  const totals = useMemo<PortfolioTotals>(() => {
    let collected = 0, collectedFormer = 0, expected = 0, totalBeds = 0, occupiedBeds = 0, activeStudents = 0;
    for (const p of properties) {
      collected += p.collected;
      collectedFormer += p.collectedFormer;
      expected += p.expected;
      totalBeds += p.totalBeds;
      activeStudents += p.students;
      // Physical beds in use can never exceed a property's capacity; buildProps
      // derives vacantBeds = max(0, capacity - tenants), so occupied = capacity -
      // vacant = min(tenants, capacity). Summing this keeps occupiedBeds <= totalBeds.
      occupiedBeds += p.totalBeds - p.vacantBeds;
    }
    // Tenants whose room row no longer exists belong to no property, but what
    // they paid this month was still received.
    const roomless = receivedInMonth(ledger.filter((e) => e.propertyId === null), monthKey(new Date()));
    collected += roomless;
    collectedFormer += roomless;
    // Rate and outstanding compare like with like: current tenants' payments
    // against current tenants' rent.
    const fromCurrent = collected - collectedFormer;
    return {
      collected, collectedFormer, expected,
      outstanding: Math.max(0, expected - fromCurrent),
      collectionRate: expected > 0 ? Math.round((fromCurrent / expected) * 100) : 0,
      occupancyRate: totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0,
      occupiedBeds, totalBeds, activeStudents,
      overCapacity: Math.max(0, activeStudents - occupiedBeds),
    };
  }, [properties, ledger]);

  const recentPayments = useMemo<RecentPayment[]>(() => {
    return [...ledger]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6)
      .map((e) => ({
        id: e.id, studentName: e.studentName, property: e.property, room: e.room,
        amount: e.amount, date: e.date, method: e.method,
      }));
  }, [ledger]);

  const allTenants = useMemo<FlatTenant[]>(() => {
    const out: FlatTenant[] = [];
    for (const p of properties) {
      for (const r of p.rooms) {
        for (const s of r.students) {
          if (s.status === "VACANT" || s.status === "VACATED") continue;
          out.push({
            id: s.id,
            name: s.name,
            property: p.name,
            propertyId: p.id,
            propertyColor: p.color,
            room: r.no,
            rent: r.rent,
            paid: s.paid,
            status: s.status,
            checkIn: s.date,
          });
        }
      }
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }, [properties]);

  // Received per month, last 12 months ending this month — from the ledger, so
  // a month's figure never changes when a tenant is vacated or a room removed.
  const monthlyTrend = useMemo<MonthlyPoint[]>(() => monthlyTotals(ledger), [ledger]);

  /**
   * Locate a tenant + their property + room in one walk. Returns the full
   * student record (with payHistory) so the profile drawer doesn't need a
   * second fetch.
   */
  const findTenant = (id: string | null) => {
    if (!id) return null;
    for (const p of properties) {
      for (const r of p.rooms) {
        const s = r.students.find((x) => x.id === id);
        if (s) return { tenant: s, property: p, room: r };
      }
    }
    return null;
  };

  return { properties, totals, recentPayments, allTenants, monthlyTrend, ledger, findTenant, loading };
}
