import { useMemo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  BellIcon, AlertTriangleIcon, ClockIcon, CalendarClockIcon, WalletIcon, CheckCircle2Icon,
} from "lucide-react";
import { usePortfolioFinance } from "./coverage-context";
import { useNav } from "@/lib/propnest-nav";
import type { ScreenKey } from "@/lib/propnest-nav";
import { money } from "./fmt";
import { cn } from "@/lib/utils";

type Row = {
  displayStatus?: string;
  overdueAmount?: number;
  partialShortAmount?: number;
};
type Note = { key: string; icon: ReactNode; title: string; desc: string; screen: ScreenKey; tone: string };

const round = (n: number) => Math.round(n * 100) / 100;
const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? "" : "s"}`;

/**
 * Header notifications — a simple, intentional daily digest derived live from the
 * coverage engine (no separate store, so it can never disagree with Finance). Each
 * line links to where the manager acts. Categories present today become the badge
 * count; nothing hard-coded, nothing stale.
 */
export function NotificationsBell() {
  const { records } = usePortfolioFinance() as unknown as { records: Row[] };
  const { setScreen } = useNav();

  // The app navigates by URL hash (propnest-shell listens for hashchange). Set
  // both the hash AND the screen so the jump is reliable and the listener agrees.
  const go = (screen: ScreenKey) => {
    setScreen(screen);
    if (typeof window !== "undefined") window.location.hash = screen;
  };

  const notes = useMemo<Note[]>(() => {
    const r = Array.isArray(records) ? records : [];
    const overdue = r.filter((x) => (x.overdueAmount || 0) > 0);
    const dueToday = r.filter((x) => x.displayStatus === "DUE_TODAY");
    const expiring = r.filter((x) => x.displayStatus === "EXPIRING_SOON");
    const partial = r.filter((x) => (x.partialShortAmount || 0) > 0);
    const overdueSum = round(overdue.reduce((a, x) => a + (x.overdueAmount || 0), 0));
    const partialSum = round(partial.reduce((a, x) => a + (x.partialShortAmount || 0), 0));

    const list: Note[] = [];
    if (overdue.length) list.push({ key: "overdue", tone: "text-rose-600 dark:text-rose-400", icon: <AlertTriangleIcon className="size-4" />, title: plural(overdue.length, "student") + " overdue", desc: `${money(overdueSum)} owed · chase now`, screen: "finance" });
    if (dueToday.length) list.push({ key: "due", tone: "text-orange-500", icon: <ClockIcon className="size-4" />, title: plural(dueToday.length, "student") + " due today", desc: "coverage ends today", screen: "finance" });
    if (expiring.length) list.push({ key: "exp", tone: "text-amber-500", icon: <CalendarClockIcon className="size-4" />, title: plural(expiring.length, "student") + " expiring soon", desc: "coverage ends within 7 days", screen: "finance" });
    if (partial.length) list.push({ key: "partial", tone: "text-amber-600 dark:text-amber-400", icon: <WalletIcon className="size-4" />, title: plural(partial.length, "partial balance"), desc: `${money(partialSum)} still owing`, screen: "finance" });
    return list;
  }, [records]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label="Notifications" size="icon-sm" variant="outline" className="relative">
          <BellIcon />
          {notes.length > 0 && (
            <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold leading-none text-white">
              {notes.length}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Today&apos;s notifications</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {notes.length === 0 ? (
          <div className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
            <CheckCircle2Icon className="size-4 text-emerald-500" /> All clear — nothing needs attention.
          </div>
        ) : notes.map((n) => (
          <DropdownMenuItem key={n.key} onSelect={() => go(n.screen)} className="flex items-start gap-2 py-2 cursor-pointer">
            <span className={cn("mt-0.5", n.tone)}>{n.icon}</span>
            <span className="flex flex-col">
              <span className="text-sm font-medium text-foreground">{n.title}</span>
              <span className="text-xs text-muted-foreground">{n.desc}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
