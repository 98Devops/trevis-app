#!/usr/bin/env node
/**
 * LAST CHECK BEFORE THE DEMO GOES ONLINE  (run after `npm run build`)
 * ────────────────────────────────────────────────────────────────────────
 * Reads every file in dist/ — exactly what visitors download — and fails if it
 * finds anything that ties the demo to the client it was modelled on, or any
 * sign that the page would contact a database.
 *
 * Add to CLIENT_MARKERS whenever the client gains a new property, staff
 * address or trading name.
 * ────────────────────────────────────────────────────────────────────────
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

/** Lower-case. Matched case-insensitively anywhere in a file. */
const CLIENT_MARKERS = [
  // the client and their staff
  'trevis', 'daradi', 'africau.edu', 'tfrsuperfx', 'emerald campuses',
  // their properties
  'king fisher', 'the chase', 'madden', 'new house',
  // their database, and the retired demo database
  'zfjedblhcithvnjoqtwl', 'mrtpzmfogsfkwmixjmfa',
];

/** The demo must not carry a database address or key. */
const BACKEND_MARKERS = ['.supabase.co', 'supabase_anon_key', 'service_role'];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}

if (!fs.existsSync(DIST)) {
  console.error('No dist/ folder — run "npm run build" first.');
  process.exit(1);
}

const TEXT = /\.(html|js|mjs|css|json|map|txt|svg|xml|webmanifest)$|(^|[\\/])_(headers|redirects)$/i;
const problems = [];
let scanned = 0;
for (const file of walk(DIST)) {
  if (!TEXT.test(file)) continue;
  scanned += 1;
  const text = fs.readFileSync(file, 'utf8').toLowerCase();
  for (const marker of [...CLIENT_MARKERS, ...BACKEND_MARKERS]) {
    const at = text.indexOf(marker);
    if (at < 0) continue;
    const around = text.slice(Math.max(0, at - 40), at + marker.length + 40).replace(/\s+/g, ' ');
    problems.push(`${path.relative(DIST, file)}: "${marker}"  …${around}…`);
  }
}

if (problems.length) {
  console.error(`NOT safe to publish — ${problems.length} problem(s) in dist/:\n`);
  for (const p of problems) console.error('  ' + p);
  console.error('\nRemove the source of each one, rebuild, and run this again.');
  process.exit(1);
}
console.log(`dist/ is clean: ${scanned} files checked, no client names and no database address.`);
