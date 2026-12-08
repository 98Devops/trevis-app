import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ArrowUpRightIcon, Loader2Icon } from "lucide-react";
import { RoomBackdrop } from "@/components/glass/room-backdrop";
import { useAuth } from "@/parts/p1_imports_context.jsx";
import { BRAND_NAME } from "@/lib/brand";

type LoginResult = { data: unknown; error: { message: string } | null };

// The demo has no accounts. Any "sign-in" opens the built-in sample portfolio
// as this user (see src/demo/auth.js); the values are placeholders, not secrets.
const DEMO_VISITOR = { email: "demo@propnest.app", password: "demo" };

/**
 * The demo's welcome screen: one button, straight into the sample portfolio.
 * Same props as production's LoginScreen so the shell uses it unchanged.
 */
export function LoginScreen({
  onLogin,
}: {
  onLogin: (email: string, password?: string) => Promise<LoginResult> | void;
  isConfigured?: boolean;
}) {
  const auth = useAuth() as unknown as { authError?: string } | null;
  const [err, setErr] = useState(auth?.authError ?? "");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (auth?.authError) setErr(auth.authError);
  }, [auth?.authError]);

  const enter = async () => {
    setLoading(true);
    setErr("");
    const result = await onLogin(DEMO_VISITOR.email, DEMO_VISITOR.password);
    if (result && result.error) {
      setErr(result.error.message || "Couldn't open the demo. Reload the page and try again.");
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-svh items-end justify-start p-4 sm:items-center sm:p-10 lg:p-16">
      <RoomBackdrop />
      <main className="glass-sheet relative w-full max-w-[30rem] p-7 sm:p-10">
        <div className="flex items-center gap-3">
          <span aria-hidden className="glass-card flex size-9 items-center justify-center !rounded-[0.8rem]">
            <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 11.2 12 4l8.5 7.2" />
              <path d="M5.75 9.6V19.5h12.5V9.6" />
              <circle cx="12" cy="14.25" r="1.6" fill="var(--glow-ink)" stroke="none" />
            </svg>
          </span>
          <span className="text-[1.3rem] font-medium tracking-[-0.03em] text-foreground">{BRAND_NAME}</span>
        </div>

        <h1 className="mt-10 text-[2.6rem] font-light leading-[1.04] tracking-[-0.04em] text-foreground sm:text-[3.1rem]">
          Know who has paid, and until when.
        </h1>
        <p className="mt-5 max-w-[26rem] text-[15px] font-light leading-relaxed text-muted-foreground">
          {BRAND_NAME} keeps rent, rooms and tenants for boarding houses in one place. This is a working copy
          with four sample houses and a year of payments.
        </p>

        <Button type="button" variant="gradient" size="lg" className="mt-8 h-12 w-full text-[15px]" disabled={loading} onClick={enter}>
          {loading ? <Loader2Icon className="animate-spin" /> : null}
          {loading ? "Opening…" : "Explore the live demo"}
          {loading ? null : <ArrowUpRightIcon className="size-4" />}
        </Button>

        {err && (
          <div role="alert" className="mt-4 rounded-2xl bg-destructive/10 px-4 py-3 text-xs text-destructive">{err}</div>
        )}

        <p className="mt-5 text-xs font-light leading-relaxed text-muted-foreground">
          No sign-up needed. Tenant names are invented. Record payments, add tenants, move rooms: whatever you
          change stays in this browser and resets when you reload.
        </p>
      </main>
    </div>
  );
}

export default LoginScreen;
