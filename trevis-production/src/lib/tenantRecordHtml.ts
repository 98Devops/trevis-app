/**
 * Renders a TenantRecord model as a self-contained, print-ready HTML document
 * ("Tenant record & statement of account") and hands it to the browser.
 *
 * Why HTML + print instead of a PDF library: zero new dependencies, the
 * browser's "Save as PDF" produces a proper paginated PDF, and the same markup
 * downloads as an .html file when a pop-up blocker stops the print window — so
 * the manager always ends up with a file in hand.
 *
 * Every value from the database passes through esc() — names, notes and
 * receipt numbers are untrusted text.
 */
import type { TenantRecord } from "@/services/tenantRecord";
import { money, formatDate } from "@/components/propnest/fmt";
import { slug } from "./csv";
// One codebase, two deployments: Trevis's build sets VITE_BUSINESS_NAME="Emerald
// Campuses" and VITE_VERTICAL=student, so the paper reads "Emerald Campuses ·
// Student record"; the PropNest demo reads "PropNest · Tenant record". The
// letterhead is the BUSINESS (what a student recognises), the system that
// produced it is named once in the declaration.
import { BRAND_NAME, BUSINESS_NAME } from "./brand";
import { ACTIVE_LABELS } from "./vertical-labels";

const OCCUPANT = ACTIVE_LABELS.occupant;              // "Student" | "Tenant"
const OCCUPANT_LC = OCCUPANT.toLowerCase();

export function esc(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const d = (iso: string | null | undefined) => (iso ? esc(formatDate(iso)) : "—");
const dash = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : esc(v));

function stamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

/** "9" → "Room 9"; "Room 9" stays "Room 9" (room numbers in the DB sometimes carry the word). */
export function roomLabel(room: string): string {
  const r = String(room ?? "").trim();
  return /^room\b/i.test(r) ? r : `Room ${r}`;
}

export function tenantRecordFilename(rec: TenantRecord): string {
  return `${slug(rec.tenant.name) || "tenant"}_record_${rec.generatedAt.slice(0, 10)}.html`;
}

