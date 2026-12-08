import { createStore } from './store.js';
import { Query } from './query.js';
import { runRpc } from './rpc.js';
import { createAuth } from './auth.js';

/**
 * A database client that needs no database. It has the same surface the app
 * uses on the real one — `from()`, `rpc()`, `auth` — but reads and writes a
 * private in-memory copy of the built-in snapshot.
 */
export function createDemoClient(snapshot) {
  const store = createStore(snapshot);
  const auth = createAuth(store);
  return {
    from: (table) => new Query(store, table),
    rpc: (name, args) => runRpc(store, auth, name, args),
    auth: auth.api,
    demo: { store, asOf: store.meta.asOf || null },
  };
}
