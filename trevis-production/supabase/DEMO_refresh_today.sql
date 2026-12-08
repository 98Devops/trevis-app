-- ═══════════════════════════════════════════════════════════════════════
-- DEMO REFRESH — make the demo portfolio "live" as of today (2026-07-29)
-- ───────────────────────────────────────────────────────────────────────
-- WHY: the demo shipped with a single June-2026 payment round. Relative to
-- today that coverage has lapsed, so the whole portfolio reads as overdue —
-- not the healthy, mixed picture Trevis sees day-to-day.
--
-- WHAT THIS DOES: adds a JULY-2026 payment round on top of whatever payments
-- already exist (a second month), so after a coverage rebuild:
--   • tenants who paid            → CURRENT / EXPIRING SOON now
--   • tenants with NO payment      → OVERDUE (genuine arrears — a realistic few)
--   • short payments ($106/$110…)  → PARTIAL balances (grounded, traceable)
--   • June + July                  → two months of history for the calendar
--
-- DATA-AGNOSTIC: it does not hard-code any student — it duplicates each
-- existing pre-July payment into July (same day-of-month), so it is correct
-- no matter what is actually in the demo DB. Idempotent: safe to re-run
-- (it clears the July round first).
--
-- ── HOW TO RUN ──────────────────────────────────────────────────────────
--   1. DEMO Supabase → SQL Editor → paste this whole file → Run.
--   2. Open the demo app, log in → Settings → "Repair coverage"
--      (rebuilds coverage from the payment ledger — the source of truth).
--   3. Done. The dashboard, finance, partial-balances panel, notifications
--      and calendar now reflect a live "today".
-- ═══════════════════════════════════════════════════════════════════════

BEGIN;

-- 1) Clear any previous July round so this stays idempotent.
DELETE FROM payments
WHERE payment_date >= DATE '2026-07-01'
  AND payment_date <  DATE '2026-08-01';

-- 2) Add a July payment mirroring each existing pre-July payment
--    (same amount / method / note, same day-of-month, in July).
INSERT INTO payments (student_id, amount, payment_date, payment_method, month_year, notes)
SELECT
  student_id,
  amount,
  make_date(2026, 7, LEAST(EXTRACT(DAY FROM payment_date)::int, 28)) AS payment_date,
  payment_method,
  '2026-07' AS month_year,
  notes
FROM payments
WHERE payment_date < DATE '2026-07-01';

COMMIT;

-- ── Sanity check (optional) — one row per month with totals ──
SELECT
  to_char(date_trunc('month', payment_date), 'YYYY-MM') AS month,
  count(*)      AS payments,
  sum(amount)   AS collected
FROM payments
GROUP BY 1
ORDER BY 1;
