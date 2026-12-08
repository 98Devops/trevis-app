/**
 * Coverage Breakdown Service
 *
 * DISPLAY-ONLY. Produces a human-readable, per-payment explanation of how a
 * student's coverage_end was reached — so a card showing "38 days remaining"
 * is self-evident from the payment ledger.
 *
 * CRITICAL: This adds NO new billing math. It replays the ledger through the
 * SAME authoritative engine the writer uses (`processPayment`), and simply
 * captures each payment's contribution instead of only the final state. It
 * therefore always agrees with rebuildStudentCoverage() / R2 by construction.
 *
 * @module coverageBreakdown
 */

import { processPayment } from './paymentProcessor.js';
import { toLocalISO } from './dateUtil.js';

const fmtDate = (d) =>
  d
    ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    : null;

// Like fmtDate but always includes the year — used when a ledger spans multiple
// calendar years, so '30 Jul' (2025) can't be mistaken for '30 Jul' (2026).
const fmtDateYear = (d) =>
  d
    ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

/**
 * Replay a student's payment ledger and return the per-payment coverage stack.
 *
 * @param {Array<{amount:number|string, payment_date:string|Date}>} payments
 *        The full payment ledger (any order — sorted ASC internally).
 * @param {number} monthlyRent - Monthly rent (per bed) for this student.
 * @returns {{
 *   steps: Array<{
 *     amount: number,
 *     date: string,            // ISO yyyy-mm-dd
 *     dateLabel: string,       // "25 May"
 *     days: number,            // days this payment bought
 *     start: string,           // ISO coverage start for this payment
 *     end: string,             // ISO coverage end after this payment
 *     endLabel: string,        // "23 Jun"
 *     isEarly: boolean,        // stacked on top of existing coverage
 *     prepaidDaysPreserved: number,
 *     line: string,            // ready-to-render summary line
 *   }>,
 *   totalDays: number,         // sum of days across all payments
 *   coverageEnd: string|null,  // final coverage end (ISO)
 *   coverageEndLabel: string|null,
 *   firstStart: string|null,   // first coverage start (ISO)
 * }}
 */
