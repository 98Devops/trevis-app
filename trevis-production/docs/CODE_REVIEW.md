# PropNest — Code Review (Quality Check)

*Reviewer: Claude · Scope: full `src/`, `scripts/`, `supabase/` · Method: read the coverage engine, auth/secrets, data-loading, UI-money boundary, and a security/quality sweep across the tree.*

## Verdict

**Ship-ready.** No critical or high-severity defects. The money engine is timezone-safe, centralised, and well-tested; secrets are handled correctly (anon key only, nothing privileged in the client); data loading fails safe. The findings below are **low-to-medium** hardening items, none blocking. This corroborates CodeRabbit's automated pass on the real change-set (PR #4), which found zero actionable issues.

---

## Strengths (what's genuinely good)

- **No secrets in the client.** `src/lib/supabase.js` uses only `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`. A tree-wide grep found **no** `service_role`/`SERVICE_KEY` and no hardcoded tokens in `src/`. Privileged keys live only in shell-run `scripts/`.
- **Timezone-safe money math.** The engine (`paymentProcessor.js`, `dateUtil.js`) builds calendar days in local time via `parseLocalDate`/`toLocalISO`, deliberately avoiding the `toISOString()` off-by-one. Comments document *why* at each site.
- **One source of truth.** `useCoverageStore` replaced the old N+1 / duplicate-fetch paths with a single shared store; every screen classifies from the same rows, so the dashboard, finance, and property views can't disagree.
- **Fails safe, not silent.** The store uses `withRetry`, surfaces a real error as state (banner), and **keeps last-good data** on a failed refresh instead of blanking to zeros — the right call for a money tool.
- **Grounded balances are traceable + tested.** Partial balances trace 1:1 to a real short payment; the engine has an installment/opening-month test suite. No debt is invented from `check_in_date × rent`.
- **Strict CSP** shipped via `public/_headers` (`default-src 'self'`, scoped `connect-src`), plus `X-Frame-Options: DENY`, HSTS, `nosniff`.

---

## Findings (ranked)

### 1. XSS via `innerHTML` in the print-statement — **Low‑Medium**
`src/parts/p3_modals.jsx:470` and `src/App.jsx:535` build the printable statement with
`printDiv.innerHTML = \`… ${student.name} … ${p.method} … ${p.receipt} …\`` — user-entered
fields interpolated **unescaped**. A tenant named `<img src=x onerror=…>` (or a crafted
receipt/method) would execute script when a manager prints.
- **Real-world severity is low** (manager-entered data, transient print context in the manager's own browser), but it's a genuine injection sink.
- **Fix:** HTML-escape interpolated values (a 5-line `escapeHtml()` helper), or build the DOM with `textContent` instead of an HTML string.

### 2. Timezone off-by-one in date-input **defaults** — **Low‑Medium (relevant for UTC+2)**
`src/components/propnest/modals/add-tenant-sheet.tsx:32`,
`tenant-profile-drawer.tsx:84,141` default check-in / payment date with
`new Date().toISOString().slice(0,10)`. In a **UTC+2** zone (Zimbabwe), a payment recorded
shortly after local midnight resolves to **yesterday's** UTC date — the exact bug the engine's
own `toLocalISO` exists to prevent.
- **Fix:** use `toLocalISO(new Date())` for these defaults (the engine helper is already imported elsewhere). The saved coverage math is unaffected; this only mis-defaults the visible date field.

### 3. `validateEarlyPayment` bypasses `parseLocalDate` — **Low**
`src/services/paymentProcessor.js:329‑330` uses raw `new Date(...)` instead of `parseLocalDate`,
unlike the authoritative `processPayment` above it. If ever wired into a decision path it could
disagree with the engine by a day.
- **Fix:** route it through `parseLocalDate`, or delete it if unused (it appears to be a standalone helper).

### 4. ~37 ungated `console.*` calls remain — **Low**
Despite the debug-gating work (TD‑13), ~37 direct `console.log/warn/error` calls remain in `src/`
(outside `debug.js`/`sentry`). Noise in the production console; occasionally leaks object shapes.
- **Fix:** route through the existing debug gate or remove.

### 5. ~38 `as unknown as` / `as any` casts — **Low (tech-debt)**
The `.js` engine ↔ `.tsx` UI seam is crossed with ~38 unchecked casts. Each is a spot where a
shape change won't be caught by the compiler. Some `.d.ts` files already exist for the boundary.
- **Fix (incremental):** expand the `.d.ts` typings so the boundary is checked, retire casts over time.

### 6. Single ~1.08 MB JS chunk (no code-splitting) — **Info / perf**
`npm run build` warns the bundle exceeds 500 kB; everything ships in one chunk. Fine for an
internal tool, but first load on a slow link is heavier than necessary.
- **Fix (optional):** lazy-load routes/heavy modals via dynamic `import()`.

### 7. `dangerouslySetInnerHTML` in `ui/chart.tsx:95` — **Info (not a bug)**
This is shadcn's chart component injecting **CSS variables** (no user data). Standard, low-risk;
listed for completeness so a scanner flag isn't mistaken for a defect.

---

## Recommended order of work
1. Escape the print `innerHTML` (#1) — smallest change, closes the one real injection sink.
2. Switch the three date-input defaults to `toLocalISO` (#2) — matters for their UTC+2 users.
3. Tidy `validateEarlyPayment` (#3) and console noise (#4) in a cleanup pass.
4. Treat casts (#5) and code-splitting (#6) as ongoing tech-debt, not blockers.

*None of these gate a production deploy.*
