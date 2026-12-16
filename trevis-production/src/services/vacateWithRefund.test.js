import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { vacateWithRefund } from './vacateWithRefund.js';
import { refundError } from './refundService.js';
import { costError } from './costService.js';
import { removeStudent } from './studentService.js';

vi.mock('../lib/supabase', () => ({
  supabase: { from: vi.fn() },
  isConfigured: true,
}));
const { supabase } = await import('../lib/supabase');

const refund = { propertyId: 'house-1', amount: 50, refundDate: '2026-06-15', method: 'Cash' };

describe('vacateWithRefund — vacate first, refund second', () => {
  it('no refund asked for: vacates and never touches refunds', async () => {
    const removeStudent = vi.fn().mockResolvedValue({ data: {}, error: null });
    const recordRefund = vi.fn();
    const out = await vacateWithRefund({ tenantId: 't1', leftOn: '2026-06-15' }, { removeStudent, recordRefund });
    expect(out).toEqual({ vacated: true, error: null, refundRecorded: false, refundError: null });
    expect(removeStudent).toHaveBeenCalledWith('t1', '2026-06-15');
    expect(recordRefund).not.toHaveBeenCalled();
  });

  it('vacates, then records the refund against that tenant', async () => {
    const calls = [];
    const removeStudent = vi.fn(async () => { calls.push('vacate'); return { data: {}, error: null }; });
    const recordRefund = vi.fn(async () => { calls.push('refund'); return { data: {}, error: null }; });
    const out = await vacateWithRefund({ tenantId: 't1', leftOn: '2026-06-15', refund }, { removeStudent, recordRefund });
    expect(out).toEqual({ vacated: true, error: null, refundRecorded: true, refundError: null });
    expect(calls).toEqual(['vacate', 'refund']);
    expect(recordRefund).toHaveBeenCalledWith({ ...refund, studentId: 't1' });
  });

  it('the vacate fails: nothing is refunded', async () => {
    const removeStudent = vi.fn().mockResolvedValue({ data: null, error: { message: 'row is locked' } });
    const recordRefund = vi.fn();
    const out = await vacateWithRefund({ tenantId: 't1', leftOn: '2026-06-15', refund }, { removeStudent, recordRefund });
    expect(out).toEqual({ vacated: false, error: 'row is locked', refundRecorded: false, refundError: null });
    expect(recordRefund).not.toHaveBeenCalled();
  });

  it('the refund fails to save: the tenant stays vacated and the failure is reported', async () => {
    const removeStudent = vi.fn().mockResolvedValue({ data: {}, error: null });
    const recordRefund = vi.fn().mockResolvedValue({ data: null, error: { message: 'permission denied for table refunds' } });
    const out = await vacateWithRefund({ tenantId: 't1', leftOn: '2026-06-15', refund }, { removeStudent, recordRefund });
    expect(out).toEqual({ vacated: true, error: null, refundRecorded: false, refundError: 'permission denied for table refunds' });
    expect(removeStudent).toHaveBeenCalledTimes(1);
  });

  it('the refund call throws (network drop): still vacated, still reported', async () => {
    const removeStudent = vi.fn().mockResolvedValue({ data: {}, error: null });
    const recordRefund = vi.fn().mockRejectedValue(new Error('Failed to fetch'));
    const out = await vacateWithRefund({ tenantId: 't1', refund }, { removeStudent, recordRefund });
    expect(out).toEqual({ vacated: true, error: null, refundRecorded: false, refundError: 'Failed to fetch' });
  });
});

