/**
 * Builds the "Tenant record & statement of account" as a real PDF file and
 * downloads it — the same way the CSV reports download. No print dialog, no
 * pop-up tab, so it behaves identically on Android, iPhone/iPad and desktop.
 *
 * The layout mirrors tenantRecordHtml.ts (the format the owner approved):
 * letterhead → details → residence history → transfers → account tiles →
 * open partials → coverage chains → payment ledger → declaration → signatures.
 *
 * jsPDF + autoTable are loaded lazily by the caller (dynamic import) so the
 * main bundle does not carry them.
 */
import { jsPDF } from "jspdf";
import autoTable, { type RowInput, type Styles } from "jspdf-autotable";
import type { TenantRecord } from "@/services/tenantRecord";
import { money, formatDate } from "@/components/propnest/fmt";
import { BRAND_NAME, BUSINESS_NAME } from "./brand";
import { ACTIVE_LABELS } from "./vertical-labels";
import { slug } from "./csv";

const OCCUPANT = ACTIVE_LABELS.occupant;

// A4 portrait, millimetres.
const PAGE_W = 210;
const PAGE_H = 297;
const M = 14;                 // margin
const W = PAGE_W - 2 * M;     // content width
const FOOT = 10;              // reserved for the page footer

const INK = 17;               // #111
const GREY = 85;              // #555
const LIGHT = 227;            // #e3e3e3
const HEAD_FILL: [number, number, number] = [244, 244, 244];
const CHAIN_FILL: [number, number, number] = [238, 246, 240];
const CHAIN_INK: [number, number, number] = [30, 77, 43];
const RED: [number, number, number] = [176, 0, 32];

/** jsPDF's built-in fonts are WinAnsi: no "→". Use an en dash instead. */
const t = (v: unknown) => (v === null || v === undefined ? "" : String(v)).replace(/→/g, "–").replace(/\s+/g, " ").trim();
const d = (iso: string | null | undefined) => (iso ? formatDate(iso) : "—");
const dash = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : t(v));

function stamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

export function roomLabel(room: string): string {
  const r = String(room ?? "").trim();
  return /^room\b/i.test(r) ? r : `Room ${r}`;
}

export function tenantRecordPdfFilename(rec: TenantRecord): string {
  return `${slug(rec.tenant.name) || "tenant"}_record_${rec.generatedAt.slice(0, 10)}.pdf`;
}

/** Small cursor-based layout helper around one jsPDF document. */
class Page {
  y = M;
  constructor(public doc: jsPDF) {}

  /** Start a new page if `h` mm will not fit above the footer. */
  ensure(h: number) {
    if (this.y + h > PAGE_H - M - FOOT) {
      this.doc.addPage();
      this.y = M;
    }
  }

  font(size: number, style: "normal" | "bold" | "italic" = "normal", color: number | [number, number, number] = INK) {
    this.doc.setFont("helvetica", style);
    this.doc.setFontSize(size);
    if (Array.isArray(color)) this.doc.setTextColor(color[0], color[1], color[2]);
    else this.doc.setTextColor(color);
  }

  line(x1: number, y: number, x2: number, width = 0.2, color = LIGHT) {
    this.doc.setDrawColor(color);
    this.doc.setLineWidth(width);
    this.doc.line(x1, y, x2, y);
  }

  heading(text: string) {
    this.ensure(14);
    this.y += 6;
    this.font(11, "bold");
    this.doc.text(text, M, this.y);
    this.y += 1.8;
    this.line(M, this.y, M + W, 0.25, 204);
    this.y += 5;
  }

  subheading(text: string) {
    this.ensure(10);
    this.y += 3;
    this.font(9.5, "bold");
    this.doc.text(text, M, this.y);
    this.y += 4.5;
  }

  paragraph(text: string, size = 7.5, color: number | [number, number, number] = GREY) {
    this.font(size, "normal", color);
    const lines = this.doc.splitTextToSize(t(text), W) as string[];
    const lh = size * 0.42;
    this.ensure(lines.length * lh);
    this.doc.text(lines, M, this.y);
    this.y += lines.length * lh + 1;
  }

