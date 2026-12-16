# The PropNest demo

This folder is the public demo. It is the production app with one difference:
instead of a database, it carries its data inside the page.

- **No server.** Nothing to keep awake, nothing that pauses, no keys. The site is
  a folder of static files.
- **Same engine.** Every screen and the whole billing engine are the production
  code, copied by a script. Only three files are the demo's own (listed below).
- **Private per visitor.** Each visitor gets their own copy in their browser.
  They can record payments, add tenants, transfer, vacate. Reloading the page
  puts everything back.
- **Frozen on one day.** The demo's "today" is the day its data was taken
  (shown on the dashboard). It stays that day until you load newer data — if the
  clock moved and the data did not, every tenant would slide into arrears.

## What the data is

A copy of a real portfolio's numbers on the snapshot date: rooms, rents, every
payment's amount and date, coverage and statuses. No identity comes with it —
tenant names are invented, properties are named after Harare suburbs (Avondale,
Borrowdale, Greystone Park, Mount Pleasant), and phone numbers, ID
numbers, notes and receipt numbers are never exported in the first place.

The amounts are real. Anyone shown the demo sees that portfolio's true monthly
income under invented names.

**Costs and refunds are the exception: every one is invented.** The export has
neither, so `scripts/build_demo_snapshot.mjs` makes them up (`inventCosts`,
`inventRefunds`) so that Finance → "Money in and out" has something to show.
The refunds are the amounts the app itself would suggest for real former
tenants who left with paid days unused; the three who left most recently are
left without one, so a visitor can record it themselves.

## Put it online

```
npm run demo:release      # typecheck, lint, tests, build, then the publish check
```

Upload the `dist` folder to the demo's Netlify site (or push to the branch the
site builds from — it needs no environment variables). `demo:release` ends with
a check that the built files contain no client name and no database address; do
not upload if it fails.

## Bring in new production features

```
npm run demo:sync -- --dry    # see what would change
npm run demo:sync             # copy production's source in
npm run demo:sync -- --include-untracked   # also NEW files production has not committed yet
npm install                   # only if it says dependencies changed
npm run demo:release
```

It reads the production repo at `../../../PropNest` (override with
`--from <path>`). It never overwrites the demo's own files:

| File | Why it is the demo's |
| --- | --- |
| `src/lib/supabase.js` | hands the app the built-in data instead of a database |
| `src/demo/**` | the built-in database, sign-in, pinned date, and `snapshot.json` |
| `src/components/propnest/login-screen.tsx` | the one-button welcome screen |
| `src/components/glass/**` | the glass look's own components (see below) |
| every path in `demo-sync.keep` | production files the demo has its own design for |

**Once you restyle a screen, protect it.** Add its path to `demo-sync.keep` in
this folder, one path per line. From then on a sync leaves that file alone. To
pick up engine changes without touching any screen, use
`npm run demo:sync -- --engine-only`.

A sync keeps the packages only the demo needs (`framer-motion`, the font) and
takes production's version of everything else.

## The look

The demo wears a glass design: a room photo fills the screen and three sheets
of glass float in front of it (side rail, top bar, main pane). It has a light
and a dark mode; the sun/moon button in the top bar switches.

Where it lives:

| What | Where |
| --- | --- |
| Colours, glass material, type, light/dark | `src/index.css` (the top half) |
| Rules that restyle production's screens as-is | `src/index.css` (the "Theme layer" half) |
| Room photo, this month's rent card, house cards and switcher, dashboard panes, search | `src/components/glass/` |
| The frame and the dashboard | the files listed in `demo-sync.keep` |
| Room photos | `public/rooms/` |

Because of the theme layer, Tenants, Finance, Reports, Calendar, Settings and
every side sheet are production's own files. A screen synced from production
takes the look without being touched.

Things you may want to change:

