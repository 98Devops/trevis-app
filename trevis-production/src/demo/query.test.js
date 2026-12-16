// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createDemoClient } from './client.js';
import { parseSelect } from './query.js';
import { installDemoClock } from './clock.js';

/**
 * The demo answers the app's queries from memory. These tests pin the parts of
 * the real API's behaviour the app depends on, using a tiny portfolio.
 */
const fixture = () => ({
  meta: { asOf: '2026-12-08' },
  profiles: [{ id: 'u1', email: 'demo@propnest.app', full_name: 'Demo Admin', role: 'ADMIN' }],
  properties: [
    { id: 'p1', name: 'Oakwood House', location: 'Town Centre', color_accent: '#22D3EE' },
    { id: 'p2', name: 'Birchgate', location: 'Riverside', color_accent: '#F59E0B' },
  ],
  rooms: [
    { id: 'r1', property_id: 'p1', room_number: 'Room 1', bed_capacity: 2, rent_per_bed: 110 },
    { id: 'r2', property_id: 'p1', room_number: 'Room 2', bed_capacity: 1, rent_per_bed: 150 },
    { id: 'r3', property_id: 'p2', room_number: 'Room 1', bed_capacity: 2, rent_per_bed: 130, is_active: false },
  ],
  students: [
    { id: 's1', full_name: 'Amara Banda', room_id: 'r1', status: 'ACTIVE', data_flags: 'OVER_CAPACITY' },
    { id: 's2', full_name: 'Brian Moyo', room_id: 'r1', status: 'VACATED', check_out_date: '2026-11-30' },
    { id: 's3', full_name: 'Chipo Dube', room_id: null, status: 'VACATED' },
    { id: 's4', full_name: 'Daniel Phiri', room_id: 'r3', status: 'VACATED' },
  ],
  payments: [
    { id: 'pay1', student_id: 's1', amount: 110, payment_date: '2026-11-03', month_year: '2026-11', created_at: '2026-11-03T10:00:00+00:00' },
    { id: 'pay2', student_id: 's1', amount: 110, payment_date: '2026-12-02', month_year: '2026-12', created_at: '2026-12-02T10:00:00+00:00' },
    { id: 'pay3', student_id: 's2', amount: 60, payment_date: '2026-11-05', month_year: '2026-11', created_at: '2026-11-05T10:00:00+00:00' },
    { id: 'pay4', student_id: 's3', amount: 130, payment_date: '2026-05-10', month_year: '2026-05', settles_payment_id: 'pay3', created_at: '2026-05-10T10:00:00+00:00' },
  ],
  monthly_obligations: [{ id: 'o1', student_id: 's1', month: '2026-12-01', amount_due: 110, amount_paid: 110, status: 'PAID' }],
  student_transfers: [{ id: 't1', student_id: 's4', from_room_id: 'r3', to_room_id: 'r1', transfer_date: '2026-06-01', performed_by: 'u1' }],
  settings: [{ key: 'currency_symbol', value: '$' }],
});

let db;
beforeEach(() => { db = createDemoClient(fixture()); });

