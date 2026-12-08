/**
 * Coverage model flag — SACRED-gated (owner-locked, additive & reversible).
 *
 * PropNest supports two coverage models. The flag decides which one the engine
 * (rebuildStudentCoverage) and the balance reader (balanceOwed) use:
 *
 *   OFF (default)  — LEGACY "exact days bought". A payment buys `amount ÷
 *     daily_rate` coverage days; a short payment buys fewer days. Byte-identical
 *     to production. This is what every existing parity test pins.
 *
 *   ON             — "FULL MONTH GRANT + tracked shortfall" (owner decision). A
 *     payment that OPENS a rent month grants the full 30 coverage days
 *     immediately, even if paid short; the unpaid remainder becomes a tracked
 *     per-cycle balance carried forward until paid. See fullMonthCoverage.js.
 *
 * The flag is read from the Vite env `VITE_FULL_MONTH_GRANT` ("true" enables it).
 * Because it defaults OFF, a build with no env change behaves exactly as today —
 * the migration is dormant. Tests toggle it deterministically via
 * __setFullMonthGrant(); production flips it by setting the env var + running the
 * deterministic coverage rebuild (coverageRepairService) so the cache is
 * recomputed under the new rule.
 *
 * @module coverageModel
 */

// Test-only override. null → read env; boolean → force that value.
let override = null;

/** True when the full-month-grant model is active. Defaults OFF. */
export function isFullMonthGrant() {
  if (override !== null) return override;
  try {
    const v = import.meta.env?.VITE_FULL_MONTH_GRANT;
    return String(v ?? '').toLowerCase() === 'true';
  } catch {
    return false;
  }
}

/** TEST ONLY — force the flag on/off, or pass null to restore env-driven reads. */
export function __setFullMonthGrant(value) {
  override = value === null ? null : !!value;
}