describe('removeStudent — the leaving date', () => {
  let updates;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 20, 10, 0, 0));
    updates = [];
    supabase.from.mockImplementation(() => {
      const chain = {
        update: vi.fn((values) => { updates.push(values); return chain; }),
        eq: vi.fn(() => chain),
        select: vi.fn(() => chain),
        single: vi.fn().mockResolvedValue({ data: { id: 't1' }, error: null }),
        // The second write (clearing the coverage cache) is awaited directly.
        then: (resolve) => resolve({ error: null }),
      };
      return chain;
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

  it('no date given: stamps today, as it always has', async () => {
    const { error } = await removeStudent('t1');
    expect(error).toBeNull();
    expect(updates[0]).toEqual({ check_out_date: '2026-06-20', status: 'VACATED' });
  });

  it('a past leaving date is written to check_out_date', async () => {
    const { error } = await removeStudent('t1', '2026-06-15');
    expect(error).toBeNull();
    expect(updates[0]).toEqual({ check_out_date: '2026-06-15', status: 'VACATED' });
  });

  it('still clears the paid-through fields and nothing else', async () => {
    await removeStudent('t1', '2026-06-15');
    expect(updates[1]).toEqual({ coverage_start: null, coverage_end: null, daily_rate: null, next_due_date: null });
    expect(updates).toHaveLength(2);
  });

  it('a future leaving date is refused and nothing is written', async () => {
    const { error } = await removeStudent('t1', '2026-06-21');
    expect(error?.message).toBe('The leaving date cannot be in the future.');
    expect(updates).toHaveLength(0);
  });

  it('a malformed date is refused and nothing is written', async () => {
    const { error } = await removeStudent('t1', '15/06/2026');
    expect(error?.message).toBe('The leaving date is not a valid date.');
    expect(updates).toHaveLength(0);
  });
});

describe('refundError — checks before a refund is saved', () => {
  const today = new Date(2026, 5, 20);
  const ok = { amount: 50, refundDate: '2026-06-20', limit: 100, today };

  it('accepts a refund within what the tenant paid', () => {
    expect(refundError(ok)).toBeNull();
    expect(refundError({ ...ok, amount: 100 })).toBeNull();
  });

  it('refuses zero, negative and non-numeric amounts', () => {
    for (const amount of [0, -5, Number.NaN]) {
      expect(refundError({ ...ok, amount })).toBe('Enter a refund amount above zero.');
    }
  });

  it('refuses more than the tenant has paid, and says the most allowed', () => {
    expect(refundError({ ...ok, amount: 100.01 })).toBe('That is more than this tenant has paid. The most that can be refunded is $100.00.');
  });

  it('refuses a future or missing refund date', () => {
    expect(refundError({ ...ok, refundDate: '2026-06-21' })).toBe('The refund date cannot be in the future.');
    expect(refundError({ ...ok, refundDate: '' })).toBe('Enter the date the refund was paid.');
  });

  it('refuses a tenant who has not left', () => {
    expect(refundError({ ...ok, status: 'ACTIVE' })).toBe('Refunds are for tenants who have left. Vacate the tenant first.');
    expect(refundError({ ...ok, status: 'VACATED' })).toBeNull();
  });
});

describe('costError — checks before a cost is saved', () => {
  const ok = { kind: 'variable', amount: 400, category: 'Repairs and maintenance', costDate: '2026-12-05' };

  it('accepts a variable cost and a fixed cost with or without an end', () => {
    expect(costError(ok)).toBeNull();
    expect(costError({ ...ok, kind: 'fixed' })).toBeNull();
    expect(costError({ ...ok, kind: 'fixed', endsOn: '2027-03-31' })).toBeNull();
  });

  it('refuses a missing kind, amount, category or date', () => {
    expect(costError({ ...ok, kind: 'monthly' })).toBe('Choose fixed or variable.');
    expect(costError({ ...ok, amount: 0 })).toBe('Enter an amount above zero.');
    expect(costError({ ...ok, category: 'Petrol' })).toBe('Choose a category.');
    expect(costError({ ...ok, costDate: '' })).toBe('Enter the date it was paid.');
    expect(costError({ ...ok, kind: 'fixed', costDate: '' })).toBe('Enter the month it starts.');
  });

  it('an end date is for fixed costs only and cannot come before the start', () => {
    expect(costError({ ...ok, endsOn: '2027-01-31' })).toBe('Only a fixed cost can have an end date.');
    expect(costError({ ...ok, kind: 'fixed', endsOn: '2026-11-30' })).toBe('The end date cannot be before the start.');
  });
});