describe('reading', () => {
  it('parses nested selects with aliases, hints and !inner', () => {
    const tree = parseSelect('id,\n from_room:rooms!from_room_id(room_number, properties!inner(name)), students ( * )');
    expect(tree.cols).toEqual([{ as: 'id', col: 'id' }]);
    expect(tree.embeds[0]).toMatchObject({ key: 'from_room', table: 'rooms', hint: 'from_room_id', inner: false });
    expect(tree.embeds[0].tree.embeds[0]).toMatchObject({ table: 'properties', inner: true });
    expect(tree.embeds[1].tree.all).toBe(true);
  });

  it('embeds children and parents to any depth', async () => {
    const { data, error } = await db.from('properties').select('*, rooms(*, students(id, full_name, payments(id, amount)))').order('name');
    expect(error).toBeNull();
    expect(data.map((p) => p.name)).toEqual(['Birchgate', 'Oakwood House']);
    const room1 = data[1].rooms.find((r) => r.room_number === 'Room 1');
    expect(room1.is_active).toBe(true); // table default
    expect(room1.students.map((s) => s.full_name)).toEqual(['Amara Banda', 'Brian Moyo']);
    expect(room1.students[0].payments).toEqual([{ id: 'pay1', amount: 110 }, { id: 'pay2', amount: 110 }]);
    expect(room1.students[0]).not.toHaveProperty('status'); // only the columns asked for
  });

  it('returns null for a to-one embed with nothing behind it', async () => {
    const { data } = await db.from('students').select('id, rooms(room_number)').eq('id', 's3').single();
    expect(data).toEqual({ id: 's3', rooms: null });
  });

  it('!inner drops parents whose embed is empty after filtering', async () => {
    const { data } = await db
      .from('students')
      .select('id, rooms!inner(id, is_active, properties(name))')
      .eq('rooms.is_active', true)
      .order('full_name');
    expect(data.map((s) => s.id)).toEqual(['s1', 's2']); // s3 has no room, s4's room is archived
    expect(data[0].rooms.properties).toEqual({ name: 'Oakwood House' });
  });

  it('a filter on a plain embed blanks the embed but keeps the parent', async () => {
    const { data } = await db.from('payments').select('id, students(id, status)').eq('students.status', 'ACTIVE').order('id');
    expect(data).toHaveLength(4);
    expect(data.find((p) => p.id === 'pay3').students).toBeNull();
    expect(data.find((p) => p.id === 'pay1').students).toEqual({ id: 's1', status: 'ACTIVE' });
  });

  it('follows the hinted foreign key when a table is referenced twice', async () => {
    const { data, error } = await db
      .from('student_transfers')
      .select('id, from_room:rooms!from_room_id(room_number, properties!inner(name)), to_room:rooms!to_room_id(room_number), performer:profiles!performed_by(full_name)')
      .eq('student_id', 's4');
    expect(error).toBeNull();
    expect(data[0].from_room).toEqual({ room_number: 'Room 1', properties: { name: 'Birchgate' } });
    expect(data[0].to_room).toEqual({ room_number: 'Room 1' });
    expect(data[0].performer).toEqual({ full_name: 'Demo Admin' });
  });

  it('applies the comparison filters with SQL null rules', async () => {
    const ids = async (q) => (await q).data.map((r) => r.id);
    expect(await ids(db.from('students').select('id').neq('status', 'VACATED'))).toEqual(['s1']);
    expect(await ids(db.from('students').select('id').is('room_id', null))).toEqual(['s3']);
    expect(await ids(db.from('students').select('id').not('data_flags', 'is', null))).toEqual(['s1']);
    expect(await ids(db.from('students').select('id').ilike('full_name', '%MOYO%'))).toEqual(['s2']);
    expect(await ids(db.from('payments').select('id').gt('payment_date', '2026-11-04').order('payment_date'))).toEqual(['pay3', 'pay2']);
    expect(await ids(db.from('payments').select('id').eq('amount', '110').gte('created_at', '2026-12-01T00:00:00.000Z'))).toEqual(['pay2']);
    // null never satisfies neq — a tenant with no flag is not "flag ≠ X"
    expect(await ids(db.from('students').select('id').neq('data_flags', 'SOMETHING'))).toEqual(['s1']);
  });

  it('orders, limits, and puts nulls last when ascending', async () => {
    const { data } = await db.from('students').select('id, check_out_date').order('check_out_date').limit(2);
    expect(data.map((s) => s.id)).toEqual(['s2', 's1']);
    const desc = await db.from('payments').select('id').order('payment_date', { ascending: false }).limit(1);
    expect(desc.data).toEqual([{ id: 'pay2' }]);
  });

  it('single() fails unless exactly one row matches', async () => {
    const none = await db.from('rooms').select('*').eq('id', 'nope').single();
    expect(none.data).toBeNull();
    expect(none.error.code).toBe('PGRST116');
    const many = await db.from('rooms').select('*').single();
    expect(many.error.code).toBe('PGRST116');
    const maybe = await db.from('rooms').select('*').eq('id', 'nope').maybeSingle();
    expect(maybe).toMatchObject({ data: null, error: null });
  });

  it('reports unknown tables, columns and relationships instead of guessing', async () => {
    expect((await db.from('nope').select('*')).error.code).toBe('PGRST205');
    expect((await db.from('rooms').select('colour')).error.code).toBe('42703');
    expect((await db.from('rooms').select('*, payments(*)')).error.code).toBe('PGRST200');
  });

  it('hands back copies, so callers cannot corrupt the store', async () => {
    const first = await db.from('rooms').select('*').eq('id', 'r1').single();
    first.data.rent_per_bed = 999;
    const again = await db.from('rooms').select('rent_per_bed').eq('id', 'r1').single();
    expect(again.data.rent_per_bed).toBe(110);
  });
});