  table(opts: {
    head?: RowInput[]; body: RowInput[]; foot?: RowInput[];
    columnStyles?: Record<string, Partial<Styles>>;
    headFill?: [number, number, number]; headInk?: number | [number, number, number];
    headUpper?: boolean;
  }) {
    this.ensure(16);
    autoTable(this.doc, {
      startY: this.y,
      margin: { left: M, right: M, bottom: M + FOOT },
      theme: "plain",
      tableWidth: W,
      styles: { font: "helvetica", fontSize: 8.5, textColor: INK, cellPadding: { top: 1.6, bottom: 1.6, left: 1.5, right: 1.5 }, lineColor: LIGHT, lineWidth: { bottom: 0.2 }, overflow: "linebreak", valign: "top" },
      headStyles: { fillColor: opts.headFill ?? HEAD_FILL, textColor: opts.headInk ?? 68, fontSize: opts.headUpper === false ? 8.5 : 7.5, fontStyle: "bold", lineWidth: 0 },
      footStyles: { fillColor: [255, 255, 255], textColor: INK, fontStyle: "bold", fontSize: 9, lineWidth: { top: 0.5 }, lineColor: INK },
      columnStyles: opts.columnStyles ?? {},
      head: opts.head?.map((r) => (Array.isArray(r) && opts.headUpper !== false ? r.map((c) => (typeof c === "string" ? c.toUpperCase() : c)) : r)),
      body: opts.body,
      foot: opts.foot,
      rowPageBreak: "avoid",
      showHead: "everyPage",
      showFoot: "lastPage",
    });
    this.y = (this.doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
  }
}

export function buildTenantRecordPdf(rec: TenantRecord): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  // ASCII-only metadata: jsPDF switches to UTF-16 for any non-Latin1 character,
  // which some PDF viewers then show as garbage in the title bar.
  doc.setProperties({ title: `${t(rec.tenant.name)} - ${OCCUPANT} record`, subject: `${BUSINESS_NAME} - ${OCCUPANT} record and statement of account`, author: BUSINESS_NAME, creator: BRAND_NAME });
  const p = new Page(doc);
  const tn = rec.tenant;
  const c = rec.coverage;

  // ── Letterhead ────────────────────────────────────────────────────────────
  p.font(8, "normal", GREY);
  doc.text(t(`${BUSINESS_NAME}  ·  ${OCCUPANT} RECORD & STATEMENT OF ACCOUNT`).toUpperCase(), M, p.y + 3);

  // Right-hand meta: label (grey) + value (bold), right-aligned.
  const meta: Array<[string, string]> = [["Reference", rec.reference], ["Generated", stamp(rec.generatedAt)]];
  if (rec.generatedBy) meta.push(["By", rec.generatedBy]);
  let my = p.y + 3;
  for (const [label, value] of meta) {
    p.font(8, "bold");
    const vw = doc.getTextWidth(value);
    doc.text(value, M + W, my, { align: "right" });
    p.font(8, "normal", GREY);
    doc.text(label, M + W - vw - 1.5, my, { align: "right" });
    my += 4;
  }

  p.y += 9;
  p.font(16, "bold");
  doc.text(t(tn.name), M, p.y);
  const nameW = doc.getTextWidth(t(tn.name));
  // Status pill
  p.font(7, "bold");
  const pill = tn.status;
  const pw = doc.getTextWidth(pill) + 4;
  doc.setDrawColor(INK);
  doc.setLineWidth(0.3);
  doc.roundedRect(M + nameW + 3, p.y - 3.6, pw, 4.6, 2.3, 2.3, "S");
  doc.text(pill, M + nameW + 5, p.y - 0.3);

  p.y += 5;
  p.font(9, "normal", GREY);
  doc.text(t(`${rec.residence.property} · ${roomLabel(rec.residence.room)}${rec.residence.rent !== null ? ` · ${money(rec.residence.rent)}/mo` : ""}`), M, p.y);
  p.y = Math.max(p.y, my - 2) + 4;
  p.line(M, p.y, M + W, 0.6, INK);
  p.y += 2;

