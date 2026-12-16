#!/usr/bin/env node
/**
 * CLONE PRODUCTION → DEMO (anonymized)
 * ────────────────────────────────────────────────────────────────────────
 * Makes the DEMO database show the EXACT same KPIs as Trevis's production
 * system (Collected / Expected / Outstanding / Occupancy / status buckets),
 * by copying production's real data SHAPE — properties, rooms, rents,
 * payments and the derived coverage cache — while REPLACING every piece of
 * personal data with anonymized values.
 *
 * WHAT IS COPIED  (drives the numbers, no PII):
 *   • properties  — name/location/colour kept (business, not personal)
 *   • rooms       — room number / bed capacity / rent (verbatim)
 *   • students    — room, dates, status, data_flags, and the coverage cache
 *                   (coverage_start/end, daily_rate, next_due_date)
 *   • payments    — amount, date, method, month, and coverage stamps
 *
 * WHAT IS ANONYMIZED / DROPPED  (personal data):
 *   • student full_name        → deterministic fake name
 *   • student phone / national_id / emergency contacts   → null
 *   • ALL free-text notes (students + payments)          → null
 *   • created_by / recorded_by (auth.users FKs)          → null
 *
 * Because coverage stamps are copied verbatim and "today" is the same date
 * in both, the demo reproduces production's status counts with NO rebuild.
 *
 * ── ENV (service_role keys — set in the SHELL only, never commit) ──
 *   PROD_URL   (default https://zfjedblhcithvnjoqtwl.supabase.co)
 *   PROD_SERVICE_KEY   ← production service_role key (READ)
 *   DEMO_URL   (default https://mrtpzmfogsfkwmixjmfa.supabase.co)
 *   DEMO_SERVICE_KEY   ← demo service_role key (WRITE — wipes & reloads)
 *
 * ── USAGE ──
 *   node scripts/clone_prod_to_demo.mjs            # DRY RUN: read prod, report counts, write nothing
 *   node scripts/clone_prod_to_demo.mjs --apply    # WIPE demo tables and load the anonymized clone
 * ────────────────────────────────────────────────────────────────────────
 */
import { createClient } from '@supabase/supabase-js';
import readline from 'node:readline';

const APPLY = process.argv.includes('--apply');

const PROD_URL = process.env.PROD_URL || 'https://zfjedblhcithvnjoqtwl.supabase.co';
const DEMO_URL = process.env.DEMO_URL || 'https://mrtpzmfogsfkwmixjmfa.supabase.co';

/**
 * Ask for a secret on the terminal WITHOUT echoing the characters. Falls back
 * to a plain prompt if stdin is not a TTY. Returns the trimmed value.
 */
function promptHidden(label) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const onData = (buf) => {
      const ch = buf.toString();
      if (ch === '\n' || ch === '\r' || ch === '') { process.stdin.removeListener('data', onData); return; }
      // Re-draw the label only, so typed characters never appear on screen.
      process.stdout.write('\x1B[2K\x1B[200D' + label);
    };
    process.stdout.write(label);
    process.stdin.on('data', onData);
    rl.question('', (value) => { rl.close(); process.stdout.write('\n'); resolve(String(value).trim()); });
  });
}

/** Use the env var if present, else prompt (hidden). */
async function getKey(envName, label) {
  const fromEnv = process.env[envName];
  if (fromEnv && fromEnv.trim()) { console.log(`(using ${envName} from environment)`); return fromEnv.trim(); }
  const v = await promptHidden(label);
  if (!v) { console.error('No key entered — aborting.'); process.exit(1); }
  return v;
}

// Clients are created inside main() once the keys are known.
let prod = null;
let demo = null;

// ── Deterministic fake-name generator (stable across re-runs) ──
const FIRST = ['Amara','Blessing','Chipo','Daniel','Emily','Farai','Grace','Hannah','Isaac','Jade','Kuda','Lisa','Munashe','Naomi','Olivia','Panashe','Rudo','Simba','Tanaka','Vimbai','Wesley','Yolanda','Zara','Brian','Chloe','Dylan','Ethan','Fiona','George','Heather','Ian','Julia','Kevin','Laura','Marcus','Nadia','Oscar','Paula','Quentin','Rachel','Sean','Tina','Uma','Victor','Wendy','Xavier','Yusuf','Zoe','Aiden','Bella'];
const LAST = ['Adams','Banda','Chirwa','Dube','Evans','Foster','Gumbo','Hughes','Ingram','Jones','Khumalo','Lawson','Moyo','Ncube','Owusu','Phiri','Quinn','Reid','Sibanda','Turner','Underwood','Vance','Walsh','Young','Zulu','Bennett','Carter','Daniels','Ellis','Frost'];
const fakeName = (i) => `${FIRST[i % FIRST.length]} ${LAST[(i * 7 + 3) % LAST.length]}`;

const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

async function readAll(client, table, cols = '*') {
  const { data, error } = await client.from(table).select(cols).limit(100000);
  if (error) throw new Error(`read ${table}: ${error.message}`);
  return data || [];
}

