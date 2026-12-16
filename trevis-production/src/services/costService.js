/**
 * Cost service — the only code that reads and writes the `costs` table.
 *
 * A cost is fixed (its amount repeats every month until ended) or variable
 * (counts once). How a cost counts in a month lives in moneyLedger.js, not
 * here. Admin only (enforced by the database).
 * See docs/superpowers/specs/2026-12-08-refunds-and-costs-design.md.
 */

import { supabase, isConfigured } from '../lib/supabase';
import { reportError } from '../lib/sentry.js';
import { COST_CATEGORIES, COST_KINDS } from './moneyLedger.js';

const COLUMNS = 'id, kind, amount, category, description, property_id, cost_date, ends_on, recorded_by, created_at, updated_at';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Every cost on record, newest first. */
export async function getCosts() {
  if (!isConfigured) return { data: [], error: null };
  const { data, error } = await supabase
    .from('costs')
    .select(COLUMNS)
    .order('cost_date', { ascending: false })
    .order('created_at', { ascending: false });
  return { data: (data || []).map((c) => ({ ...c, amount: Number(c.amount) })), error };
}

/**
 * Check a cost before it is saved. Returns a message, or null when it is fine.
 * @param {{kind:string, amount:number|string, category:string, costDate:string, endsOn?:string|null}} cost
 */
export function costError({ kind, amount, category, costDate, endsOn = null }) {
  if (!COST_KINDS.includes(kind)) return 'Choose fixed or variable.';
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return 'Enter an amount above zero.';
  if (!COST_CATEGORIES.includes(category)) return 'Choose a category.';
  if (!DAY.test(String(costDate || ''))) return kind === 'fixed' ? 'Enter the month it starts.' : 'Enter the date it was paid.';
  if (endsOn) {
    if (kind !== 'fixed') return 'Only a fixed cost can have an end date.';
    if (!DAY.test(String(endsOn))) return 'Enter a valid end date.';
    if (endsOn < costDate) return 'The end date cannot be before the start.';
  }
  return null;
}

const toRow = ({ kind, amount, category, description = null, propertyId = null, costDate, endsOn = null }) => ({
  kind,
  amount: Math.round(Number(amount) * 100) / 100,
  category,
  description: description ? String(description).trim() || null : null,
  property_id: propertyId || null,
  cost_date: costDate,
  ends_on: kind === 'fixed' ? endsOn || null : null,
});

/**
 * Add a cost.
 * @param {{kind:string, amount:number, category:string, description?:string|null,
 *   propertyId?:string|null, costDate:string, endsOn?:string|null, recordedBy?:string|null}} cost
 */
export async function addCost(cost) {
  if (!isConfigured) return { data: null, error: { message: 'Not configured' } };
  const { data, error } = await supabase
    .from('costs')
    .insert({ ...toRow(cost), recorded_by: cost.recordedBy ?? null })
    .select(COLUMNS)
    .single();
  if (error) reportError(new Error(`addCost failed: ${error.message}`), { category: cost.category });
  return { data, error };
}

/** Change a cost (amount, category, house, dates, description). */
export async function updateCost(id, cost) {
  if (!isConfigured) return { data: null, error: { message: 'Not configured' } };
  const { data, error } = await supabase
    .from('costs')
    .update({ ...toRow(cost), updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(COLUMNS)
    .single();
  if (error) reportError(new Error(`updateCost failed: ${error.message}`), { id });
  return { data, error };
}

/** Remove a cost entered by mistake. */
export async function deleteCost(id) {
  if (!isConfigured) return { error: { message: 'Not configured' } };
  const { error } = await supabase.from('costs').delete().eq('id', id);
  if (error) reportError(new Error(`deleteCost failed: ${error.message}`), { id });
  return { error };
}
