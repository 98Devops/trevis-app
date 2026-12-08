import type { CSSProperties } from "react";
import { ArrowUpRightIcon } from "lucide-react";
import { money } from "@/components/propnest/fmt";
import { CountUp, GlassCard, Meter } from "./parts";
import type { HouseView } from "./house-view";

const STATUSES = [
  { key: "CURRENT", label: "Current", note: "more than a week left", ink: "var(--status-current)" },
  { key: "EXPIRING_SOON", label: "Expiring soon", note: "1 to 7 days left", ink: "var(--status-expiring)" },
  { key: "DUE_TODAY", label: "Due today", note: "paid up to today", ink: "var(--status-today)" },
  { key: "OVERDUE", label: "Overdue", note: "paid-for days have run out", ink: "var(--status-overdue)" },
] as const;

/**
 * Where every tenant stands today: four panes, one per coverage status, each
 * with a hairline showing its share of the house. A pane carries its status
 * colour as its tone: a faint wash at rest, the sheets beneath it on hover.
 * Opens the tenant list.
 */
export function CoverageTiles({ view, loading, onOpen }: { view: HouseView; loading?: boolean; onOpen: () => void }) {
  const total = Math.max(1, view.statusCounts.total);
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4">
      {STATUSES.map((s) => {
        const count = view.statusCounts[s.key];
        return (
          <button
            key={s.key}
            type="button"
            onClick={onOpen}
            className="glass-card glass-tilt group flex flex-col p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60 sm:p-5"
            style={{ "--tone": s.ink, "--wash": "7%" } as CSSProperties}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[13px] text-foreground/85">
                <span aria-hidden className="glow-dot size-2 rounded-full" style={{ background: s.ink, color: s.ink }} />
                {s.label}
              </span>
              <ArrowUpRightIcon
                aria-hidden
                className="size-4 -translate-x-1 translate-y-1 opacity-0 transition-[opacity,transform] duration-300 group-hover:translate-x-0 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:translate-y-0 group-focus-visible:opacity-100"
                style={{ color: s.ink }}
              />
            </div>
            <div className="mt-3 text-[2.5rem] font-light leading-none tracking-[-0.03em] text-foreground">
              {loading ? "—" : <CountUp value={count} />}
            </div>
            <div className="mt-1.5 text-xs font-light text-muted-foreground">{s.note}</div>
            <Meter className="mt-4" value={(count / total) * 100} ink={s.ink} label={`${s.label}: share of tenants`} />
          </button>
        );
      })}
    </div>
  );
}

/** Beds in use and money still owed — the two figures that sit beside coverage. */
export function OccupancyAndBalance({ view, loading }: { view: HouseView; loading?: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-5 sm:gap-4">
      <GlassCard lift className="p-5 sm:col-span-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[13px] font-light text-muted-foreground">Beds in use</span>
          <span className="text-xs font-light text-muted-foreground">
            {view.occupiedBeds} of {view.totalBeds}
          </span>
        </div>
        <div className="mt-2 text-[2rem] font-light leading-none tracking-[-0.03em] text-foreground">
          <CountUp value={view.occupancyRate} format={(n) => `${n}%`} />
        </div>
        <Meter className="mt-4" value={view.occupancyRate} label="Beds in use" />
        <div className="mt-2.5 text-xs font-light text-muted-foreground">
          {view.totalBeds - view.occupiedBeds === 0
            ? "Every bed is taken"
            : `${view.totalBeds - view.occupiedBeds} bed${view.totalBeds - view.occupiedBeds === 1 ? "" : "s"} free to let`}
        </div>
      </GlassCard>

      <GlassCard lift className="p-5 sm:col-span-2">
        <span className="text-[13px] font-light text-muted-foreground">Still owed</span>
        <div className="mt-2 text-[2rem] font-light leading-none tracking-[-0.03em] text-foreground">
          {loading ? "—" : <CountUp value={view.outstanding} format={money} />}
        </div>
        <div className="mt-[1.375rem] text-xs font-light text-muted-foreground">
          {view.owingCount === 0
            ? "Everyone is paid up"
            : `${view.owingCount} tenant${view.owingCount === 1 ? "" : "s"} with a balance`}
        </div>
      </GlassCard>
    </div>
  );
}