  // ── Details ───────────────────────────────────────────────────────────────
  p.heading(`${OCCUPANT} details`);
  const vacated = tn.status === "VACATED";
  const rows: Array<[string, string]> = [
    ["Full name", t(tn.name)], ["National ID", dash(tn.nationalId)],
    ["Phone", dash(tn.phone)], ["Status", tn.status],
    ["Check-in", d(tn.checkIn)], ["Check-out", vacated ? d(tn.checkOut) : "—"],
    ["Emergency contact", tn.emergencyName ? `${t(tn.emergencyName)}${tn.emergencyPhone ? ` · ${t(tn.emergencyPhone)}` : ""}` : "—"],
    ["Record created", tn.recordCreated ? stamp(tn.recordCreated) : "—"],
  ];
  const colW = (W - 10) / 2;
  const rowH = 6.2;
  for (let i = 0; i < rows.length; i += 2) {
    p.ensure(rowH);
    for (let k = 0; k < 2 && i + k < rows.length; k++) {
      const [label, value] = rows[i + k];
      const x = M + k * (colW + 10);
      p.font(8.5, "normal", GREY);
      doc.text(label, x, p.y + 3.2);
      p.font(8.5, "normal", INK);
      const v = doc.splitTextToSize(value, colW * 0.6) as string[];
      doc.text(v[0] ?? "", x + colW, p.y + 3.2, { align: "right" });
      p.line(x, p.y + rowH - 1, x + colW, 0.15, 221);
    }
    p.y += rowH;
  }
  if (tn.notes) {
    p.y += 1.5;
    p.paragraph(`Notes: ${t(tn.notes)}`, 8, INK);
  }

  // ── Residence history ─────────────────────────────────────────────────────
  p.heading("Residence history");
  p.table({
    head: [["#", "From", "To", "Property", "Room", "Rent", "How"]],
    body: rec.residence.stays.map((s, i) => [
      { content: String(i + 1), styles: { halign: "right" } },
      d(s.from),
      s.to ? d(s.to) : s.isCurrent ? { content: "present", styles: { fontStyle: "italic" } } : "—",
      t(s.property),
      t(s.room),
      s.rent !== null ? `${money(s.rent)}/mo` : "—",
      { content: s.viaTransfer ? `Transfer${s.reason ? ` – ${t(s.reason)}` : ""}` : "Check-in", styles: { textColor: 102 } },
    ]),
    columnStyles: { 0: { cellWidth: 8, halign: "right" }, 1: { cellWidth: 26 }, 2: { cellWidth: 26 }, 4: { cellWidth: 20 }, 5: { cellWidth: 20 } },
  });

  if (rec.transfers.length) {
    p.heading("Transfers on record");
    p.table({
      head: [["Date", "From", "To", "Reason", "Recorded by"]],
      body: rec.transfers.map((x) => [d(x.date), t(x.from), t(x.to), dash(x.reason), dash(x.performedBy)]),
      columnStyles: { 0: { cellWidth: 26 } },
    });
  }

