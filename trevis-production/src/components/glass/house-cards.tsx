import type { CSSProperties } from "react";
import { ArrowUpRightIcon } from "lucide-react";
import { moneyCompact } from "@/components/propnest/fmt";
import type { PortfolioRow } from "@/components/propnest/use-portfolio";
import { HairlineSwitch, Meter } from "./parts";

/**
 * One pane per house, each in its own colour. The switch puts the whole
 * dashboard on that house: its card stays lit, the others step back, and the
 * accent and the room behind the glass change to match. "Open" goes to the
 * house itself.
 */
export function HouseCards({
  houses, activeId, attentionByHouse, onFocus, onOpen,
}: {
  houses: PortfolioRow[];
  activeId: string | null;
  attentionByHouse: Record<string, number>;
  onFocus: (id: string | null, index: number) => void;
  onOpen: (id: string) => void;
}) {
  if (houses.length === 0) {
    return (
      <div className="glass-card px-6 py-10 text-center text-sm font-light text-muted-foreground">
        No houses yet. Add one under Properties to start tracking rent.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
      {houses.map((h, index) => {
        const on = h.id === activeId;
        const occupied = h.totalBeds - h.vacantBeds;
        const occupancy = h.totalBeds > 0 ? Math.round((occupied / h.totalBeds) * 100) : 0;
        const attention = attentionByHouse[h.name] ?? 0;
        return (
          <article
            key={h.id}
            data-focus={activeId ? (on ? "on" : "off") : undefined}
            className="glass-card glass-tilt tone-scope flex flex-col p-5"
            style={{ ...(h.color ? { "--tone": h.color } : null), ...(on ? null : { "--wash": "5%" }) } as CSSProperties}
          >
            <h3 className="flex items-center gap-2.5 text-[15px] font-medium text-foreground">
              <span aria-hidden className="size-2.5 shrink-0 rounded-[4px] bg-glow shadow-[0_0_10px_-1px_var(--glow)]" />
              <span className="truncate">{h.name}</span>
            </h3>
            <div className="mt-1 flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-light text-muted-foreground">{h.location || "No area set"}</span>
              {attention > 0 ? (
                <span className="flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] text-status-overdue shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--status-overdue)_40%,transparent)] [background:color-mix(in_srgb,var(--status-overdue)_12%,transparent)]">
                  <span aria-hidden className="size-1.5 rounded-full bg-status-overdue" />
                  {attention} to follow up
                </span>
              ) : (
                <span className="flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] text-status-current shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--status-current)_40%,transparent)] [background:color-mix(in_srgb,var(--status-current)_12%,transparent)]">
                  <span aria-hidden className="size-1.5 rounded-full bg-status-current" />
                  Nothing to chase
                </span>
              )}
            </div>

            <dl className="mt-5 space-y-4">
              <div>
                <div className="flex items-baseline justify-between text-xs">
                  <dt className="font-light text-muted-foreground">Beds in use</dt>
                  <dd className="text-foreground">
                    {occupied}
                    <span className="font-light text-muted-foreground"> of {h.totalBeds}</span>
                  </dd>
                </div>
                <Meter className="mt-2" value={occupancy} ink="color-mix(in srgb, currentColor 70%, transparent)" label={`${h.name}: beds in use`} />
              </div>
              <div>
                <div className="flex items-baseline justify-between text-xs">
                  <dt className="font-light text-muted-foreground">Rent in this month</dt>
                  <dd className="text-foreground">
                    {moneyCompact(h.collected)}
                    <span className="font-light text-muted-foreground"> of {moneyCompact(h.expected)}</span>
                  </dd>
                </div>
                <Meter className="mt-2" value={h.collectionRate} label={`${h.name}: rent collected this month`} />
              </div>
            </dl>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <HairlineSwitch
                checked={on}
                onCheckedChange={(next) => onFocus(next ? h.id : null, index)}
                label={`Show only ${h.name} on the dashboard`}
                caption={on ? "Showing only this house" : "Only this house"}
              />
              <button
                type="button"
                onClick={() => onOpen(h.id)}
                className="group/open -mr-1.5 flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs text-foreground outline-none transition-colors hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                Open
                <ArrowUpRightIcon aria-hidden className="size-3.5 transition-transform duration-300 group-hover/open:-translate-y-0.5 group-hover/open:translate-x-0.5" />
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
