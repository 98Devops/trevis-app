#!/usr/bin/env node
/**
 * SYNC THE DEMO'S CODE FROM THE PRODUCTION REPO
 * ────────────────────────────────────────────────────────────────────────
 * Copies the app source from the production repo (PropNest) into this demo
 * repo, so the demo has the same features and the same billing engine.
 *
 * What is NOT copied (the demo's own files):
 *   • src/demo/**                      the built-in data layer and its snapshot
 *   • src/components/glass/**          the glass look's own components
 *   • src/lib/supabase.js              points the app at the built-in data
 *   • src/components/propnest/login-screen.tsx   the demo's one-click entry
 *   • anything listed in demo-sync.keep (one path per line) — put a file there
 *     once you have restyled it, so a later sync never overwrites your design
 *
 * What is CLEANED on the way in: anything that names the client (their staff
 * e-mail allow-list, their property names). The script STOPS if one of those
 * clean-ups no longer matches, rather than copying client details silently.
 *
 * ── USAGE ──
 *   node scripts/sync_from_production.mjs --dry          # report only
 *   node scripts/sync_from_production.mjs                # copy everything
 *   node scripts/sync_from_production.mjs --engine-only  # services + lib only
 *   node scripts/sync_from_production.mjs --include-untracked
 *       also copy NEW files production has not committed yet — for trying a
 *       feature in the demo before it ships. (Edits to files production
 *       already tracks are always copied, committed or not.)
 *   node scripts/sync_from_production.mjs --from D:/path/to/PropNest
 * ────────────────────────────────────────────────────────────────────────
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEMO = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const ENGINE_ONLY = args.includes('--engine-only');
const INCLUDE_UNTRACKED = args.includes('--include-untracked');
const fromIdx = args.indexOf('--from');
const PROD = path.resolve(
  fromIdx >= 0 ? args[fromIdx + 1] : process.env.PROPNEST_DIR || path.join(DEMO, '..', '..', '..', 'PropNest'),
);

/** Files that belong to the demo and are never overwritten. */
const PROTECTED = [
  /^src\/demo\//,
  /^src\/components\/glass\//, // the glass look's own components
  /^src\/lib\/supabase\.js$/,
  /^src\/components\/propnest\/login-screen\.tsx$/,
];

/** Production-only files that mean nothing without the real database. */
const NOT_FOR_DEMO = [
  /^src\/services\/rpcContract\.test\.js$/, // checks SQL grants in supabase/, which the demo does not use
];

/** Engine-only mode: the billing engine and helpers, no screens. */
const ENGINE = [/^src\/services\//, /^src\/lib\//];

/**
 * Clean-ups applied to a copied file. Each must match exactly once (or
 * `times` times), or the sync stops: a silent miss would ship the client's
 * details in the demo.
 */
const SCRUBS = {
  'src/parts/p1_imports_context.jsx': [
    {
      why: 'staff e-mail allow-list (client and owner addresses)',
      find: /const ALLOWED_EMAILS = \[[\s\S]*?\];/,
      replace: 'const ALLOWED_EMAILS = []; // demo build: no staff list (see OPEN_DEMO)',
    },
    {
      why: 'demo is always open — it holds sample data only',
      find: /const OPEN_DEMO = String\(import\.meta\.env\.VITE_DEMO_MODE \|\| ""\)\.toLowerCase\(\) === "open";/,
      replace: 'const OPEN_DEMO = true; // demo build: built-in sample data, anyone may look around',
    },
  ],
  'src/lib/brand.ts': [
    {
      why: "the demo's own product name",
      find: /\?\.trim\(\) \|\| "PropNest";/,
      replace: '?.trim() || "Monopoly ZW";',
    },
  ],
  'src/lib/tenantRecordHtml.test.ts': [
    {
      // The test checks the OTHER brand's name never appears on this build's
      // paper. Its sample staff member is named after the other brand, which
      // only works on production's build — rename the sample person here.
      why: 'sample staff name that collides with the brand check on the demo build',
      find: /performedBy: "Trevis"/,
      replace: 'performedBy: "Sam"',
      times: 2,
    },
  ],
  'src/parts/p2_helpers.jsx': [
    {
      why: "the client's property names (accent colour table)",
      find: /prop: \{[\s\S]*?\r?\n {2}\}\r?\n\};/,
      replace: [
        'prop: {',
        '    "Greystone Park": { accent:"#2F7DE9", dim:"#2F7DE918" },',
        '    "Mount Pleasant": { accent:"#7C5CF0", dim:"#7C5CF018" },',
        '    "Avondale":       { accent:"#BF3FD0", dim:"#BF3FD018" },',
        '    "Borrowdale":     { accent:"#0E9A8A", dim:"#0E9A8A18" },',
        '  }',
        '};',
      ].join('\n'),
    },
    {
      why: 'area shown for a house with no location set',
      find: /prop\.location \|\| '[^']*'/,
      replace: "prop.location || 'Harare'",
    },
  ],
};

