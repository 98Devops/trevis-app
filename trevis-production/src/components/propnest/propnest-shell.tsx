import { useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { AppShell } from "@/components/app-shell";
import { NavProvider, useNav, type ScreenKey } from "@/lib/propnest-nav";
import { PropNestDashboard } from "./propnest-dashboard";
import { Properties } from "./properties";
import { Tenants } from "./tenants";
import { Finance } from "./finance";
import { Reports } from "./reports";
import { CalendarScreen } from "./calendar";
import { Settings } from "./settings";
import { TenantProfileDrawer } from "./modals/tenant-profile-drawer";
import { CoverageProvider } from "./coverage-context";
import { CoverageErrorBanner } from "./coverage-error-banner";
import { Loader2Icon } from "lucide-react";
// Engine modules (brief §3) — auth gate reuses the existing provider + login.
import { useAuth } from "@/parts/p1_imports_context.jsx";
import { LoginScreen } from "./login-screen";
import { isConfigured } from "@/lib/supabase";
import { HouseScopeProvider } from "@/components/glass/house-scope";
import { RoomBackdrop } from "@/components/glass/room-backdrop";

type AuthCtx = {
  user: { id?: string; email?: string; role?: string } | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ data: unknown; error: { message: string } | null }>;
  setUser: (u: unknown) => void;
};

const VALID_SCREENS: ScreenKey[] = [
  "dashboard", "properties", "tenants", "finance", "reports", "calendar", "settings",
];

function readHashScreen(): ScreenKey {
  const raw = window.location.hash.replace(/^#\/?/, "") as ScreenKey;
  return (VALID_SCREENS as string[]).includes(raw) ? raw : "dashboard";
}

function CurrentScreen({ screen }: { screen: ScreenKey }) {
  switch (screen) {
    case "dashboard":  return <PropNestDashboard />;
    case "properties": return <Properties />;
    case "tenants":    return <Tenants />;
    case "finance":    return <Finance />;
    case "reports":    return <Reports />;
    case "calendar":   return <CalendarScreen />;
    case "settings":   return <Settings />;
    default:           return <PropNestDashboard />;
  }
}

function ScreenSwitcher() {
  const { screen, setScreen } = useNav();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const sync = () => setScreen(readHashScreen());
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [setScreen]);

  // The main pane scrolls, not the page — start each screen at its top.
  useEffect(() => {
    document.getElementById("app-scroll")?.scrollTo?.({ top: 0 });
  }, [screen]);

  // One quiet fade as a screen arrives; nothing else moves on its own.
  return (
    <motion.div
      key={screen}
      className="flex min-h-full flex-1 flex-col"
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.2, 0.7, 0.2, 1] }}
    >
      <CurrentScreen screen={screen} />
    </motion.div>
  );
}

export function PropNestShell() {
  // Auth gate — mirrors legacy App.jsx so a signed-out user gets the login screen
  // instead of an empty dashboard. Reuses the existing LoginScreen + auth context.
  const auth = useAuth() as unknown as AuthCtx;

  // Demo mode passes a user object; configured mode passes (email, password).
  const handleLogin = async (emailOrUser: string | object, password?: string) => {
    if (!isConfigured) { auth.setUser(emailOrUser); return { data: emailOrUser, error: null }; }
    return auth.login(emailOrUser as string, password ?? "");
  };

  if (auth.loading) {
    return (
      <div className="relative flex min-h-svh items-center justify-center">
        <RoomBackdrop />
        <div className="glass-sheet relative flex items-center gap-3 !rounded-full px-5 py-3 text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          <span className="text-sm font-light">Opening your houses…</span>
        </div>
      </div>
    );
  }

  if (!auth.user) {
    return <LoginScreen onLogin={handleLogin} isConfigured={isConfigured} />;
  }

  return (
    <CoverageProvider>
      <NavProvider initial={readHashScreen()}>
        <HouseScopeProvider>
          <AppShell>
            <CoverageErrorBanner />
            <ScreenSwitcher />
            {/* Shell-level drawer — any screen can call openTenant(id) */}
            <TenantProfileDrawer />
          </AppShell>
        </HouseScopeProvider>
      </NavProvider>
    </CoverageProvider>
  );
}

export default PropNestShell;
