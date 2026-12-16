#!/usr/bin/env node
/**
 * BUILD THE DEMO'S BUILT-IN DATA  (demo-data/raw-export-*.txt → src/demo/snapshot.json)
 * ────────────────────────────────────────────────────────────────────────
 * The demo runs with no database: it ships a frozen copy of a real portfolio's
 * NUMBERS (rooms, rents, payment amounts and dates, coverage, statuses) with
 * every identity invented here.
 *
 * The raw export never contains a name, phone number, ID number, note or
 * property name — those columns are not selected when it is produced. This
 * script adds made-up tenant names, and names each property after a Harare suburb.
 *
 * ── RAW FORMAT (one section per line; dates are days since 2020-01-01) ──
 *   D=YYYY-MM-DD                       the day the export was taken ("today" in the demo)
 *   P=colour;colour;…                  one per property
 *   R=prop|room number|beds|rent|active;…
 *   S=room|status|check-in|check-out|coverage start|coverage end|daily rate|
 *     next due|billing anchor|data flag|month due|month paid|month status|created;…
 *   T=student|from room|to room|transfer date|created;…
 *   B=student:amount,date,method,cover start,cover end,days,apply mode,settles/…;…
 *
 * ── USAGE ──
 *   node scripts/build_demo_snapshot.mjs                 # newest demo-data/raw-export-*.txt
 *   node scripts/build_demo_snapshot.mjs --in <file>
 * ────────────────────────────────────────────────────────────────────────
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEMO = path.resolve(HERE, '..');
const DATA_DIR = path.join(DEMO, 'demo-data');
const OUT = path.join(DEMO, 'src', 'demo', 'snapshot.json');

const args = process.argv.slice(2);
const inIdx = args.indexOf('--in');

// ── Invented identities ─────────────────────────────────────────────────
// 53 first names × 47 surnames. The two lengths share no factor, so walking
// both lists in step gives 2,491 different pairs before any repeats.
const FIRST = [
  'Amara', 'Blessing', 'Chipo', 'Daniel', 'Emily', 'Farai', 'Grace', 'Hannah', 'Isaac', 'Jade', 'Kuda', 'Lisa',
  'Munashe', 'Naomi', 'Olivia', 'Panashe', 'Rudo', 'Simba', 'Tanaka', 'Vimbai', 'Wesley', 'Yolanda', 'Zara', 'Brian',
  'Chloe', 'Dylan', 'Ethan', 'Fiona', 'George', 'Heather', 'Ian', 'Julia', 'Kevin', 'Laura', 'Marcus', 'Nadia',
  'Oscar', 'Paula', 'Quentin', 'Rachel', 'Sean', 'Tina', 'Uma', 'Victor', 'Wendy', 'Xavier', 'Yusuf', 'Zoe', 'Aiden',
  'Bella', 'Tendai', 'Ruvimbo', 'Tafadzwa',
];
const LAST = [
  'Adams', 'Banda', 'Chirwa', 'Dube', 'Evans', 'Foster', 'Gumbo', 'Hughes', 'Ingram', 'Jones', 'Khumalo', 'Lawson',
  'Moyo', 'Ncube', 'Owusu', 'Phiri', 'Quinn', 'Reid', 'Sibanda', 'Turner', 'Underwood', 'Vance', 'Walsh', 'Young',
  'Zulu', 'Bennett', 'Carter', 'Daniels', 'Ellis', 'Frost', 'Gray', 'Hove', 'Irvine', 'Jacobs', 'Kamara', 'Lungu',
  'Mensah', 'Ndlovu', 'Osei', 'Palmer', 'Rowe', 'Shoko', 'Tembo', 'Usman', 'Vera', 'Wood', 'Zondo',
];
const fakeName = (i) => `${FIRST[(i * 7 + 11) % FIRST.length]} ${LAST[(i * 5 + 3) % LAST.length]}`;

// Houses are named after Harare suburbs, so local owners recognise them. The
// export uses the first four; the rest are spares for a bigger portfolio.
// Each demo house has its own colour. They are the demo's, not the client's: a
// set that is none of the status colours (green, amber, orange, red) and reads
// on both light and dark glass. Keep them in step with the table the sync
// script writes into src/parts/p2_helpers.jsx.
const PROPERTIES = [
  { name: 'Greystone Park', location: 'Harare', colour: '#2F7DE9' },
  { name: 'Mount Pleasant', location: 'Harare', colour: '#7C5CF0' },
  { name: 'Avondale', location: 'Harare', colour: '#BF3FD0' },
  { name: 'Borrowdale', location: 'Harare', colour: '#0E9A8A' },
  { name: 'Highlands', location: 'Harare', colour: '#4F5BD5' },
  { name: 'Belvedere', location: 'Harare', colour: '#0B8FB3' },
  { name: 'Marlborough', location: 'Harare', colour: '#9B4DCA' },
  { name: 'Hatfield', location: 'Harare', colour: '#3D8F6B' },
];

export const DEMO_USER_ID = '90000000-0000-4000-8000-000000000001';

// ── Helpers ─────────────────────────────────────────────────────────────
const EPOCH = Date.UTC(2020, 0, 1);
const day = (n) => (n === '' || n == null ? null : new Date(EPOCH + Number(n) * 86400000).toISOString().slice(0, 10));
const num = (v) => (v === '' || v == null ? null : Number(v));
const id = (prefix, i) => `${prefix}0000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`;
const compact = (row) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null && v !== undefined));
const METHOD = { '': 'Cash', E: 'EcoCash', B: 'Bank Transfer' };
const APPLY = { '': null, c: 'continue', f: 'fresh', a: 'auto' };

function newestRaw() {
  const files = fs.readdirSync(DATA_DIR).filter((f) => /^raw-export-.*\.txt$/.test(f)).sort();
  if (files.length === 0) throw new Error(`No raw-export-*.txt in ${DATA_DIR}`);
  return path.join(DATA_DIR, files[files.length - 1]);
}

function parseRaw(text) {
  const sections = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const eq = line.indexOf('=');
    sections[line.slice(0, eq)] = line.slice(eq + 1);
  }
  for (const k of ['D', 'P', 'R', 'S', 'T', 'B']) {
    if (!(k in sections)) throw new Error(`Raw export is missing its ${k}= line`);
  }
  return sections;
}

export function buildSnapshot(text) {
  const raw = parseRaw(text);
  const asOf = raw.D.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error(`Bad D= date: ${raw.D}`);
  const monthStart = `${asOf.slice(0, 7)}-01`;

  const colours = raw.P.split(';');
  if (colours.length > PROPERTIES.length) throw new Error('More properties than demo names — add names to PROPERTIES');
  const properties = colours.map((_clientColour, i) => ({
    id: id('a', i),
    name: PROPERTIES[i].name,
    location: PROPERTIES[i].location,
    color_accent: PROPERTIES[i].colour,
    created_at: '2026-01-05T08:00:00+00:00',
  }));

  const rooms = raw.R.split(';').map((line, i) => {
    const [pi, roomNumber, beds, rent, active] = line.split('|');
    return compact({
      id: id('b', i),
      property_id: properties[Number(pi)].id,
      room_number: roomNumber,
      bed_capacity: Number(beds),
      rent_per_bed: Number(rent),
      is_active: active === '0' ? false : null, // true is the table default
      created_at: '2026-01-05T08:00:00+00:00',
    });
  });

  const monthly_obligations = [];
  const students = raw.S.split(';').map((line, i) => {
    const f = line.split('|');
    if (f.length !== 14) throw new Error(`Student ${i}: expected 14 fields, got ${f.length}`);
    const [ri, st, checkIn, checkOut, covStart, covEnd, rate, nextDue, anchor, flag, due, paid, , created] = f;
    const status = { A: 'ACTIVE', V: 'VACATED', S: 'SUSPENDED' }[st];
    if (!status) throw new Error(`Student ${i}: unknown status ${st}`);
    const sid = id('c', i);
    if (due !== '') {
      const amountDue = Number(due);
      const amountPaid = Number(paid || 0);
      monthly_obligations.push({
        id: id('e', monthly_obligations.length),
        student_id: sid,
        month: monthStart,
        amount_due: amountDue,
        amount_paid: amountPaid,
        // Same rule the database uses (recalculate_student_balances).
        status: amountPaid >= amountDue ? 'PAID' : amountPaid > 0 ? 'PARTIAL' : 'OVERDUE',
      });
    }
    return compact({
      id: sid,
      full_name: fakeName(i),
      room_id: ri === '' ? null : rooms[Number(ri)].id,
      status,
      check_in_date: day(checkIn),
      check_out_date: day(checkOut),
      coverage_start: day(covStart),
      coverage_end: day(covEnd),
      daily_rate: num(rate),
      next_due_date: day(nextDue),
      billing_anchor_date: day(anchor),
      data_flags: flag || null,
      created_at: `${day(created)}T08:00:00+00:00`,
    });
  });

  const payments = [];
  for (const group of raw.B.split(';')) {
    const colon = group.indexOf(':');
    const si = Number(group.slice(0, colon));
    for (const p of group.slice(colon + 1).split('/')) {
      const [amount, date, method = '', cs = '', ce = '', days = '', apply = '', settles = ''] = p.split(',');
      if (!(method in METHOD)) throw new Error(`Unknown payment method code "${method}"`);
      const paymentDate = day(date);
      const seq = String(payments.length % 60).padStart(2, '0');
      payments.push(
        compact({
          id: id('d', payments.length),
          student_id: students[si].id,
          amount: Number(amount),
          payment_date: paymentDate,
          payment_method: METHOD[method],
          month_year: paymentDate.slice(0, 7),
          coverage_start_date: day(cs),
          coverage_end_date: day(ce),
          days_covered: num(days),
          apply_mode: APPLY[apply] ?? null,
          settles_payment_id: settles === '' ? null : id('d', Number(settles)),
          created_at: `${paymentDate < '1971' ? '2026-05-13' : paymentDate}T10:00:${seq}+00:00`,
        }),
      );
    }
  }

  const student_transfers = raw.T
    ? raw.T.split(';').map((line, i) => {
        const [si, from, to, date, created] = line.split('|');
        return compact({
          id: id('f', i),
          student_id: students[Number(si)].id,
          from_room_id: from === '' ? null : rooms[Number(from)].id,
          to_room_id: to === '' ? null : rooms[Number(to)].id,
          transfer_date: day(date),
          performed_by: DEMO_USER_ID,
          created_at: `${day(created)}T09:00:00+00:00`,
        });
      })
    : [];

  const profiles = [
    { id: DEMO_USER_ID, email: 'demo@propnest.app', full_name: 'Demo Admin', role: 'ADMIN', created_at: '2026-01-05T08:00:00+00:00' },
  ];
  const settings = [
    { key: 'system_name', value: 'PropNest' },
    { key: 'currency_symbol', value: '$' },
    { key: 'country_code', value: '' },
  ];

  return {
    meta: {
      asOf,
      note: 'Sample portfolio. Every name is invented; amounts, dates and rooms mirror a real portfolio on the asOf date.',
    },
    properties, rooms, students, payments, monthly_obligations, student_transfers, profiles, settings,
  };
}

/** Totals a person can check against the source system. */
export function controlTotals(snap) {
  const byMonth = {};
  for (const p of snap.payments) {
    const m = (byMonth[p.month_year] ||= { payments: 0, received: 0 });
    m.payments += 1;
    m.received += p.amount;
  }
  const count = (rows, pred) => rows.filter(pred).length;
  const asOf = snap.meta.asOf;
  const plusDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const weekOut = plusDays(asOf, 7);
  const roomById = new Map(snap.rooms.map((r) => [r.id, r]));
  const active = snap.students.filter((s) => s.status === 'ACTIVE');
  return {
    beds: snap.rooms.filter((r) => r.is_active !== false).reduce((a, r) => a + r.bed_capacity, 0),
    expectedRent: active.reduce((a, s) => a + (roomById.get(s.room_id)?.rent_per_bed || 0), 0),
    coverage: {
      overdue: count(active, (s) => s.coverage_end && s.coverage_end < asOf),
      endsToday: count(active, (s) => s.coverage_end === asOf),
      endsWithin7: count(active, (s) => s.coverage_end > asOf && s.coverage_end <= weekOut),
      endsLater: count(active, (s) => s.coverage_end > weekOut),
    },
    properties: snap.properties.length,
    rooms: snap.rooms.length,
    students: snap.students.length,
    active: count(snap.students, (s) => s.status === 'ACTIVE'),
    vacated: count(snap.students, (s) => s.status === 'VACATED'),
    roomless: count(snap.students, (s) => !s.room_id),
    payments: snap.payments.length,
    received: snap.payments.reduce((a, p) => a + p.amount, 0),
    transfers: snap.student_transfers.length,
    obligations: {
      OVERDUE: count(snap.monthly_obligations, (o) => o.status === 'OVERDUE'),
      PARTIAL: count(snap.monthly_obligations, (o) => o.status === 'PARTIAL'),
      PAID: count(snap.monthly_obligations, (o) => o.status === 'PAID'),
    },
    byMonth,
  };
}