describe('writing', () => {
  it('inserts with defaults and returns the row when asked', async () => {
    const { data, error } = await db
      .from('payments')
      .insert({ student_id: 's1', amount: '75', payment_date: '2026-12-08', month_year: '2026-12' })
      .select()
      .single();
    expect(error).toBeNull();
    expect(data.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(data.amount).toBe(75); // numeric column
    expect(data.payment_method).toBe('Cash');
    expect(data.created_at).toBeTruthy();
    const silent = await db.from('payments').insert({ student_id: 's1', amount: 5, payment_date: '2026-12-08' });
    expect(silent).toMatchObject({ data: null, error: null });
  });

  it('refuses a duplicate room number in the same property (23505)', async () => {
    const dup = await db.from('rooms').insert({ property_id: 'p1', room_number: 'Room 1', bed_capacity: 2, rent_per_bed: 100 }).select().single();
    expect(dup.error.code).toBe('23505');
    const fine = await db.from('rooms').insert({ property_id: 'p2', room_number: 'Room 2', bed_capacity: 2, rent_per_bed: 100 }).select().single();
    expect(fine.error).toBeNull();
  });

  it('rejects a column the table does not have', async () => {
    const { error } = await db.from('students').update({ nickname: 'x' }).eq('id', 's1');
    expect(error.code).toBe('PGRST204');
  });

  it('updates only the matching rows', async () => {
    const { data } = await db.from('students').update({ status: 'VACATED', check_out_date: '2026-12-08' }).eq('id', 's1').select().single();
    expect(data).toMatchObject({ id: 's1', status: 'VACATED', check_out_date: '2026-12-08' });
    expect(data.updated_at).toBeTruthy();
    const others = await db.from('students').select('id').is('check_out_date', null);
    expect(others.data.map((s) => s.id)).toEqual(['s3', 's4']);
  });

  it('keeps a generated balance in step', async () => {
    await db.from('monthly_obligations').update({ amount_paid: 40 }).eq('id', 'o1');
    const { data } = await db.from('monthly_obligations').select('balance').eq('id', 'o1').single();
    expect(data.balance).toBe(70);
  });

  it('deleting a room detaches its tenants and erases its transfers, as the database does', async () => {
    const { data } = await db.from('rooms').delete().eq('id', 'r3').select().single();
    expect(data.id).toBe('r3');
    expect((await db.from('students').select('room_id').eq('id', 's4').single()).data.room_id).toBeNull();
    expect((await db.from('student_transfers').select('id')).data).toEqual([]);
    expect((await db.from('payments').select('id')).data).toHaveLength(4); // payments are never touched
  });

  it('upserts settings by key', async () => {
    await db.from('settings').upsert({ key: 'currency_symbol', value: 'R' });
    await db.from('settings').upsert({ key: 'country_code', value: 'ZA' });
    const { data } = await db.from('settings').select('key, value').order('key');
    expect(data).toEqual([{ key: 'country_code', value: 'ZA' }, { key: 'currency_symbol', value: 'R' }]);
  });

  it('gives every client its own data', async () => {
    const other = createDemoClient(fixture());
    await db.from('payments').delete().eq('id', 'pay1');
    expect((await other.from('payments').select('id')).data).toHaveLength(4);
  });
});

describe('database functions', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 8, 10)); });
  afterEach(() => { vi.useRealTimers(); });

  it('moves a tenant, records the transfer, and refuses a full room', async () => {
    await db.auth.signInWithPassword({ email: 'x', password: 'y' });
    const full = await db.rpc('execute_student_transfer', { p_student_id: 's1', p_from_room_id: 'r1', p_to_room_id: 'r1', p_transfer_date: '2026-12-08' });
    expect(full.error.message).toBe('Transfer failed: Cannot transfer student to the same room');

    const moved = await db.rpc('execute_student_transfer', { p_student_id: 's1', p_from_room_id: 'r1', p_to_room_id: 'r2', p_transfer_date: '2026-12-08', p_reason: 'Quieter room' });
    expect(moved.error).toBeNull();
    expect(moved.data).toMatchObject({ obligation_updated: true, same_property: true });
    expect((await db.from('students').select('room_id').eq('id', 's1').single()).data.room_id).toBe('r2');
    expect((await db.from('monthly_obligations').select('amount_due').eq('id', 'o1').single()).data.amount_due).toBe(150);

    await db.from('students').insert({ id: 's5', full_name: 'Emily Reid', room_id: 'r1', status: 'ACTIVE' });
    const refused = await db.rpc('execute_student_transfer', { p_student_id: 's5', p_from_room_id: 'r1', p_to_room_id: 'r2', p_transfer_date: '2026-12-08' });
    expect(refused.error.message).toMatch(/Target room is full \(capacity: 1, occupied: 1\)/);
  });

  it('answers unknown functions the way the API does', async () => {
    const { error } = await db.rpc('no_such_function');
    expect(error.code).toBe('PGRST202');
  });
});

