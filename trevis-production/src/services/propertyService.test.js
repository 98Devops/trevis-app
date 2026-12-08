// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getProperties, removeRoom, addRoom } from './propertyService.js';

vi.mock('../lib/supabase', () => ({
  supabase: { from: vi.fn() },
  isConfigured: true,
}));

const { supabase } = await import('../lib/supabase');

/** A PostgREST-style builder: every method chains, and awaiting it yields `result`. */
function chain(result) {
  const c = {};
  for (const m of ['select', 'eq', 'neq', 'is', 'order', 'update', 'delete', 'insert']) c[m] = vi.fn(() => c);
  c.single = vi.fn(() => Promise.resolve(result));
  c.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return c;
}

/** Route supabase.from(table) to a queue of builders per table. */
function route(tables) {
  const calls = [];
  supabase.from.mockImplementation((table) => {
    const next = tables[table]?.shift();
    if (!next) throw new Error(`Unexpected query on ${table}`);
    calls.push({ table, builder: next });
    return next;
  });
  return calls;
}

beforeEach(() => { vi.clearAllMocks(); });

describe('getProperties — the income ledger survives removed rooms', () => {
  const rows = () => [{
    id: 'p1', name: 'King Fisher',
    rooms: [
      { id: 'r1', room_number: 'Room 1', is_active: true, students: [] },
      { id: 'r9', room_number: 'Room 9', is_active: false, students: [{ id: 'z', status: 'VACATED', payments: [{ id: 'z1', amount: 130 }] }] },
    ],
  }];

  it('hides removed rooms from the room list but keeps them for the ledger', async () => {
    route({ properties: [chain({ data: rows(), error: null })], students: [chain({ data: [], error: null })] });

    const { data, error } = await getProperties();

    expect(error).toBeNull();
    expect(data[0].rooms.map((r) => r.id)).toEqual(['r1']);
    expect(data[0].inactive_rooms.map((r) => r.id)).toEqual(['r9']);
    expect(data[0].inactive_rooms[0].students[0].payments).toHaveLength(1);
  });

  it('also returns tenants whose room no longer exists, with their payments', async () => {
    const orphan = { id: 'o', full_name: 'Tenant o', status: 'VACATED', payments: [{ id: 'o1', amount: 130, payment_date: '2026-05-10' }] };
    const calls = route({ properties: [chain({ data: rows(), error: null })], students: [chain({ data: [orphan], error: null })] });

    const { unallocated } = await getProperties();

    expect(unallocated).toEqual([orphan]);
    const studentsQuery = calls.find((c) => c.table === 'students').builder;
    expect(studentsQuery.is).toHaveBeenCalledWith('room_id', null);
  });

  it('reports an error instead of silently under-counting when the room-less tenants cannot be read', async () => {
    route({ properties: [chain({ data: rows(), error: null })], students: [chain({ data: null, error: { message: 'boom' } })] });

    const { error } = await getProperties();

    expect(error).toEqual({ message: 'boom' });
  });
});

describe('removeRoom — never detaches payment history', () => {
  it('refuses while a tenant still occupies the room', async () => {
    const calls = route({ students: [chain({ data: [{ id: 's1', status: 'ACTIVE' }, { id: 's2', status: 'VACATED' }], error: null })] });

    const { error } = await removeRoom('r1');

    expect(error.message).toMatch(/Cannot remove room/);
    expect(calls).toHaveLength(1); // nothing was written
  });

  it('archives (does not delete) a room that former tenants paid rent in', async () => {
    const rooms = chain({ data: { id: 'r1', is_active: false }, error: null });
    route({ students: [chain({ data: [{ id: 's2', status: 'VACATED' }], error: null })], rooms: [rooms] });

    const { error, archived } = await removeRoom('r1');

    expect(error).toBeNull();
    expect(archived).toBe(true);
    expect(rooms.update).toHaveBeenCalledWith({ is_active: false });
    expect(rooms.eq).toHaveBeenCalledWith('id', 'r1');
    expect(rooms.delete).not.toHaveBeenCalled();
  });

  it('deletes a room nobody has ever lived in', async () => {
    const rooms = chain({ data: { id: 'r1' }, error: null });
    route({ students: [chain({ data: [], error: null })], rooms: [rooms] });

    const { error, archived } = await removeRoom('r1');

    expect(error).toBeNull();
    expect(archived).toBe(false);
    expect(rooms.delete).toHaveBeenCalled();
    expect(rooms.update).not.toHaveBeenCalled();
  });
});

describe('addRoom — a removed room number can be used again', () => {
  it('inserts a new room normally', async () => {
    const insert = chain({ data: { id: 'r2' }, error: null });
    const calls = route({ rooms: [insert] });

    const { data, error } = await addRoom('p1', 'Room 2', 2, 110, null);

    expect(error).toBeNull();
    expect(data).toEqual({ id: 'r2' });
    expect(calls).toHaveLength(1);
  });

  it('brings back the archived room when its number is added again', async () => {
    const insert = chain({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } });
    const revive = chain({ data: { id: 'r9', is_active: true }, error: null });
    route({ rooms: [insert, revive] });

    const { data, error } = await addRoom('p1', 'Room 9', 3, 150, 'back in use');

    expect(error).toBeNull();
    expect(data).toEqual({ id: 'r9', is_active: true });
    expect(revive.update).toHaveBeenCalledWith({ is_active: true, bed_capacity: 3, rent_per_bed: 150, notes: 'back in use' });
    expect(revive.eq).toHaveBeenCalledWith('property_id', 'p1');
    expect(revive.eq).toHaveBeenCalledWith('room_number', 'Room 9');
    expect(revive.eq).toHaveBeenCalledWith('is_active', false);
  });

  it('still reports a genuine duplicate of a room that is in use', async () => {
    const dup = { code: '23505', message: 'duplicate key value violates unique constraint' };
    const insert = chain({ data: null, error: dup });
    const revive = chain({ data: null, error: { code: 'PGRST116', message: 'no rows' } });
    route({ rooms: [insert, revive] });

    const { data, error } = await addRoom('p1', 'Room 1', 2, 110, null);

    expect(data).toBeNull();
    expect(error).toEqual(dup);
  });
});