export function buildCoverageBreakdown(payments, monthlyRent) {
  const safe = Array.isArray(payments) ? payments : [];
  const valid = safe.filter((p) => p && p.payment_date != null && p.amount != null && parseFloat(p.amount) > 0);

  // PREFER THE ENGINE'S OWN STAMPS. rebuildStudentCoverage writes each payment's
  // real coverage period (coverStart / coverEnd / coverDays) AFTER honouring
  // apply_mode (settlement 'continue'/'fresh') and check-in anchoring. Replaying
  // here with a plain processPayment would ignore all of that and drift from the
  // stored coverage_end (the "23 Jul → 12 Oct vs paid-until 21 Aug" disharmony).
  // When every payment is stamped we render the stamps verbatim → guaranteed
  // agreement. Only when stamps are missing (a payment not yet rebuilt) do we
  // fall back to the live replay below.
  const stampOf = (p) => ({
    start: p.coverStart ?? p.coverage_start_date ?? null,
    end: p.coverEnd ?? p.coverage_end_date ?? null,
    days: p.coverDays ?? p.days_covered ?? null,
  });
  const allStamped = valid.length > 0 && valid.every((p) => {
    const s = stampOf(p);
    return s.start && s.end && s.days != null;
  });

  const raw = [];
  let coverageEnd = null;
  // chainStart = start of the CURRENT continuous coverage chain (resets after a
  // gap), matching rebuildStudentCoverage() / R2. Exposed as `firstStart`.
  let chainStart = null;
  let totalDays = 0;

  if (allStamped) {
    // Render the engine's stamped periods, sorted by coverage start.
    const ordered = [...valid].sort((a, b) => String(stampOf(a).start).localeCompare(String(stampOf(b).start)));
    let prevEnd = null;
    for (const p of ordered) {
      const s = stampOf(p);
      const startISO = String(s.start).slice(0, 10);
      const endISO = String(s.end).slice(0, 10);
      const days = Number(s.days);
      // Stacked (continued) when this slice begins the day after — or within —
      // the previous slice's end; otherwise it opens a new chain after a gap.
      const isEarly = prevEnd !== null && startISO <= addDaysISO(prevEnd, 1);
      if (chainStart === null || !isEarly) chainStart = startISO;
      coverageEnd = endISO;
      totalDays += days;
      raw.push({ amount: parseFloat(p.amount), paymentDate: p.payment_date, date: toISO(p.payment_date), days, start: startISO, end: endISO, isEarly, prepaidDaysPreserved: 0 });
      prevEnd = endISO;
    }
  } else {
    // Fallback: live replay through the same engine (pre-stamp / legacy data).
    const ordered = [...valid].sort((a, b) => new Date(a.payment_date) - new Date(b.payment_date));
    for (const p of ordered) {
      const amount = parseFloat(p.amount);
      if (!monthlyRent || monthlyRent <= 0) continue;
      let result;
      try {
        result = processPayment(
          { amount, payment_date: p.payment_date },
          { coverage_end: coverageEnd, monthly_rent: monthlyRent, status: 'ACTIVE' }
        );
      } catch {
        continue;
      }
      const startISO = toISO(result.coverageStart);
      const endISO = toISO(result.coverageEnd);
      if (chainStart === null || !result.isEarlyPayment) chainStart = startISO;
      coverageEnd = result.coverageEnd;
      totalDays += result.coverageDays;
      raw.push({
        amount,
        paymentDate: p.payment_date,
        date: toISO(p.payment_date),
        days: result.coverageDays,
        start: startISO,
        end: endISO,
        isEarly: result.isEarlyPayment,
        prepaidDaysPreserved: result.prepaidDaysPreserved,
      });
    }
  }

  // Detect a multi-year span so labels disambiguate '30 Jul' (2025) from (2026).
  const years = new Set();
  raw.forEach((s) => {
    if (s.date) years.add(s.date.slice(0, 4));
    if (s.end) years.add(s.end.slice(0, 4));
  });
  const label = years.size > 1 ? fmtDateYear : fmtDate;

  // Pass 2: build display labels with the chosen formatter.
  const steps = raw.map((s) => {
    const sign = s.isEarly ? '+' : '';
    const tag = s.isEarly
      ? ` (early, stacked${s.prepaidDaysPreserved ? `, preserved ${s.prepaidDaysPreserved}d` : ''})`
      : '';
    return {
      amount: s.amount,
      date: s.date,
      dateLabel: label(s.paymentDate),
      days: s.days,
      start: s.start,
      end: s.end,
      endLabel: label(s.end),
      isEarly: s.isEarly,
      prepaidDaysPreserved: s.prepaidDaysPreserved,
      line: `$${s.amount} (${label(s.paymentDate)}): ${sign}${s.days}d → ${label(s.end)}${tag}`,
    };
  });

  // Group steps into coverage CHAINS. A new chain starts on the first step and
  // on every non-early payment (a normal payment after coverage had lapsed = a
  // gap). The LAST chain is the current one; earlier chains are expired.
  const chains = [];
  steps.forEach((step) => {
    if (chains.length === 0 || !step.isEarly) {
      chains.push({ steps: [], start: step.start, end: step.end, days: 0 });
    }
    const c = chains[chains.length - 1];
    c.steps.push(step);
    c.end = step.end;        // chain end = last step's end
    c.days += step.days;
  });
  chains.forEach((c, i) => {
    c.startLabel = label(c.start);
    c.endLabel = label(c.end);
    c.isCurrent = i === chains.length - 1;
  });

  // Final coverage end = the last slice's end (raw is chronological in both
  // paths). Already an ISO day string; no Date/string ambiguity in the return.
  const coverageEndISO = raw.length ? raw[raw.length - 1].end : null;

  return {
    steps,
    chains,
    totalDays,
    coverageEnd: coverageEndISO,
    coverageEndLabel: coverageEndISO ? label(coverageEndISO) : null,
    firstStart: chainStart, // start of current continuous chain
  };
}

// Timezone-safe: serialize by LOCAL calendar day (the engine builds dates in
// local time). Using toISOString() here shifts dates by a day in non-UTC zones.
function toISO(d) {
  return toLocalISO(d);
}

// Add N days to an ISO 'yyyy-mm-dd' day, returning an ISO day. Local-time math
// (parse as local midnight) so it never drifts across a timezone boundary.
function addDaysISO(iso, n) {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  d.setDate(d.getDate() + n);
  return toLocalISO(d);
}