  // ── Account position ──────────────────────────────────────────────────────
  p.heading("Account position");
  const daysLine = c.noCoverage
    ? "No coverage on record"
    : (c.daysOverdue ?? 0) > 0
      ? `${c.daysOverdue} day${c.daysOverdue === 1 ? "" : "s"} overdue`
      : `${c.daysRemaining ?? 0} day${c.daysRemaining === 1 ? "" : "s"} remaining`;
  const tiles: Array<{ l: string; v: string; s: string; neg?: boolean }> = [
    { l: "Balance owed", v: money(c.balanceDue), s: c.displayStatus ?? "", neg: c.balanceDue > 0 },
    { l: "Paid until", v: c.paidUntil ? d(c.paidUntil) : "—", s: daysLine },
    { l: "Paid all-time", v: money(rec.totals.amount), s: `${rec.totals.count} payment${rec.totals.count === 1 ? "" : "s"}` },
    { l: "Days bought", v: String(c.totalDaysBought), s: rec.totals.firstPayment ? `since ${d(rec.totals.firstPayment)}` : "" },
  ];
  const gap = 4;
  const tw = (W - gap * 3) / 4;
  const th = 18;
  p.ensure(th + 4);
  tiles.forEach((tile, i) => {
    const x = M + i * (tw + gap);
    doc.setDrawColor(221);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, p.y, tw, th, 1.8, 1.8, "S");
    p.font(6.5, "normal", GREY);
    doc.text(tile.l.toUpperCase(), x + 3, p.y + 5);
    p.font(12, "bold", tile.neg ? RED : INK);
    doc.text(t(tile.v), x + 3, p.y + 11);
    p.font(7, "normal", GREY);
    doc.text(t(tile.s), x + 3, p.y + 15.5);
  });
  p.y += th + 4;

  if (c.partials.length) {
    p.subheading("Open partial balances");
    p.table({
      head: [["Rent period", "Rent", "Paid into it", "Still owed"]],
      body: c.partials.map((x) => [t(x.rangeLabel), money(x.rent), money(x.applied), { content: money(x.shortfall), styles: { fontStyle: "bold" } }]),
      columnStyles: { 1: { halign: "right", cellWidth: 28 }, 2: { halign: "right", cellWidth: 28 }, 3: { halign: "right", cellWidth: 28 } },
    });
  }

  if (rec.chains.length) {
    p.subheading("How the coverage was built");
    p.paragraph("Each payment buys days of stay at the room's daily rate (rent ÷ 30), stacking from where the previous payment ended.", 7.5);
    for (const ch of rec.chains) {
      const title = `${ch.isCurrent ? "Current coverage" : "Earlier coverage (expired)"} · ${t(ch.startLabel ?? "—")} – ${t(ch.endLabel ?? "—")} · ${ch.days} day${ch.days === 1 ? "" : "s"}`;
      p.table({
        head: [[{ content: title, colSpan: 4 }]],
        headFill: CHAIN_FILL, headInk: CHAIN_INK, headUpper: false,
        body: ch.steps.map((s) => [
          t(s.dateLabel ?? "—"), money(s.amount), `+${s.days}d`,
          `covered to ${t(s.endLabel ?? "—")}${s.isEarly ? "   (paid early)" : ""}`,
        ]),
        columnStyles: { 0: { cellWidth: 40 }, 1: { cellWidth: 26, halign: "right" }, 2: { cellWidth: 20, halign: "right" } },
      });
    }
  }

  // ── Payment history ───────────────────────────────────────────────────────
  p.heading("Payment history");
  if (rec.payments.length) {
    p.table({
      head: [["#", "Date", "Method", "Receipt", "Covers", "Amount", "Notes"]],
      body: rec.payments.map((x, i) => [
        { content: String(i + 1), styles: { halign: "right" } },
        d(x.date), dash(x.method), dash(x.receipt),
        x.coverStart && x.coverEnd
          ? { content: `${d(x.coverStart)} – ${d(x.coverEnd)}${x.coverDays ? ` (${x.coverDays}d)` : ""}`, styles: { fontSize: 7.8 } }
          : { content: "Not recorded", styles: { textColor: 102 } },
        { content: money(x.amount), styles: { fontStyle: "bold", halign: "right" } },
        { content: dash(x.notes), styles: { fontSize: 7.8 } },
      ]),
      foot: [[{ content: `Total paid (${rec.totals.count} payment${rec.totals.count === 1 ? "" : "s"})`, colSpan: 5 }, { content: money(rec.totals.amount), styles: { halign: "right" } }, ""]],
      columnStyles: { 0: { cellWidth: 8, halign: "right" }, 1: { cellWidth: 24 }, 2: { cellWidth: 20 }, 3: { cellWidth: 20 }, 4: { cellWidth: 50 }, 5: { cellWidth: 20, halign: "right" } },
    });
  } else {
    p.paragraph("No payments recorded.", 8.5);
  }

  // ── Declaration + signatures ──────────────────────────────────────────────
  p.ensure(34);
  p.y += 4;
  p.line(M, p.y, M + W, 0.25, 204);
  p.y += 4;
  p.paragraph(
    `This statement was generated by ${BUSINESS_NAME} from its payment and occupancy records in ${BRAND_NAME} as at ${stamp(rec.generatedAt)}. ` +
    `Amounts are the payments recorded against this ${OCCUPANT.toLowerCase()}; coverage dates are computed from those payments and the room's rent at the time of each payment. ` +
    "It is a record of the system's entries and does not by itself certify receipt of funds not listed here.",
    7.5,
  );
  p.ensure(16);
  p.y += 10;
  const half = (W - 20) / 2;
  p.line(M, p.y, M + half, 0.3, INK);
  p.line(M + half + 20, p.y, M + W, 0.3, INK);
  p.font(7.5, "normal", GREY);
  doc.text("Issued by (name & signature)", M, p.y + 3.5);
  doc.text(`Received by ${OCCUPANT.toLowerCase()} (name & signature)`, M + half + 20, p.y + 3.5);

  // ── Footer on every page ──────────────────────────────────────────────────
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    p.font(7, "normal", 136);
    doc.text(t(`${BUSINESS_NAME} · ${tn.name} · ${rec.reference}`), M, PAGE_H - M + 2);
    doc.text(`Page ${i} of ${pages}`, M + W, PAGE_H - M + 2, { align: "right" });
  }
  return doc;
}

/** Build and download the PDF — identical mechanics to downloadCsv(). */
export function downloadTenantRecordPdf(rec: TenantRecord): string {
  const doc = buildTenantRecordPdf(rec);
  const filename = tenantRecordPdfFilename(rec);
  const blob = doc.output("blob");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Give slow mobile browsers time to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return filename;
}
