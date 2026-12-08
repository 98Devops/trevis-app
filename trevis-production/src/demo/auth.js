/**
 * Sign-in for the demo: there are no accounts and nothing to check. "Signing
 * in" just opens the sample portfolio as the built-in demo user. The choice is
 * remembered for this browser tab only, so a reload does not bounce the visitor
 * back to the welcome screen.
 */
const STORAGE_KEY = 'propnest-demo-signed-in';

function remembered() {
  try { return globalThis.sessionStorage?.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}
function remember(on) {
  try {
    if (on) globalThis.sessionStorage?.setItem(STORAGE_KEY, '1');
    else globalThis.sessionStorage?.removeItem(STORAGE_KEY);
  } catch { /* private mode: stay signed in until reload */ }
}

export function createAuth(store) {
  const profile = store.tables.profiles[0];
  const user = {
    id: profile.id,
    email: profile.email,
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: { provider: 'demo' },
    user_metadata: { full_name: profile.full_name },
  };
  const session = { access_token: 'demo', token_type: 'bearer', user };
  let signedIn = remembered();
  const listeners = new Set();

  const emit = (event) => {
    const current = signedIn ? session : null;
    // After the caller's own await has resumed, like the real client.
    setTimeout(() => listeners.forEach((cb) => cb(event, current)), 0);
  };

  const signIn = () => {
    signedIn = true;
    remember(true);
    emit('SIGNED_IN');
    return { data: { user, session }, error: null };
  };

  return {
    currentUser: () => (signedIn ? user : null),
    api: {
      getSession: async () => ({ data: { session: signedIn ? session : null }, error: null }),
      getUser: async () => ({ data: { user: signedIn ? user : null }, error: null }),
      onAuthStateChange(callback) {
        listeners.add(callback);
        return { data: { subscription: { unsubscribe: () => listeners.delete(callback) } } };
      },
      signInWithPassword: async () => signIn(),
      signInWithOAuth: async ({ provider } = {}) => {
        signIn();
        return { data: { provider: provider || 'demo', url: null }, error: null };
      },
      signOut: async () => {
        signedIn = false;
        remember(false);
        emit('SIGNED_OUT');
        return { error: null };
      },
    },
  };
}
