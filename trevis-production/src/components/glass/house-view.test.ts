import { describe, it, expect } from "vitest";
import { buildHouseView } from "./house-view";
import type { AttentionRow } from "@/components/propnest/coverage-context";
import type { LedgerEntry, PortfolioRow, PortfolioTotals } from "@/components/propnest/use-portfolio";

const TODAY = new Date(2026, 11, 8); // 8 December 2026

const house = (id: string, name: string, over: Partial<PortfolioRow> = {}): PortfolioRow => ({
  id, name, location: "", color: "#000", collected: 0, collectedFormer: 0, collectionRate: 0, expected: 0,
  students: 0, totalBeds: 0, vacantBeds: 0, formerTenants: [], overdue: [], rooms: [], ...over,
});

const pay = (id: string, propertyId: string | null, date: string, amount: number, former = false): LedgerEntry => ({
  id, amount, date, studentId: `s-${id}`, studentName: `Tenant ${id}`, property: propertyId ?? "Removed room",
  propertyId, room: "1", former,
});

const record = (id: string, property: string, coverageStatus: string, balanceDue = 0): AttentionRow =>
  ({ id, name: id, property, coverageStatus, balanceDue } as unknown as AttentionRow);

const properties = [
  house("a", "Maple Court", { expected: 500, collectionRate: 40, students: 3, totalBeds: 4, vacantBeds: 1 }),
  house("b", "Birchgate", { expected: 300, collectionRate: 100, students: 2, totalBeds: 2, vacantBeds: 0 }),
];
const totals: PortfolioTotals = {
  collected: 560, collectedFormer: 60, expected: 800, outstanding: 300, collectionRate: 63,
  occupancyRate: 83, occupiedBeds: 5, totalBeds: 6, activeStudents: 5, overCapacity: 0,
};
const ledger = [
  pay("1", "a", "2026-12-02", 200),
  pay("2", "b", "2026-12-05", 300),
  pay("3", "a", "2026-11-20", 150, true),
  pay("4", null, "2026-12-01", 60, true),   // tenant whose room was removed
  pay("5", "a", "2027-03-01", 999),         // typed with the wrong year
  pay("6", "b", "2025-11-30", 40),          // older than the twelve months shown
];
const records = [
  record("t1", "Maple Court", "CURRENT"),
  record("t2", "Maple Court", "OVERDUE", 45.5),
  record("t3", "Maple Court", "EXPIRING_SOON", 10),
  record("t4", "Birchgate", "CURRENT"),
  record("t5", "Birchgate", "DUE_TODAY"),
];
const attention = {
  rows: [records[1], records[2], records[4]],
  statusCounts: { total: 5, CURRENT: 2, EXPIRING_SOON: 1, DUE_TODAY: 1, OVERDUE: 1 },
  totalBalanceDue: 55.5,
  owingCount: 2,
};
const view = (houseId: string | null) =>
  buildHouseView({ houseId, properties, totals, ledger, attention, records, today: TODAY });

describe("buildHouseView — whole portfolio", () => {
  const all = view(null);

  it("passes the engine's portfolio figures through untouched", () => {
    expect(all.scopeName).toBe("All houses");
    expect(all.expected).toBe(800);
    expect(all.collectionRate).toBe(63);
    expect(all.statusCounts).toBe(attention.statusCounts);
    expect(all.outstanding).toBe(55.5);
    expect(all.owingCount).toBe(2);
    expect(all.attentionRows).toBe(attention.rows);
  });

  it("gives twelve months ending with this month, each with its payments", () => {
    expect(all.months).toHaveLength(12);
    expect(all.months[0].key).toBe("2026-01");
    const dec = all.months[11];
    expect(dec).toMatchObject({ key: "2026-12", label: "Dec", title: "December 2026", collected: 560, payments: 3, former: 60 });
    expect(all.months[10]).toMatchObject({ key: "2026-11", collected: 150, payments: 1, former: 150 });
  });

  it("lists the latest payments up to today, never a future-dated one", () => {
    expect(all.recentPayments.map((p) => p.id)).toEqual(["2", "1", "4", "3", "6"]);
  });
});

describe("buildHouseView — one house", () => {
  const maple = view("a");
  const birch = view("b");

  it("narrows money to payments made at that house", () => {
    expect(maple.scopeName).toBe("Maple Court");
    expect(maple.months[11]).toMatchObject({ collected: 200, payments: 1, former: 0 });
    expect(birch.months[11]).toMatchObject({ collected: 300, payments: 1 });
    expect(maple.recentPayments.map((p) => p.id)).toEqual(["1", "3"]);
  });

  it("takes rent due, beds and tenants from the house itself", () => {
    expect(maple).toMatchObject({ expected: 500, collectionRate: 40, occupiedBeds: 3, totalBeds: 4, occupancyRate: 75, activeTenants: 3 });
    expect(birch).toMatchObject({ occupiedBeds: 2, totalBeds: 2, occupancyRate: 100 });
  });

  it("counts each tenant once, so the houses add up to the portfolio", () => {
    expect(maple.statusCounts).toEqual({ total: 3, CURRENT: 1, EXPIRING_SOON: 1, DUE_TODAY: 0, OVERDUE: 1 });
    expect(birch.statusCounts).toEqual({ total: 2, CURRENT: 1, EXPIRING_SOON: 0, DUE_TODAY: 1, OVERDUE: 0 });
    for (const key of ["total", "CURRENT", "EXPIRING_SOON", "DUE_TODAY", "OVERDUE"] as const) {
      expect(maple.statusCounts[key] + birch.statusCounts[key]).toBe(attention.statusCounts[key]);
    }
    expect(maple.outstanding + birch.outstanding).toBe(attention.totalBalanceDue);
    expect(maple.owingCount + birch.owingCount).toBe(attention.owingCount);
  });

  it("keeps only that house's tenants on the follow-up list", () => {
    expect(maple.attentionRows.map((r) => r.id)).toEqual(["t2", "t3"]);
    expect(birch.attentionRows.map((r) => r.id)).toEqual(["t5"]);
  });

  it("falls back to the whole portfolio for a house that no longer exists", () => {
    expect(view("gone").scopeName).toBe("All houses");
  });
});
