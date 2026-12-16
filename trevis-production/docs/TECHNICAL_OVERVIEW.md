# PropNest — Technical Overview

*How the code and the app actually work. Audience: engineers, technical reviewers, a future maintainer.*

## 1. What it is
A single-manager web app for running student accommodation: properties → rooms → beds → tenants, with a **rent-coverage billing engine** at its core. The manager records payments; the app derives who is paid-up, who is short, who is overdue, and how much is owed — consistently across every screen.

## 2. Stack
- **Frontend:** Vite + React 19 + TypeScript (with `allowJs` — the engine is `.js`, the UI is `.tsx`), Tailwind + shadcn/ui components.
- **Backend:** Supabase (Postgres + Row-Level Security + Auth). No custom server — the React app talks to Supabase directly with the **anon key**; RLS enforces access.
- **Tests:** Vitest (unit tests around the engine and services).
- **Build/CI gate:** `npm run release-gate` = typecheck + lint + test + build.
- **Hosting:** static build (`dist/`) dragged to Netlify. Git push does **not** deploy — deploy is the manual `dist` drop. Strict CSP + security headers via `public/_headers`.

## 3. The core idea: coverage, not calendar months
Rent is modelled as **days of coverage bought**, not "did they pay for June?":
- `daily_rate = monthly_rent / 30`
- `coverage_days = amount / daily_rate` (a partial payment buys **exact** days — the engine never "rounds up" to a full month)
- Each payment stamps a **coverage slice**: `coverage_start_date … coverage_end_date`, chained off the previous slice.

A tenant's **status** is then just their latest `coverage_end` vs *today*:
`CURRENT` (7+ days left) · `EXPIRING_SOON` (1–7) · `DUE_TODAY` · `OVERDUE` (lapsed).

**Early-payment preservation** (`paymentProcessor.js`): if a payment lands *before* coverage runs out, the new slice starts at `coverage_end + 1` — prepaid days are never discarded. This is the "system of record" rule.

## 4. Derived-cache contract (the invariant that keeps numbers honest)
Coverage is a **derived cache** of `(payments + room rent)`, stored on:
- `payments.coverage_start_date / coverage_end_date / days_covered`
- `students.coverage_start / coverage_end / daily_rate / next_due_date`

**Rule:** any mutation of payments / rent / room / status must **rebuild** coverage by deterministically replaying the whole payment ledger through the *one* pure engine (`processPayment`). Two rebuild paths, same engine:
- **In-app:** `rebuildStudentCoverage` (on record/edit/delete) and **Settings → Repair coverage** (`repairAllStudentsCoverage`).
- **Offline/bulk:** `scripts/replay_portfolio_coverage.mjs --apply`.

Because coverage is *replayed from the immutable ledger*, back-dated edits and deletes self-heal — there's no drift between "what was paid" and "what the system says."

## 5. Grounded partial balances
A **partial balance** = a real recorded payment **short of** the month's rent (`amount < rent`), traceable 1:1 to that payment row. `balance = rent − amount`.
- `groundedPartials.js` walks the tenant's **current continuous coverage chain**, keeping one open-month accumulator: consecutive sub-rent payments are **installments of one month** (so $100 + $50 on a $150 month = paid, **not** two debts); a ≥rent payment seals any open short month.
- **Opening-month rule** ("first payment sets tenancy"): a short *first* payment that's later superseded isn't a debt; a shortfall on any later month always is.
- **Never** synthesises debt from `check_in_date × rent` or calendar months — that class of bug (which once invented ~$88k of phantom arrears) is structurally impossible here.
- Explicit clearing via `payments.settles_payment_id`: a remainder payment folds onto its target month instead of appearing as its own line (the one-click **Clear** button).

## 6. Data flow (load → classify → render)
1. `useCoverageStore` does **one** fetch — `getAllStudentsCoverageStrict()` returns students with nested payments — wrapped in `withRetry`. Failure → `error` state (banner), last-good data retained.
2. `statusClassifier.classifyStudent(row)` turns each row into a status/label from its coverage cache.
3. `dashboardAttention.js` builds the finance/attention rows: `balanceOwed`, `overdueAmount`, `partialShortAmount`, cycles. **Outstanding = overdue component + partial component** (they sum; no double-count).
4. React contexts (`coverage-context.tsx`, `propnest-nav.tsx`) share those rows so dashboard, finance, tenants, property detail, calendar and the notifications bell all read the **same numbers**.

## 7. Auth & security posture
- Supabase Auth (email/password + Google OAuth, **PKCE** flow so hash-nav can't clobber the token). Login gate on the whole app.
- **RLS** is the access boundary — the anon key can't read past it unauthenticated (verified: anon REST reads return empty).
- Client ships **no** privileged key. Bulk/admin scripts take a `service_role` key from the **shell only**, never committed, never in the bundle.
- Strict CSP, `X-Frame-Options: DENY`, HSTS, `nosniff`. Errors report to Sentry (gated).

## 8. Repos & environments
- **`98Devops/PropNest`** — production app → production Supabase (`zfjedblhcithvnjoqtwl`).
- **`98Devops/trevis-app`** — public **demo** → separate demo Supabase (`mrtpzmfogsfkwmixjmfa`). Same code; different database.
- Demo data is a **KPI-matched, fully-anonymized clone** of production (`scripts/clone_prod_to_demo.mjs`): real property/room/rent/payment *shape* (so the numbers reconcile), but fake names and stripped personal data. A one-click "Explore the live demo" login lets reviewers in without credentials.

## 9. Known tech-debt (see CODE_REVIEW.md)
Unescaped `innerHTML` in the print statement, three date-input defaults using `toISOString` instead of `toLocalISO`, ~37 ungated `console.*`, ~38 boundary casts, and a single large JS bundle. All low-severity; none block deploy.