- **The name** shown in the side rail, the browser tab, the welcome screen and
  on printed records is `VITE_BRAND_NAME` in this folder's `.env` (not in git).
  Without that line it falls back to the default in `src/lib/brand.ts`, which a
  sync keeps as the demo's own. Downloaded CSV files still start `PropNest_`.
- **The accent colour** comes from one value, `--tone`, set once for light and
  once for dark near the top of `src/index.css`. `--glow` and `--glow-ink` (the
  same hue at a strength that reads as a thin line) are worked out from it. It
  is used only for "this is on", the chart line and progress fills. While one
  house is in view on the dashboard, that house's colour becomes the accent.
- **Each house's colour** is set in two places that must agree: `PROPERTIES` in
  `scripts/build_demo_snapshot.mjs` (then run `npm run demo:data`) and the
  colour table the sync script writes into `src/parts/p2_helpers.jsx`. They
  are the demo's own colours, chosen so none is a status colour (green, amber,
  orange, red) and each reads on both light and dark glass.
- **Cards** have depth: a second sheet of glass shows under each card's bottom
  edge, and on hover the card lifts, leans toward the pointer and takes its
  tone (a status colour, a house colour, otherwise the accent). A card sets its
  tone with `--tone`, and a faint permanent tint with `--wash`. The material is
  `glass-card` and `glass-tilt` in `src/index.css`; the pointer tracking is
  `src/components/glass/pointer-glass.ts`.
- **The photos.** Replace a file in `public/rooms/` with another of the same
  name (WebP, about 1920 px wide). `lounge` is the welcome screen and "All
  houses"; the other four are given to houses in the order they are listed.
  To add a fifth house photo, add its path to `HOUSE_ROOMS` in
  `src/components/glass/room-backdrop.tsx`.
- **The "Rent received" card** always shows the current month: what has come
  in against what is expected, a mark for how far through the month today is,
  and the split by house. It deliberately has no month switching and does not
  respond to the pointer. Looking back is the 12-month chart's job, where
  pointing at a month shows its figure in a small label. Both read the engine's
  income ledger.

The photos are from Unsplash, free to use under the Unsplash licence:

| File | Unsplash photo id |
| --- | --- |
| `lounge.webp` | `photo-1618221195710-dd6b41faaea6` |
| `sitting-room.webp` | `photo-1631679706909-1844bbd07221` |
| `bedroom.webp` | `photo-1522771739844-6a9f6d5f14af` |
| `kitchen.webp` | `photo-1556911220-bff31c812dba` |
| `flat.webp` | `photo-1502672260266-1c1ef2d93688` |

**Taking this look to the production system later.** Copy `src/index.css`,
`src/components/glass/`, `public/rooms/` and the files listed in
`demo-sync.keep` into the production repo, and add the two packages
(`npm install framer-motion @fontsource-variable/plus-jakarta-sans`). Nothing
in the look touches the billing engine or the database layer. Keep
production's own `login-screen.tsx`: the demo's has no real sign-in.

## Move the demo to a newer date

1. Produce a new export from the production database and save it as
   `demo-data/raw-export-YYYY-MM-DD.txt`. The format is described at the top of
   `scripts/build_demo_snapshot.mjs`. It must select no names, contact details,
   ID numbers or notes.
2. Optional but recommended: save the database's own totals next to it as
   `raw-export-YYYY-MM-DD.check.json` (copy the existing one for the shape).
3. `npm run demo:data` — builds `src/demo/snapshot.json` and refuses if the
   totals disagree.
4. `npm run demo:release`, then upload.

## If something looks wrong

- **A figure differs from production on the snapshot date** — run `npm test`.
  `src/demo/demoPortfolio.test.js` compares the demo's screens against the
  database's own totals and names the figure that is off.
- **A screen errors after a sync** — production started using a database
  feature the built-in one does not have yet. The error names it; add it in
  `src/demo/` (`query.js` for queries, `rpc.js` for database functions,
  `triggers.js` for automatic bookkeeping, `schema.js` for new columns).
