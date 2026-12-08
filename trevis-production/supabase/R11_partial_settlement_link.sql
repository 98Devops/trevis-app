-- ============================================================================
-- R11 — Explicit partial-remainder link (additive, dormant, reversible)
-- ============================================================================
-- Adds ONE nullable column so a payment can be recorded as the REMAINDER of a
-- specific short payment's month (owner decision: explicit clearing, no
-- month-guessing). Follows the R9 apply_mode precedent: additive and inert until
-- the app writes it, so applying this migration changes nothing on its own and
-- every existing query keeps working.
--
-- How the app uses it (see services/groundedPartials.js):
--   A payment with settles_payment_id = <a short payment's id> is folded onto
--   that payment's month (applied += amount) and NEVER shown as its own partial
--   line. The target month clears once applied >= rent. The remainder still buys
--   real coverage days through the normal (sacred) engine — it is a real payment.
--
-- Safe to run anytime. To roll back: drop the column (no data depends on it while
-- the grounded model treats a null link as an ordinary payment).
-- ============================================================================

alter table payments
  add column if not exists settles_payment_id uuid
    references payments(id) on delete set null;

comment on column payments.settles_payment_id is
  'Optional: this payment is the explicit remainder of another (short) payment''s '
  'rent month. Folded onto that month by the grounded partial-balance model; the '
  'target line clears when total applied >= rent. Null for ordinary payments.';

-- Helps the fold lookups when a student has many payments.
create index if not exists idx_payments_settles on payments(settles_payment_id)
  where settles_payment_id is not null;