async function main() {
  console.log(`MODE: ${APPLY ? 'APPLY (will wipe & reload demo)' : 'DRY RUN (no writes)'}`);
  console.log(`PROD: ${PROD_URL}`);
  console.log(`DEMO: ${DEMO_URL}\n`);

  // 0) Obtain keys (paste when prompted; input is hidden)
  const PROD_KEY = await getKey('PROD_SERVICE_KEY', 'Paste PRODUCTION service_role key (read): ');
  prod = createClient(PROD_URL, PROD_KEY, { auth: { persistSession: false } });
  if (APPLY) {
    const DEMO_KEY = await getKey('DEMO_SERVICE_KEY', 'Paste DEMO service_role key (write): ');
    demo = createClient(DEMO_URL, DEMO_KEY, { auth: { persistSession: false } });
  }
  console.log('');

  // 1) READ production
  const [properties, rooms, students, payments] = await Promise.all([
    readAll(prod, 'properties'),
    readAll(prod, 'rooms'),
    readAll(prod, 'students'),
    readAll(prod, 'payments'),
  ]);
  console.log(`Read from PROD → properties:${properties.length} rooms:${rooms.length} students:${students.length} payments:${payments.length}`);

  // 2) ANONYMIZE
  // Property names are anonymized to neutral DEMO names (Trevis's real property
  // names must not appear in a shareable demo). KPIs are unaffected — only the
  // label changes. Extra properties beyond the list fall back to "House N".
  const DEMO_PROPERTY_NAMES = ['Maple Court', 'Oakwood', 'Birchgate', 'Cedar House', 'Riverside House', 'Northgate', 'Elm Court', 'Willow House'];
  const anonProperties = properties.map((p, i) => ({
    id: p.id,
    name: DEMO_PROPERTY_NAMES[i] || `House ${i + 1}`,   // ← anonymized
    location: 'Riverside',                               // ← neutral, no real address
    color_accent: p.color_accent,
  }));
  const anonRooms = rooms.map((r) => ({
    id: r.id, property_id: r.property_id, room_number: r.room_number,
    bed_capacity: r.bed_capacity, rent_per_bed: r.rent_per_bed, notes: null,
  }));
  const anonStudents = students.map((s, i) => ({
    id: s.id,
    full_name: fakeName(i),                 // ← anonymized
    phone: null, national_id: null,          // ← PII dropped
    emergency_contact_name: null, emergency_contact_phone: null,
    room_id: s.room_id, check_in_date: s.check_in_date, check_out_date: s.check_out_date,
    payment_plan: s.payment_plan, status: s.status,
    notes: null, data_flags: s.data_flags,   // ← notes dropped, flags kept
    coverage_start: s.coverage_start, coverage_end: s.coverage_end,
    daily_rate: s.daily_rate, next_due_date: s.next_due_date,
    billing_anchor_date: s.billing_anchor_date,
    created_by: null,                        // ← auth FK dropped
  }));
  const anonPayments = payments.map((p) => ({
    id: p.id, student_id: p.student_id, amount: p.amount, payment_date: p.payment_date,
    payment_method: p.payment_method, receipt_number: null,
    month_year: p.month_year, notes: null,   // ← notes dropped
    coverage_start_date: p.coverage_start_date, coverage_end_date: p.coverage_end_date,
    days_covered: p.days_covered, recorded_by: null,
  }));

  // Quick reconciliation preview (what the demo dashboard should then show)
  const activeStudents = anonStudents.filter((s) => s.status === 'ACTIVE');
  const collected = payments.reduce((a, p) => a + Number(p.amount || 0), 0);
  console.log(`\nAnonymized. active students:${activeStudents.length}  total collected (all months):$${collected.toFixed(2)}`);
  console.log(`Sample fake names: ${anonStudents.slice(0, 4).map((s) => s.full_name).join(', ')}`);

  if (!APPLY) {
    console.log('\nDRY RUN complete — no changes written. Re-run with --apply to load the demo.');
    return;
  }

  // 3) WIPE demo (child → parent), then LOAD
  console.log('\nWiping demo tables…');
  for (const t of ['student_transfers', 'payments', 'monthly_obligations', 'students', 'rooms', 'properties']) {
    const { error } = await demo.from(t).delete().not('id', 'is', null);
    if (error && !/does not exist/i.test(error.message)) throw new Error(`wipe ${t}: ${error.message}`);
    console.log(`  cleared ${t}`);
  }

  const load = async (table, rows) => {
    for (const part of chunk(rows, 500)) {
      const { error } = await demo.from(table).insert(part);
      if (error) throw new Error(`load ${table}: ${error.message}`);
    }
    console.log(`  loaded ${rows.length} → ${table}`);
  };
  console.log('Loading anonymized clone…');
  await load('properties', anonProperties);
  await load('rooms', anonRooms);
  await load('students', anonStudents);
  await load('payments', anonPayments);

  console.log('\n✅ Done. The demo now mirrors production KPIs with anonymized identities.');
  console.log('   No coverage rebuild needed (coverage stamps were copied verbatim).');
}

main().catch((e) => { console.error('\n❌', e.message); process.exit(1); });