const posix = (p) => p.split(path.sep).join('/');
const isProtected = (rel) => PROTECTED.some((re) => re.test(rel));

function readKeepList() {
  const file = path.join(DEMO, 'demo-sync.keep');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map(posix);
}

function trackedSourceFiles() {
  // Tracked files; with --include-untracked also new files that git is not
  // ignoring. Ignored files (.env and the like) are never copied.
  const extra = INCLUDE_UNTRACKED ? ['--cached', '--others', '--exclude-standard'] : [];
  const out = execFileSync('git', ['-C', PROD, 'ls-files', ...extra, 'src'], { encoding: 'utf8' });
  return [...new Set(out.split(/\r?\n/).filter(Boolean).map(posix))];
}

function scrub(rel, text) {
  const rules = SCRUBS[rel];
  if (!rules) return text;
  let out = text;
  for (const rule of rules) {
    const all = new RegExp(rule.find.source, rule.find.flags.replace('g', '') + 'g');
    const matches = out.match(all) || [];
    const expected = rule.times ?? 1;
    if (matches.length !== expected) {
      throw new Error(
        `Clean-up for ${rel} (${rule.why}) matched ${matches.length} times, expected ${expected}.\n` +
          'Production changed that code — update SCRUBS in scripts/sync_from_production.mjs before syncing.',
      );
    }
    out = out.replace(all, rule.replace);
  }
  // Keep the file's own line endings.
  if (text.includes('\r\n')) out = out.replace(/\r?\n/g, '\r\n');
  return out;
}

function main() {
  if (!fs.existsSync(path.join(PROD, 'src'))) {
    console.error(`Production repo not found at ${PROD}. Pass --from <path> or set PROPNEST_DIR.`);
    process.exit(1);
  }
  const keep = new Set(readKeepList());
  const files = trackedSourceFiles()
    .filter((rel) => !NOT_FOR_DEMO.some((re) => re.test(rel)))
    .filter((rel) => (ENGINE_ONLY ? ENGINE.some((re) => re.test(rel)) : true));

  const changed = [];
  const added = [];
  const skipped = [];
  for (const rel of files) {
    if (isProtected(rel) || keep.has(rel)) {
      skipped.push(rel);
      continue;
    }
    const src = path.join(PROD, rel);
    const dst = path.join(DEMO, rel);
    let next = fs.readFileSync(src);
    if (SCRUBS[rel]) next = Buffer.from(scrub(rel, next.toString('utf8')), 'utf8');
    const exists = fs.existsSync(dst);
    // Same text with different line endings is not a change.
    const sameText = (a, b) => a.equals(b) || a.toString('utf8').replace(/\r\n/g, '\n') === b.toString('utf8').replace(/\r\n/g, '\n');
    if (exists && sameText(fs.readFileSync(dst), next)) continue;
    (exists ? changed : added).push(rel);
    if (!DRY) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, next);
    }
  }

  // Dependencies: take production's versions, keep the demo's own scripts and
  // the packages only the demo's look needs (the font, the motion library).
  const prodPkg = JSON.parse(fs.readFileSync(path.join(PROD, 'package.json'), 'utf8'));
  const demoPkgPath = path.join(DEMO, 'package.json');
  const demoPkg = JSON.parse(fs.readFileSync(demoPkgPath, 'utf8'));
  const depsBefore = JSON.stringify([demoPkg.dependencies, demoPkg.devDependencies]);
  const merged = (prod = {}, demo = {}) => {
    const all = { ...demo, ...prod };
    return Object.fromEntries(Object.keys(all).sort().map((name) => [name, all[name]]));
  };
  demoPkg.dependencies = merged(prodPkg.dependencies, demoPkg.dependencies);
  demoPkg.devDependencies = merged(prodPkg.devDependencies, demoPkg.devDependencies);
  const depsChanged = depsBefore !== JSON.stringify([demoPkg.dependencies, demoPkg.devDependencies]);
  if (depsChanged && !DRY) fs.writeFileSync(demoPkgPath, JSON.stringify(demoPkg, null, 2) + '\n');

  const verb = DRY ? 'would be' : 'were';
  console.log(`Production: ${PROD}`);
  console.log(`${changed.length} file(s) ${verb} updated, ${added.length} ${verb} added, ${skipped.length} kept as the demo's own.`);
  for (const f of changed) console.log(`  updated  ${f}`);
  for (const f of added) console.log(`  added    ${f}`);
  for (const f of skipped) console.log(`  kept     ${f}`);
  if (depsChanged) console.log(`package.json dependencies ${verb} updated — run "npm install".`);
  if (!DRY) console.log('\nNext: npm install (if dependencies changed), then npm run release-gate.');
}

try {
  main();
} catch (e) {
  console.error(`\nSync stopped: ${e.message}`);
  process.exit(1);
}
