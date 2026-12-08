import { useMemo } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { XIcon } from "lucide-react";
import { usePortfolio, usePortfolioAttention, usePortfolioFinance } from "./use-portfolio";
import { useNav } from "@/lib/propnest-nav";
import { useHouseScope } from "@/components/glass/house-scope";
import { buildHouseView } from "@/components/glass/house-view";
import { RentThisMonth } from "@/components/glass/rent-this-month";
import { CoverageTiles, OccupancyAndBalance } from "@/components/glass/coverage-tiles";
import { HouseCards } from "@/components/glass/house-cards";
import { HouseSwitcher } from "@/components/glass/house-switcher";
import { TrendChart } from "@/components/glass/trend-chart";
import { RecentPayments, FollowUpList } from "@/components/glass/activity-panes";

/**
 * The dashboard: where this month's rent stands, and where every tenant stands
 * today. Choosing a house (its card's switch, or the chips at the foot) narrows
 * everything to that house, and the accent and the room behind the glass change
 * to match. Nothing else changes what the figures show.
 */
export function PropNestDashboard() {
  const reduceMotion = useReducedMotion();
  const { houseId, setHouse } = useHouseScope();
  const { properties, totals, ledger } = usePortfolio();
  const attention = usePortfolioAttention();
  const { records } = usePortfolioFinance();
  const { openProperty, openTenant } = useNav();

  const view = useMemo(
    () => buildHouseView({ houseId, properties, totals, ledger, attention, records }),
    [houseId, properties, totals, ledger, attention, records],
  );

  const house = houseId ? properties.find((p) => p.id === houseId) ?? null : null;
  const toneOf = useMemo(() => {
    const byName = new Map(properties.map((p) => [p.name, p.color]));
    return (name: string) => byName.get(name);
  }, [properties]);
  const focusHouse = (id: string | null, index = -1) => {
    setHouse(id, index, id ? properties[index]?.color : undefined);
  };

  // The page is always about the current month, the last one in the list.
  const month = view.months[view.months.length - 1];
  const previous = view.months[view.months.length - 2];

  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });
  const goTo = (screen: string) => { window.location.hash = screen; };

  return (
    <div className="flex min-h-full flex-col gap-4 sm:gap-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-[2.5rem] font-light leading-[1.05] tracking-[-0.035em] text-foreground">Dashboard</h1>
          <p className="mt-1.5 text-sm font-light text-muted-foreground">
            {view.scopeName}: {view.activeTenants} tenant{view.activeTenants === 1 ? "" : "s"} in {view.totalBeds} beds
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <AnimatePresence initial={false}>
            {house && (
              <motion.div
                key="scope"
                role="status"
                initial={reduceMotion ? false : { opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.97 }}
                transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
                className="flex items-center gap-2 rounded-full bg-glow-soft py-1 pl-3.5 pr-1 text-[13px] text-foreground shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--glow-ink)_50%,transparent),0_10px_26px_-14px_var(--glow)]"
              >
                <span aria-hidden className="glow-dot size-2 rounded-full bg-glow-ink text-glow-ink" />
                <span>
                  Showing <span className="font-medium">{house.name}</span> only
                </span>
                <button
                  type="button"
                  onClick={() => focusHouse(null)}
                  className="ml-1 flex items-center gap-1 rounded-full bg-[var(--chip-active)] py-1 pl-2.5 pr-2 text-xs text-foreground outline-none transition-colors hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  Show all houses
                  <XIcon aria-hidden className="size-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          <p className="text-sm font-light text-muted-foreground">{today}</p>
        </div>
      </header>

      <section className="grid grid-cols-1 gap-3 sm:gap-4 xl:grid-cols-12" aria-label="This month">
        <div className="xl:col-span-5 [&>*]:h-full">
          {month && (
            <RentThisMonth
              month={month}
              previous={previous}
              expected={view.expected}
              rate={view.collectionRate}
              houses={properties}
              activeId={houseId}
            />
          )}
        </div>

        <div className="flex flex-col gap-3 sm:gap-4 xl:col-span-7">
          <CoverageTiles view={view} loading={attention.loading} onOpen={() => goTo("tenants")} />
          <OccupancyAndBalance view={view} loading={attention.loading} />
        </div>
      </section>

      <section aria-label="Houses">
        <HouseCards
          houses={properties}
          activeId={houseId}
          attentionByHouse={attention.byProperty}
          onFocus={focusHouse}
          onOpen={openProperty}
        />
      </section>

      <section className="grid grid-cols-1 gap-3 sm:gap-4 xl:grid-cols-12" aria-label="Money in">
        <div className="xl:col-span-8 [&>*]:h-full">
          <TrendChart months={view.months} scopeName={view.scopeName} />
        </div>
        <div className="xl:col-span-4 [&>*]:h-full">
          <RecentPayments payments={view.recentPayments} onOpenTenant={openTenant} toneOf={toneOf} />
        </div>
      </section>

      <section aria-label="Follow up">
        <FollowUpList
          rows={view.attentionRows}
          loading={attention.loading}
          onOpenTenant={openTenant}
          onSeeAll={() => goTo("finance")}
          toneOf={toneOf}
        />
      </section>

      <HouseSwitcher houses={properties} activeId={houseId} onSelect={focusHouse} />
    </div>
  );
}
