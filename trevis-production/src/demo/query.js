import { TABLES, RELATIONS, ON_DELETE } from './schema.js';
import { hydrate, newId } from './store.js';
import { runTriggers } from './triggers.js';

/**
 * A stand-in for the database client's query builder, covering what this app
 * uses: select with embedded tables (`rooms(*, students(...))`, `!inner`,
 * `alias:table!fk(...)`), the comparison filters, ordering, limit, single, and
 * insert / update / delete / upsert.
 *
 * It answers the way the real API does — same result shape, same error codes
 * for the cases the app handles (23505 duplicate, PGRST116 "not exactly one
 * row") — so the app's own services run against it unchanged.
 */

const DROP = Symbol('drop'); // an !inner embed came back empty: leave the parent out

class ApiError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

// ── select string → tree ────────────────────────────────────────────────
export function parseSelect(input) {
  const s = String(input ?? '*').replace(/\s+/g, '') || '*';
  let i = 0;
  const list = () => {
    const node = { all: false, cols: [], embeds: [] };
    while (i < s.length && s[i] !== ')') {
      const start = i;
      while (i < s.length && s[i] !== ',' && s[i] !== '(' && s[i] !== ')') i++;
      const token = s.slice(start, i);
      if (s[i] === '(') {
        i++;
        const tree = list();
        if (s[i] !== ')') throw new ApiError('PGRST100', `Could not parse select: ${input}`);
        i++;
        let alias = null;
        let rest = token;
        const colon = rest.indexOf(':');
        if (colon >= 0) {
          alias = rest.slice(0, colon);
          rest = rest.slice(colon + 1);
        }
        const [table, ...hints] = rest.split('!');
        node.embeds.push({
          key: alias || table,
          table,
          hint: hints.find((h) => h !== 'inner' && h !== 'left') || null,
          inner: hints.includes('inner'),
          tree,
        });
      } else if (token === '*') {
        node.all = true;
      } else if (token) {
        const colon = token.indexOf(':');
        node.cols.push(colon >= 0 ? { as: token.slice(0, colon), col: token.slice(colon + 1) } : { as: token, col: token });
      }
      if (s[i] === ',') i++;
    }
    return node;
  };
  const tree = list();
  if (i < s.length) throw new ApiError('PGRST100', `Could not parse select: ${input}`);
  return tree;
}

// ── comparing values the way the database would ─────────────────────────
const isNumeric = (v) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)));
const DATEISH = /^\d{4}-\d{2}-\d{2}/;