describe('sign-in', () => {
  it('opens the demo for anyone and tells listeners', async () => {
    const events = [];
    db.auth.onAuthStateChange((event) => events.push(event));
    expect((await db.auth.getSession()).data.session).toBeNull();
    expect((await db.rpc('get_my_profile')).data).toBeNull();

    const { data, error } = await db.auth.signInWithPassword({ email: 'anyone@example.com', password: 'anything' });
    expect(error).toBeNull();
    expect(data.user.email).toBe('demo@propnest.app');
    expect((await db.rpc('get_my_profile')).data).toMatchObject({ role: 'ADMIN', full_name: 'Demo Admin' });

    await db.auth.signOut();
    await new Promise((r) => setTimeout(r, 5));
    expect(events).toEqual(['SIGNED_IN', 'SIGNED_OUT']);
    expect((await db.auth.getUser()).data.user).toBeNull();
  });
});

describe('the pinned calendar', () => {
  const RealDate = globalThis.Date;
  afterEach(() => { globalThis.Date = RealDate; });

  it('makes "today" the snapshot date while leaving explicit dates alone', () => {
    installDemoClock('2026-12-08');
    const today = new Date();
    expect([today.getFullYear(), today.getMonth(), today.getDate()]).toEqual([2026, 11, 8]);
    expect(new Date(Date.now()).getDate()).toBe(8);
    expect(today instanceof Date).toBe(true);
    expect(new Date(2025, 0, 15).getFullYear()).toBe(2025);
    expect(new Date('2026-05-01T00:00:00Z').toISOString()).toBe('2026-05-01T00:00:00.000Z');
    expect(typeof Date()).toBe('string');
    expect(Date.UTC(2020, 0, 1)).toBe(RealDate.UTC(2020, 0, 1));
  });

  it('keeps the real time of day', () => {
    const real = new RealDate();
    installDemoClock('2026-12-08');
    expect(Math.abs(new Date().getHours() - real.getHours())).toBeLessThanOrEqual(1);
  });

  it('does nothing without a valid date', () => {
    expect(installDemoClock('')).toBeNull();
    expect(globalThis.Date).toBe(RealDate);
  });
});

describe('refunds and costs tables', () => {
  it('embeds the tenant on a refund and the house on a cost', async () => {
    await db.from('refunds').insert({ student_id: 's2', property_id: 'p1', amount: '18.33', refund_date: '2026-11-30' });
    await db.from('costs').insert({ kind: 'fixed', amount: 60, category: 'Internet', property_id: 'p1', cost_date: '2026-05-01' });
    const refund = (await db.from('refunds').select('amount, method, students(full_name), properties(name)').single()).data;
    expect(refund).toEqual({ amount: 18.33, method: 'Cash', students: { full_name: 'Brian Moyo' }, properties: { name: 'Oakwood House' } });
    const cost = (await db.from('costs').select('kind, amount, ends_on, properties(name)').single()).data;
    expect(cost).toEqual({ kind: 'fixed', amount: 60, ends_on: null, properties: { name: 'Oakwood House' } });
  });

  it('a tenant with a refund on record cannot be erased (23503), and nothing is removed', async () => {
    await db.from('refunds').insert({ student_id: 's2', amount: 20, refund_date: '2026-11-30' });
    const { error } = await db.from('students').delete().eq('id', 's2');
    expect(error.code).toBe('23503');
    expect((await db.from('students').select('id').eq('id', 's2')).data).toHaveLength(1);
    expect((await db.from('payments').select('id').eq('student_id', 's2')).data).toHaveLength(1);
    // A tenant with no refund is still erased with their payments, as before.
    expect((await db.from('students').delete().eq('id', 's3')).error).toBeNull();
    expect((await db.from('payments').select('id').eq('student_id', 's3')).data).toEqual([]);
  });
});
