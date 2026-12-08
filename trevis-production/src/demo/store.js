import { TABLES } from './schema.js';

/**
 * The demo's database: plain arrays in this browser tab's memory, filled from
 * the built-in snapshot. Nothing is sent anywhere. Each visitor gets a private
 * copy; whatever they add or change is gone when they reload the page.
 */
export function createStore(snapshot) {
  const tables = {};
  for (const name of Object.keys(TABLES)) {
    tables[name] = (snapshot[name] || []).map((row) => hydrate(name, row));
  }
  return { tables, meta: snapshot.meta || {} };
}

/** A row with every column present (null unless given or defaulted). */
export function hydrate(table, values) {
  const def = TABLES[table];
  const row = {};
  for (const col of def.columns) row[col] = null;
  Object.assign(row, def.defaults || {}, values);
  if (def.derive) def.derive(row);
  return row;
}

export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  // Older browsers on http:// — good enough for an in-memory row id.
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}