/** <0, 0, >0 — numbers as numbers, timestamps as instants, the rest as text. */
function compare(a, b) {
  if (typeof a === 'boolean' || typeof b === 'boolean') {
    const toBool = (v) => v === true || v === 'true';
    return toBool(a) === toBool(b) ? 0 : 1;
  }
  if (isNumeric(a) && isNumeric(b)) return Number(a) - Number(b);
  const sa = String(a);
  const sb = String(b);
  if (DATEISH.test(sa) && DATEISH.test(sb) && (sa.includes('T') || sb.includes('T'))) {
    return Date.parse(sa) - Date.parse(sb);
  }
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function likeToRegExp(pattern, flags) {
  const escaped = String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${escaped}$`, flags);
}

/** A comparison with NULL is never true (SQL), except IS. */
function test(value, op, target) {
  if (op === 'is') return target === null ? value == null : value === target;
  if (value == null) return false;
  switch (op) {
    case 'eq': return compare(value, target) === 0;
    case 'neq': return compare(value, target) !== 0;
    case 'gt': return compare(value, target) > 0;
    case 'gte': return compare(value, target) >= 0;
    case 'lt': return compare(value, target) < 0;
    case 'lte': return compare(value, target) <= 0;
    case 'in': return (target || []).some((t) => compare(value, t) === 0);
    case 'like': return likeToRegExp(target, '').test(String(value));
    case 'ilike': return likeToRegExp(target, 'i').test(String(value));
    default: throw new ApiError('PGRST100', `Unsupported filter "${op}"`);
  }
}

function findRelation(parent, child, hint) {
  const one = RELATIONS.find((r) => r.from === parent && r.to === child && (!hint || r.fk === hint));
  if (one) return { kind: 'one', table: child, fk: one.fk };
  const many = RELATIONS.find((r) => r.from === child && r.to === parent && (!hint || r.fk === hint));
  if (many) return { kind: 'many', table: child, fk: many.fk };
  throw new ApiError('PGRST200', `Could not find a relationship between '${parent}' and '${child}' in the schema cache`);
}

export class Query {
  constructor(store, table) {
    this.store = store;
    this.table = table;
    this.op = 'select';
    this.selectStr = '*';
    this.returning = false;
    this.filters = [];
    this.orders = [];
    this.max = null;
    this.mode = 'many';
    this.payload = null;
    this.options = {};
    this.index = new Map(); // "table.fk" → Map(fk value → rows), built per query
  }

  // ── what to do ────────────────────────────────────────────────────────
  select(columns = '*') {
    if (this.op !== 'select') this.returning = true;
    this.selectStr = columns;
    return this;
  }
  insert(rows) { this.op = 'insert'; this.payload = rows; return this; }
  update(values) { this.op = 'update'; this.payload = values; return this; }
  delete() { this.op = 'delete'; return this; }
  upsert(rows, options = {}) { this.op = 'upsert'; this.payload = rows; this.options = options; return this; }

  // ── filters ───────────────────────────────────────────────────────────
  _filter(column, op, value, negate = false) {
    const parts = String(column).split('.');
    this.filters.push({ path: parts.slice(0, -1), col: parts[parts.length - 1], op, value, negate });
    return this;
  }
  eq(c, v) { return this._filter(c, 'eq', v); }
  neq(c, v) { return this._filter(c, 'neq', v); }
  gt(c, v) { return this._filter(c, 'gt', v); }
  gte(c, v) { return this._filter(c, 'gte', v); }
  lt(c, v) { return this._filter(c, 'lt', v); }
  lte(c, v) { return this._filter(c, 'lte', v); }
  like(c, v) { return this._filter(c, 'like', v); }
  ilike(c, v) { return this._filter(c, 'ilike', v); }
  is(c, v) { return this._filter(c, 'is', v); }
  in(c, v) { return this._filter(c, 'in', v); }
  not(c, op, v) { return this._filter(c, op, v, true); }
  match(obj) { for (const [c, v] of Object.entries(obj || {})) this.eq(c, v); return this; }

  // ── shaping ───────────────────────────────────────────────────────────
  order(column, { ascending = true, nullsFirst } = {}) {
    this.orders.push({ column, ascending, nullsFirst: nullsFirst ?? !ascending });
    return this;
  }
  limit(n) { this.max = n; return this; }
  single() { this.mode = 'single'; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }

  // ── awaiting the builder runs it ──────────────────────────────────────
  then(onFulfilled, onRejected) {
    return Promise.resolve().then(() => this._run()).then(onFulfilled, onRejected);
  }

  _run() {
    try {
      const def = TABLES[this.table];
      if (!def) throw new ApiError('PGRST205', `Could not find the table 'public.${this.table}' in the schema cache`);
      let rows;
      if (this.op === 'select') rows = this._select();
      else {
        const changed = this._mutate(def);
        runTriggers(this.store, this.table, this.op, changed); // the database's own bookkeeping
        if (!this.returning) return ok(null);
        const tree = parseSelect(this.selectStr);
        rows = changed.map((r) => this._project(this.table, r, tree, [])).filter((r) => r !== DROP);
      }
      if (this.mode === 'many') return ok(rows);
      if (rows.length === 1) return ok(rows[0]);
      if (rows.length === 0 && this.mode === 'maybe') return ok(null);
      throw new ApiError('PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${rows.length} rows`);
    } catch (e) {
      if (e instanceof ApiError) return { data: null, error: { code: e.code, message: e.message, details: e.details, hint: null }, count: null, status: 400, statusText: 'Bad Request' };
      throw e;
    }
  }

  // ── reading ───────────────────────────────────────────────────────────
  _rows(table) {
    const rows = this.store.tables[table];
    if (!rows) throw new ApiError('PGRST205', `Could not find the table 'public.${table}' in the schema cache`);
    return rows;
  }

  _column(table, col) {
    if (!TABLES[table].columns.includes(col)) throw new ApiError('42703', `column ${table}.${col} does not exist`);
    return col;
  }

  _matches(table, row, path) {
    const key = path.join('.');
    for (const f of this.filters) {
      if (f.path.join('.') !== key) continue;
      const value = row[this._column(table, f.col)];
      let pass = test(value, f.op, f.value);
      if (f.negate) pass = f.op === 'is' ? !pass : value != null && !pass;
      if (!pass) return false;
    }
    return true;
  }

  _children(table, fk, parentId) {
    const key = `${table}.${fk}`;
    let byParent = this.index.get(key);
    if (!byParent) {
      byParent = new Map();
      for (const row of this._rows(table)) {
        if (row[fk] == null) continue;
        if (!byParent.has(row[fk])) byParent.set(row[fk], []);
        byParent.get(row[fk]).push(row);
      }
      this.index.set(key, byParent);
    }
    return byParent.get(parentId) || [];
  }

  _project(table, row, tree, path) {
    const def = TABLES[table];
    const out = {};
    if (tree.all) for (const col of def.columns) out[col] = row[col] ?? null;
    for (const { as, col } of tree.cols) out[as] = row[this._column(table, col)] ?? null;
    for (const embed of tree.embeds) {
      const rel = findRelation(table, embed.table, embed.hint);
      const here = [...path, embed.key];
      if (rel.kind === 'one') {
        const key = TABLES[rel.table].key || 'id';
        let target = row[rel.fk] == null ? null : this._rows(rel.table).find((r) => r[key] === row[rel.fk]) || null;
        if (target && !this._matches(rel.table, target, here)) target = null;
        let value = target ? this._project(rel.table, target, embed.tree, here) : null;
        if (value === DROP) value = null;
        if (value === null && embed.inner) return DROP;
        out[embed.key] = value;
      } else {
        const kids = this._children(rel.table, rel.fk, row.id)
          .filter((k) => this._matches(rel.table, k, here))
          .map((k) => this._project(rel.table, k, embed.tree, here))
          .filter((k) => k !== DROP);
        if (kids.length === 0 && embed.inner) return DROP;
        out[embed.key] = kids;
      }
    }
    return out;
  }

  _sort(rows) {
    if (this.orders.length === 0) return rows;
    for (const o of this.orders) this._column(this.table, o.column);
    return [...rows].sort((a, b) => {
      for (const o of this.orders) {
        const va = a[o.column];
        const vb = b[o.column];
        if (va == null && vb == null) continue;
        if (va == null) return o.nullsFirst ? -1 : 1;
        if (vb == null) return o.nullsFirst ? 1 : -1;
        const c = typeof va === 'string' && typeof vb === 'string' && !DATEISH.test(va)
          ? va.localeCompare(vb, 'en')
          : compare(va, vb);
        if (c !== 0) return o.ascending ? c : -c;
      }
      return 0;
    });
  }

  _select() {
    const tree = parseSelect(this.selectStr);
    const matched = this._sort(this._rows(this.table).filter((r) => this._matches(this.table, r, [])));
    const out = [];
    for (const row of matched) {
      const projected = this._project(this.table, row, tree, []);
      if (projected === DROP) continue;
      out.push(projected);
      if (this.max != null && out.length >= this.max) break;
    }
    return out;
  }

  // ── writing ───────────────────────────────────────────────────────────
  _clean(table, values) {
    const def = TABLES[table];
    const out = {};
    for (const [col, raw] of Object.entries(values || {})) {
      if (!def.columns.includes(col)) throw new ApiError('PGRST204', `Could not find the '${col}' column of '${table}' in the schema cache`);
      if (raw === undefined) continue;
      out[col] = raw !== null && raw !== '' && def.numeric?.includes(col) ? Number(raw) : raw;
    }
    return out;
  }

  _assertUnique(def, candidate, self = null) {
    for (const cols of def.unique || []) {
      if (cols.some((c) => candidate[c] == null)) continue;
      const clash = this._rows(this.table).some((r) => r !== self && cols.every((c) => compare(r[c], candidate[c]) === 0));
      if (clash) {
        throw new ApiError(
          '23505',
          `duplicate key value violates unique constraint "${this.table}_${cols.join('_')}_key"`,
          `Key (${cols.join(', ')})=(${cols.map((c) => candidate[c]).join(', ')}) already exists.`,
        );
      }
    }
  }

  _insertRow(def, values) {
    const key = def.key || 'id';
    const now = new Date().toISOString();
    const row = hydrate(this.table, this._clean(this.table, values));
    if (key === 'id' && !row.id) row.id = newId();
    if (def.columns.includes('created_at') && !row.created_at) row.created_at = now;
    if (def.columns.includes('updated_at') && !row.updated_at) row.updated_at = now;
    this._assertUnique(def, row);
    return row;
  }

  _updateRow(def, row, values) {
    const next = { ...row, ...this._clean(this.table, values) };
    if (def.touch && !('updated_at' in (values || {}))) next.updated_at = new Date().toISOString();
    if (def.derive) def.derive(next);
    this._assertUnique(def, next, row);
    return next;
  }

  _mutate(def) {
    const rows = this._rows(this.table);
    const targets = () => rows.filter((r) => this._matches(this.table, r, []));

    if (this.op === 'insert') {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      const fresh = list.map((values) => this._insertRow(def, values)); // all checked before any is added
      rows.push(...fresh);
      return fresh;
    }

    if (this.op === 'update') {
      const hit = targets();
      const next = hit.map((row) => this._updateRow(def, row, this.payload));
      hit.forEach((row, i) => Object.assign(row, next[i]));
      return hit;
    }

    if (this.op === 'delete') {
      const hit = targets();
      const key = def.key || 'id';
      const gone = new Set(hit.map((r) => r[key]));
      // Checked before anything is removed, so a refused delete changes nothing.
      for (const rule of ON_DELETE[this.table] || []) {
        if (rule.action !== 'restrict') continue;
        if (this.store.tables[rule.table].some((r) => gone.has(r[rule.fk]))) {
          throw new ApiError(
            '23503',
            `update or delete on table "${this.table}" violates foreign key constraint "${rule.table}_${rule.fk}_fkey" on table "${rule.table}"`,
            `Key is still referenced from table "${rule.table}".`,
          );
        }
      }
      this.store.tables[this.table] = rows.filter((r) => !gone.has(r[key]));
      for (const rule of ON_DELETE[this.table] || []) {
        if (rule.action === 'restrict') continue;
        const other = this.store.tables[rule.table];
        if (rule.action === 'cascade') this.store.tables[rule.table] = other.filter((r) => !gone.has(r[rule.fk]));
        else other.forEach((r) => { if (gone.has(r[rule.fk])) r[rule.fk] = null; });
      }
      return hit;
    }

    if (this.op === 'upsert') {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      const keys = this.options.onConflict ? String(this.options.onConflict).split(',').map((k) => k.trim()) : [def.key || 'id'];
      return list.map((values) => {
        const existing = rows.find((r) => keys.every((k) => values[k] != null && compare(r[k], values[k]) === 0));
        if (existing) return Object.assign(existing, this._updateRow(def, existing, values));
        const fresh = this._insertRow(def, values);
        rows.push(fresh);
        return fresh;
      });
    }

    throw new ApiError('PGRST100', `Unsupported operation "${this.op}"`);
  }
}

function ok(data) {
  return { data, error: null, count: null, status: 200, statusText: 'OK' };
}