export function renderTenantRecordHtml(rec: TenantRecord): string {
  const t = rec.tenant;
  const c = rec.coverage;
  const vacated = t.status === "VACATED";

  // Every row of a "stack" table carries a phone-only title cell (m-title) and
  // labelled cells (data-label). Desktop and print render the normal table and
  // never show the title cell; a phone hides the header row and shows each row
  // as a title line plus "Label  value" lines. Cells marked d-only are already
  // in the title, cells marked empty have nothing worth a line on a phone.
  const lbl = (label: string, value: string, cls = "", isEmpty = false) =>
    `<td data-label="${label}"${cls || isEmpty ? ` class="${[cls, isEmpty ? "empty" : ""].filter(Boolean).join(" ")}"` : ""}>${value}</td>`;
  const title = (left: string, right = "") =>
    `<td class="m-only m-title"><span>${left}</span>${right ? `<span>${right}</span>` : ""}</td>`;

  const stays = rec.residence.stays.map((s, i) => {
    const to = s.to ? d(s.to) : (s.isCurrent ? "<em>present</em>" : "—");
    return `
    <tr>
      ${title(`${d(s.from)} → ${to}`)}
      <td class="num d-only">${i + 1}</td>
      <td class="d-only">${d(s.from)}</td>
      <td class="d-only">${to}</td>
      ${lbl("Property", esc(s.property))}
      ${lbl("Room", esc(s.room))}
      ${lbl("Rent", s.rent !== null ? esc(money(s.rent)) + "/mo" : "—", "", s.rent === null)}
      ${lbl("How", s.viaTransfer ? "Transfer" + (s.reason ? ` — ${esc(s.reason)}` : "") : "Check-in", "muted")}
    </tr>`;
  }).join("");

  const transfers = rec.transfers.length
    ? `<h2>Transfers on record</h2>
       <table class="stack">
         <thead><tr><th>Date</th><th>From</th><th>To</th><th>Reason</th><th>Recorded by</th></tr></thead>
         <tbody>${rec.transfers.map((x) => `
           <tr>
             ${title(d(x.date))}
             <td class="d-only">${d(x.date)}</td>
             ${lbl("From", esc(x.from))}
             ${lbl("To", esc(x.to))}
             ${lbl("Reason", dash(x.reason), "", !x.reason)}
             ${lbl("Recorded by", dash(x.performedBy), "", !x.performedBy)}
           </tr>`).join("")}
         </tbody>
       </table>`
    : "";

  const partials = c.partials.length
    ? `<h3>Open partial balances</h3>
       <table class="stack">
         <thead><tr><th>Rent period</th><th class="num">Rent</th><th class="num">Paid into it</th><th class="num">Still owed</th></tr></thead>
         <tbody>${c.partials.map((p) => `
           <tr>
             ${title(esc(p.rangeLabel), `${esc(money(p.shortfall))} owed`)}
             <td class="d-only">${esc(p.rangeLabel)}</td>
             ${lbl("Rent", esc(money(p.rent)), "num")}
             ${lbl("Paid into it", esc(money(p.applied)), "num")}
             <td class="num strong d-only">${esc(money(p.shortfall))}</td>
           </tr>`).join("")}
         </tbody>
       </table>`
    : "";

  const chains = rec.chains.length
    ? `<h3>How the coverage was built</h3>
       <p class="muted small">Each payment buys days of stay at the room's daily rate (rent ÷ 30), stacking from where the previous payment ended.</p>
       ${rec.chains.map((ch) => `
         <table class="chain">
           <thead><tr>
             <th colspan="4">${ch.isCurrent ? "Current coverage" : "Earlier coverage (expired)"} · ${esc(ch.startLabel ?? "—")} → ${esc(ch.endLabel ?? "—")} · ${ch.days} day${ch.days === 1 ? "" : "s"}</th>
           </tr></thead>
           <tbody>${ch.steps.map((s) => `
             <tr><td>${esc(s.dateLabel ?? "—")}</td><td class="num">${esc(money(s.amount))}</td><td class="num">+${s.days}d</td><td>covered to ${esc(s.endLabel ?? "—")}${s.isEarly ? ' <span class="tag">paid early</span>' : ""}</td></tr>`).join("")}
           </tbody>
         </table>`).join("")}`
    : "";

  const payments = rec.payments.length
    ? `<table class="stack">
         <thead><tr><th>#</th><th>Date</th><th>Method</th><th>Receipt</th><th>Covers</th><th class="num">Amount</th><th>Notes</th></tr></thead>
         <tbody>${rec.payments.map((p, i) => `
           <tr>
             ${title(d(p.date), esc(money(p.amount)))}
             <td class="num d-only">${i + 1}</td>
             <td class="d-only">${d(p.date)}</td>
             ${lbl("Method", dash(p.method))}
             ${lbl("Receipt", dash(p.receipt), "", !p.receipt)}
             ${lbl("Covers", p.coverStart && p.coverEnd ? `${d(p.coverStart)} → ${d(p.coverEnd)}${p.coverDays ? ` (${p.coverDays}d)` : ""}` : '<span class="muted">Not recorded</span>', "small")}
             <td class="num strong d-only">${esc(money(p.amount))}</td>
             ${lbl("Notes", dash(p.notes), "small", !p.notes)}
           </tr>`).join("")}
         </tbody>
         <tfoot><tr><th colspan="5">Total paid (${rec.totals.count} payment${rec.totals.count === 1 ? "" : "s"})</th><th class="num">${esc(money(rec.totals.amount))}</th><th></th></tr></tfoot>
       </table>`
    : `<p class="muted">No payments recorded.</p>`;

  const daysLine = c.noCoverage
    ? "No coverage on record"
    : (c.daysOverdue ?? 0) > 0
      ? `${c.daysOverdue} day${c.daysOverdue === 1 ? "" : "s"} overdue`
      : `${c.daysRemaining ?? 0} day${c.daysRemaining === 1 ? "" : "s"} remaining`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.name)} — ${esc(OCCUPANT)} record · ${esc(BUSINESS_NAME)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { font: 12px/1.45 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #111; margin: 0; padding: 28px 32px; background: #fff; }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; border-bottom: 2px solid #111; padding-bottom: 12px; margin-bottom: 18px; }
  h1 { font-size: 20px; margin: 0 0 2px; letter-spacing: -0.01em; }
  h2 { font-size: 14px; margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #ccc; }
  h3 { font-size: 12.5px; margin: 14px 0 6px; }
  .brand { font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: #555; }
  .meta { text-align: right; font-size: 11px; color: #444; }
  .meta b { color: #111; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 24px; }
  .grid div { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px dotted #ddd; padding: 3px 0; }
  .grid span:first-child { color: #555; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 10px 0 4px; }
  .kpi { border: 1px solid #ddd; border-radius: 6px; padding: 8px 10px; }
  .kpi .l { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #555; }
  .kpi .v { font-size: 17px; font-weight: 700; margin-top: 2px; }
  .kpi .v.neg { color: #b00020; }
  .kpi .s { font-size: 10.5px; color: #555; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; page-break-inside: auto; }
  th, td { text-align: left; padding: 5px 6px; border-bottom: 1px solid #e3e3e3; vertical-align: top; }
  th { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; color: #444; background: #f4f4f4; }
  tfoot th { background: #fff; border-top: 2px solid #111; border-bottom: 0; text-transform: none; font-size: 12px; color: #111; }
  tr { page-break-inside: avoid; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .strong { font-weight: 700; }
  .muted { color: #666; }
  .small { font-size: 11px; }
  .tag { font-size: 9.5px; border: 1px solid #999; border-radius: 3px; padding: 0 4px; color: #333; }
  .chain thead th { background: #eef6f0; text-transform: none; font-size: 11.5px; color: #1e4d2b; }
  .status { display: inline-block; font-size: 10.5px; font-weight: 700; padding: 2px 7px; border-radius: 10px; border: 1px solid #111; vertical-align: middle; margin-left: 6px; }
  .declaration { margin-top: 24px; border-top: 1px solid #ccc; padding-top: 10px; font-size: 10.5px; color: #444; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 28px; }
  .sign div { border-top: 1px solid #111; padding-top: 4px; font-size: 10.5px; color: #444; }
  .toolbar { position: sticky; top: 0; background: #fffbe6; border-bottom: 1px solid #e6d9a0; margin: -28px -32px 18px; padding: 8px 32px; font-size: 12px; display: flex; gap: 12px; align-items: center; }
  .toolbar button { font: inherit; padding: 5px 12px; border: 1px solid #111; background: #111; color: #fff; border-radius: 4px; cursor: pointer; }
  /* Keep the grey/green shading when printing. Chrome prints WITHOUT background
     colours by default, and Chrome on Android has no switch to turn them on —
     so the page must ask for its colours to be kept. */
  html, body, * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .m-only { display: none; }
  /* Phone (owner, 2026-11-07: "viewable on any device … neatly well spread").
     Desktop and print keep the table layout above untouched. On a phone each
     table row becomes a title line (date / amount) with "Label  value" lines
     under it — no squeezed columns, no sideways scrolling, no extra boxes. */
  @media screen and (max-width: 640px) {
    body { padding: 18px 16px 32px; font-size: 13px; }
    .toolbar { margin: -18px -16px 18px; padding: 10px 16px; }
    .toolbar span { font-size: 11.5px; line-height: 1.35; }
    header { display: block; padding-bottom: 14px; }
    .brand .biz, .brand .doc { display: block; }
    .brand .sep { display: none; }
    .brand .biz { font-size: 12.5px; font-weight: 700; color: #1e4d2b; letter-spacing: 0.1em; }
    .brand .doc { font-size: 10.5px; margin-top: 2px; }
    h1 { font-size: 22px; margin-top: 10px; }
    .meta { text-align: left; margin-top: 12px; padding-top: 10px; border-top: 1px dotted #ddd; }
    h2 { font-size: 15px; }
    .grid { grid-template-columns: 1fr; gap: 0; }
    .grid div { padding: 6px 0; }
    .grid span:last-child { text-align: right; }
    .kpis { grid-template-columns: 1fr 1fr; gap: 8px; }
    .kpi .v { font-size: 18px; }
    .stack, .stack tbody, .stack tr, .stack td, .stack tfoot { display: block; width: 100%; }
    .stack thead { display: none; }
    .stack tbody tr { padding: 10px 0; border-bottom: 1px solid #e3e3e3; }
    .stack td { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; border: 0; padding: 2px 0; text-align: right; font-size: 12.5px; }
    .stack td::before { content: attr(data-label); color: #666; text-align: left; flex: none; }
    .stack td.m-title { font-size: 14px; font-weight: 700; padding-bottom: 4px; text-align: left; }
    .stack td.m-title::before { content: none; }
    .stack td.d-only, .stack td.empty { display: none; }
    .stack tfoot tr { display: flex; justify-content: space-between; border-top: 2px solid #111; }
    .stack tfoot th { padding: 8px 0 0; border: 0; font-size: 14px; }
    .stack tfoot th:empty { display: none; }
    .chain th, .chain td { padding: 5px 4px; }
    .sign { grid-template-columns: 1fr; gap: 34px; }
  }
  /* Print: a heading never ends a page with its table on the next one, and a
     table that spans pages repeats its header row. */
  h2, h3 { break-after: avoid; page-break-after: avoid; }
  thead { display: table-header-group; }
  @media print { .toolbar { display: none; } body { padding: 0; } @page { margin: 14mm 12mm; } }
</style>
</head>
<body>
<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button><span id="hint">Tap the button, then choose <b>Save as PDF</b> as the printer to keep a copy.</span></div>
<script>
  // iPhone / iPad: the print screen has no "Save as PDF" printer — the PDF is
  // saved from its Share button. (iPadOS reports itself as a Mac with touch.)
  (function () {
    var ua = navigator.userAgent || "";
    var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (ios) document.getElementById("hint").innerHTML =
      'Tap the button, then tap <b>Share</b> (top of the print screen) and choose <b>Save to Files</b> to keep a PDF.';
  })();
</script>

<header>
  <div>
    <div class="brand"><span class="biz">${esc(BUSINESS_NAME)}</span><span class="sep"> · </span><span class="doc">${esc(OCCUPANT)} record &amp; statement of account</span></div>
    <h1>${esc(t.name)}<span class="status">${esc(t.status)}</span></h1>
    <div class="muted">${esc(rec.residence.property)} · ${esc(roomLabel(rec.residence.room))}${rec.residence.rent !== null ? ` · ${esc(money(rec.residence.rent))}/mo` : ""}</div>
  </div>
  <div class="meta">
    <div>Reference <b>${esc(rec.reference)}</b></div>
    <div>Generated <b>${esc(stamp(rec.generatedAt))}</b></div>
    ${rec.generatedBy ? `<div>By <b>${esc(rec.generatedBy)}</b></div>` : ""}
  </div>
</header>

<h2>${esc(OCCUPANT)} details</h2>
<div class="grid">
  <div><span>Full name</span><span>${esc(t.name)}</span></div>
  <div><span>National ID</span><span>${dash(t.nationalId)}</span></div>
  <div><span>Phone</span><span>${dash(t.phone)}</span></div>
  <div><span>Status</span><span>${esc(t.status)}</span></div>
  <div><span>Check-in</span><span>${d(t.checkIn)}</span></div>
  <div><span>${vacated ? "Check-out" : "Check-out"}</span><span>${vacated ? d(t.checkOut) : "—"}</span></div>
  <div><span>Emergency contact</span><span>${dash(t.emergencyName)}${t.emergencyPhone ? ` · ${esc(t.emergencyPhone)}` : ""}</span></div>
  <div><span>Record created</span><span>${t.recordCreated ? esc(stamp(t.recordCreated)) : "—"}</span></div>
</div>
${t.notes ? `<p class="small"><span class="muted">Notes:</span> ${esc(t.notes)}</p>` : ""}

<h2>Residence history</h2>
<table class="stack">
  <thead><tr><th>#</th><th>From</th><th>To</th><th>Property</th><th>Room</th><th>Rent</th><th>How</th></tr></thead>
  <tbody>${stays}</tbody>
</table>
${transfers}

<h2>Account position</h2>
<div class="kpis">
  <div class="kpi"><div class="l">Balance owed</div><div class="v${c.balanceDue > 0 ? " neg" : ""}">${esc(money(c.balanceDue))}</div><div class="s">${c.displayStatus ? esc(c.displayStatus) : ""}</div></div>
  <div class="kpi"><div class="l">Paid until</div><div class="v">${c.paidUntil ? d(c.paidUntil) : "—"}</div><div class="s">${esc(daysLine)}</div></div>
  <div class="kpi"><div class="l">Paid all-time</div><div class="v">${esc(money(rec.totals.amount))}</div><div class="s">${rec.totals.count} payment${rec.totals.count === 1 ? "" : "s"}</div></div>
  <div class="kpi"><div class="l">Days bought</div><div class="v">${c.totalDaysBought}</div><div class="s">${rec.totals.firstPayment ? `since ${d(rec.totals.firstPayment)}` : ""}</div></div>
</div>
${partials}
${chains}

<h2>Payment history</h2>
${payments}

<div class="declaration">
  This statement was generated by ${esc(BUSINESS_NAME)} from its payment and occupancy records in ${esc(BRAND_NAME)} as at ${esc(stamp(rec.generatedAt))}.
  Amounts are the payments recorded against this ${esc(OCCUPANT_LC)}; coverage dates are computed from those payments and the room's rent at the time of each payment.
  It is a record of the system's entries and does not by itself certify receipt of funds not listed here.
</div>
<div class="sign">
  <div>Issued by (name &amp; signature)</div>
  <div>Received by ${esc(OCCUPANT_LC)} (name &amp; signature)</div>
</div>
</body>
</html>`;
}

