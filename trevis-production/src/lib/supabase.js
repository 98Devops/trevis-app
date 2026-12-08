// DEMO BUILD — this file is the one place the demo differs from production's
// data access. Production creates a real database client here; the demo hands
// the app a stand-in that reads a built-in, anonymised snapshot held in the
// browser's memory (see src/demo/). No server, no keys, nothing to pause.
//
// Every service imports `supabase` and `isConfigured` from here, so the rest of
// the app — including the whole billing engine — is the same code as production.
import snapshot from '../demo/snapshot.json';
import { createDemoClient } from '../demo/client.js';

export const isConfigured = true;

export const supabase = createDemoClient(snapshot);
