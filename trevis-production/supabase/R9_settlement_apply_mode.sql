-- ═══════════════════════════════════════════════════════════
-- R9 — Settlement: payments.apply_mode (additive, non-breaking)
-- ═══════════════════════════════════════════════════════════
-- The pre-payment settlement flow lets an operator choose how a payment relates
-- to an existing balance:
--   'continue' — settle: back-fill the unpaid gap from the last coverage_end,
--                then extend forward (the payment covers what they owe first).
--   'fresh'    — record a clean new month from the payment date; a prior gap is
--                not billed on this slice (used by "whole extends" and "waive").
--   NULL       — a plain payment: the engine's automatic anchor (unchanged).
--
-- This column is the ONLY schema change the feature needs. It is read by the
-- deterministic coverage rebuild so a settlement replays identically forever.
-- The rebuild reads payments via SELECT * , so it already tolerates this column
-- being absent (pre-migration) — running this simply switches the feature on.
--
-- Safe on Trevis's LIVE DB: nullable, no default backfill, no existing row
-- changes, no constraint tightened. Idempotent.

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS apply_mode text;

-- Guard the vocabulary (NULL always allowed = every existing row stays valid).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'payments' AND c.conname = 'payments_apply_mode_check'
  ) THEN
    ALTER TABLE payments
      ADD CONSTRAINT payments_apply_mode_check
      CHECK (apply_mode IS NULL OR apply_mode IN ('continue','fresh'));
  END IF;
END $$;

-- Verify:
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'payments' AND column_name = 'apply_mode';
