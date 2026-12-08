import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildTenantRecordPdf, downloadTenantRecordPdf, tenantRecordPdfFilename, roomLabel } from "./tenantRecordPdf";
import type { TenantRecord } from "@/services/tenantRecord";
import { BUSINESS_NAME } from "./brand";

const base: TenantRecord = {
  generatedAt: "2026-11-07T10:00:00.000Z",
  generatedBy: "trevisdaradi@gmail.com",
  reference: "PN-A1B2C3D4-20261107",
  tenant: {
    id: "a1b2c3d4", name: "Makanaka Mhungu", phone: "+263 77 123 4567", nationalId: "63-2233445 K 63", status: "ACTIVE",
    checkIn: "2026-01-01", checkOut: null, emergencyName: "T. Mhungu", emergencyPhone: "+263 71 987 6543",
    notes: "Pays in instalments; always settles by the 5th.", recordCreated: "2026-01-01T09:12:00Z",
  },
  residence: {
    property: "King Fisher", room: "Room 5", rent: 150,
    stays: [
      { from: "2026-01-01", to: "2026-03-01", property: "King Fisher", room: "Room 2", rent: null, isCurrent: false, viaTransfer: false, reason: null, performedBy: null },
      { from: "2026-03-01", to: null, property: "King Fisher", room: "Room 5", rent: 150, isCurrent: true, viaTransfer: true, reason: "Moved to a quieter room", performedBy: "Trevis" },
    ],
  },
  transfers: [{ date: "2026-03-01", from: "King Fisher · Room 2", to: "King Fisher · Room 5", reason: "Moved to a quieter room", performedBy: "Trevis" }],
  coverage: {
    displayStatus: "Overdue", paidUntil: "2026-07-23", daysRemaining: 0, daysOverdue: 2, balanceDue: 10,
    noCoverage: false, totalDaysBought: 90, coverageEnd: "2026-07-23",
    partials: [{ rangeLabel: "24 Jun → 13 Jul 2026", rent: 150, applied: 100, shortfall: 50 }],
  },
  chains: [
    { isCurrent: false, start: "2026-01-01", end: "2026-01-30", days: 30, startLabel: "1 Jan", endLabel: "30 Jan",
      steps: [{ amount: 150, date: "2026-01-01", dateLabel: "1 Jan", days: 30, start: "2026-01-01", end: "2026-01-30", endLabel: "30 Jan", isEarly: false, prepaidDaysPreserved: 0, line: "" }] },
    { isCurrent: true, start: "2026-05-25", end: "2026-07-23", days: 60, startLabel: "25 May", endLabel: "23 Jul",
      steps: [
        { amount: 150, date: "2026-05-25", dateLabel: "25 May", days: 30, start: "2026-05-25", end: "2026-06-23", endLabel: "23 Jun", isEarly: false, prepaidDaysPreserved: 0, line: "" },
        { amount: 100, date: "2026-06-01", dateLabel: "1 Jun", days: 20, start: "2026-06-24", end: "2026-07-13", endLabel: "13 Jul", isEarly: true, prepaidDaysPreserved: 0, line: "" },
        { amount: 50, date: "2026-06-04", dateLabel: "4 Jun", days: 10, start: "2026-07-14", end: "2026-07-23", endLabel: "23 Jul", isEarly: true, prepaidDaysPreserved: 0, line: "" },
      ] },
  ],
  payments: [
    { id: "p1", date: "2026-01-01", amount: 150, method: "Cash", receipt: "R-0041", notes: null, coverStart: "2026-01-01", coverEnd: "2026-01-30", coverDays: 30 },
    { id: "p2", date: "2026-05-25", amount: 150, method: "EcoCash", receipt: null, notes: null, coverStart: "2026-05-25", coverEnd: "2026-06-23", coverDays: 30 },
    { id: "p3", date: "2026-06-01", amount: 100, method: "Cash", receipt: "R-0102", notes: "First instalment", coverStart: "2026-06-24", coverEnd: "2026-07-13", coverDays: 20 },
    { id: "p4", date: "2026-06-04", amount: 50, method: "Cash", receipt: "R-0107", notes: "Balance of June", coverStart: null, coverEnd: null, coverDays: null },
  ],
  totals: { count: 4, amount: 450, firstPayment: "2026-01-01", lastPayment: "2026-06-04" },
};

describe("buildTenantRecordPdf — a real PDF file, not a print dialog", () => {
  it("produces a valid PDF with the record's text in it", () => {
    const doc = buildTenantRecordPdf(base);
    const bytes = new Uint8Array(doc.output("arraybuffer"));
    const raw = new TextDecoder("latin1").decode(bytes);
    expect(raw.slice(0, 5)).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(2000);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    // Document metadata (uncompressed) carries the business and the tenant.
    expect(raw).toContain(BUSINESS_NAME);
    expect(raw).toContain("Makanaka Mhungu");
  });

  it("copes with an empty record (vacated, never paid, no transfers)", () => {
    const empty: TenantRecord = {
      ...base,
      tenant: { ...base.tenant, status: "VACATED", checkOut: "2026-09-01", notes: null, emergencyName: null, emergencyPhone: null },
      residence: { ...base.residence, stays: [{ from: "2026-01-01", to: "2026-09-01", property: "King Fisher", room: "Room 5", rent: null, isCurrent: false, viaTransfer: false, reason: null, performedBy: null }] },
      transfers: [], chains: [], payments: [],
      coverage: { ...base.coverage, partials: [], balanceDue: 0, paidUntil: null, noCoverage: true, totalDaysBought: 0 },
      totals: { count: 0, amount: 0, firstPayment: null, lastPayment: null },
    };
    const doc = buildTenantRecordPdf(empty);
    expect(doc.getNumberOfPages()).toBe(1);
  });

  it("paginates a long ledger and numbers every page", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      id: `p${i}`, date: `2024-${String((i % 12) + 1).padStart(2, "0")}-01`, amount: 110, method: "Cash", receipt: null, notes: null,
      coverStart: "2024-01-01", coverEnd: "2024-01-30", coverDays: 30,
    }));
    const doc = buildTenantRecordPdf({ ...base, payments: many, totals: { count: 60, amount: 6600, firstPayment: "2024-01-01", lastPayment: "2024-12-01" } });
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
  });

  it("names the file after the tenant and the date, as .pdf", () => {
    expect(tenantRecordPdfFilename(base)).toBe("Makanaka_Mhungu_record_2026-11-07.pdf");
    expect(roomLabel("9")).toBe("Room 9");
    expect(roomLabel("Room 9")).toBe("Room 9");
  });
});

describe("downloadTenantRecordPdf — same mechanics as the CSV reports", () => {
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:record.pdf");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    vi.restoreAllMocks();
  });

  it("clicks an <a download> pointing at the PDF blob and returns the filename", () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const name = downloadTenantRecordPdf(base);
    expect(name).toBe("Makanaka_Mhungu_record_2026-11-07.pdf");
    expect(click).toHaveBeenCalledTimes(1);
    const blob = (URL.createObjectURL as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][0] as Blob;
    expect(blob.type).toBe("application/pdf");
  });
});