function main() {
  const input = inIdx >= 0 ? path.resolve(args[inIdx + 1]) : newestRaw();
  const snap = buildSnapshot(fs.readFileSync(input, 'utf8'));
  const totals = controlTotals(snap);

  // If the export came with the source system's own totals, they must agree.
  const checkFile = input.replace(/\.txt$/, '.check.json');
  if (fs.existsSync(checkFile)) {
    const expected = JSON.parse(fs.readFileSync(checkFile, 'utf8'));
    const problems = [];
    const compare = (label, got, want) => {
      if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`${label}: built ${JSON.stringify(got)}, source says ${JSON.stringify(want)}`);
    };
    for (const [k, want] of Object.entries(expected)) {
      if (k === 'byMonth') {
        for (const [m, w] of Object.entries(want)) compare(`month ${m}`, totals.byMonth[m], w);
      } else compare(k, totals[k], want);
    }
    if (problems.length) {
      console.error('The built data does NOT match the source totals:\n  ' + problems.join('\n  '));
      process.exit(1);
    }
    console.log(`Checked against ${path.basename(checkFile)}: every total matches.`);
  } else {
    console.log('No .check.json next to the export — totals below are unchecked.');
  }

  const names = new Set(snap.students.map((s) => s.full_name));
  if (names.size !== snap.students.length) throw new Error('Invented names are not unique');

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(snap) + '\n');
  const kb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(`Wrote ${path.relative(DEMO, OUT)} (${kb} KB) from ${path.basename(input)} — demo date ${snap.meta.asOf}`);
  console.log(
    `  ${totals.properties} properties, ${totals.rooms} rooms, ${totals.students} tenants ` +
      `(${totals.active} active, ${totals.vacated} former), ${totals.payments} payments totalling $${totals.received.toLocaleString('en-US')}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`Could not build the demo data: ${e.message}`);
    process.exit(1);
  }
}
