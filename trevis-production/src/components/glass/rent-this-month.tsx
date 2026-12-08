import { money } from "@/components/propnest/fmt";
import { CountUp, GlassCard, PaneHeader } from "./parts";
import type { MonthTotal } from "./house-view";

type House = { id: string; name: string; color?: string; collected: number };

type Props = {
  /** The current month's figures for the house in view (or all houses). */
  month: MonthTotal;
  /** The month before it, for the "last month" figure. */
  previous?: MonthTotal;
  /** What current tenants owe this month, and the share of it they have paid. */
  expected: number;
  rate: number;
  /** Every house with what it has received this month, whichever is in view. */
  houses: House[];
  /** The house in view, or null for all houses. */
  activeId: string | null;
  today?: Date;
};

/**
 * Where this month stands, and nothing else: what has come in, against what is
 * expected, and which house it came from. It always shows the current month —
 * nothing here responds to the pointer. Looking back over the year is the
 * chart's job, further down the page.
 */
export function RentThisMonth({ month, previous, expected, rate, houses, activeId, today = new Date() }: Props) {
  const received = Math.max(0, Math.min(100, rate));
  const day = today.getDate();
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const monthGone = (day / daysInMonth) * 100;

  // The split by house always covers every house, so one house in view can be
  // seen against the rest.
  const fromHouses = houses.reduce((sum, h) => sum + h.collected, 0);
  // Rent from tenants with no room on record belongs to no house.
  const unplaced = activeId === null ? Math.max(0, month.collected - fromHouses) : 0;
  const whole = fromHouses + unplaced;
  const active = activeId ? houses.find((h) => h.id === activeId) ?? null : null;
  const share = active && whole > 0 ? Math.round((active.collected / whole) * 100) : null;
  const parts = [
    ...houses.map((h) => ({ key: h.id, name: h.name, amount: h.collected, colour: h.color ?? "var(--glow-ink)", on: !active || h.id === active.id })),
    ...(unplaced > 0 ? [{ key: "unplaced", name: "No room on record", amount: unplaced, colour: "var(--muted-foreground)", on: true }] : []),
  ];

  return (
    <GlassCard className="flex flex-col">
      <PaneHeader title="Rent received" note={`${month.title}, so far`} />

      <div className="flex flex-1 flex-col justify-center gap-8 px-6 py-6">
        {/* What has come in, against what is expected. */}
        <div>
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[clamp(2.75rem,5vw,3.5rem)] font-light leading-none tracking-[-0.04em] text-foreground">
                <CountUp value={month.collected} format={money} />
              </div>
              <p className="mt-2.5 text-sm font-light text-muted-foreground">
                of the <span className="text-foreground">{money(expected)}</span> expected this month
              </p>
            </div>
            <div className="shrink-0 pb-0.5 text-right">
              <div className="text-[1.75rem] font-light leading-none tracking-[-0.03em] text-glow-ink">{rate}%</div>
              <div className="mt-1.5 text-xs font-light text-muted-foreground">received</div>
            </div>
          </div>

          <div className="relative mt-5">
            <div
              role="meter"
              aria-label="Share of this month's expected rent received"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={received}
              className="h-2.5 overflow-hidden rounded-full bg-foreground/8 shadow-[inset_0_0_0_1px_var(--hairline)]"
            >
              <div
                className="h-full rounded-full transition-[width] duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)]"
                style={{
                  width: `${received}%`,
                  background: "linear-gradient(90deg, color-mix(in srgb, var(--glow-ink) 62%, transparent), var(--glow-ink))",
                  boxShadow: "0 0 14px -1px var(--glow)",
                }}
              />
            </div>
            {/* How far through the month today is, so the bar can be read
                against it: fill past the mark means rent is coming in early. */}
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-1.5 -top-1.5 w-px bg-foreground/60"
              style={{ left: `${monthGone}%` }}
            />
          </div>
          <p className="mt-3 text-xs font-light text-muted-foreground">
            The mark is today, day {day} of {daysInMonth}.
          </p>
        </div>

        {/* Which house it came from. */}
        <div>
          <h3 className="text-[13px] text-foreground">
            {whole === 0
              ? "Nothing received yet this month"
              : active && share !== null
                ? `${active.name} brought in ${share}% of all rent this month`
                : "Where it came from"}
          </h3>
          {whole > 0 && (
            <>
              <div className="mt-3 flex h-2.5 gap-[3px]" aria-hidden>
                {parts.filter((p) => p.amount > 0).map((p) => (
                  <div
                    key={p.key}
                    className="min-w-1 rounded-full transition-[flex-grow,opacity] duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)]"
                    style={{ flexGrow: p.amount, flexBasis: 0, background: p.colour, opacity: p.on ? 1 : 0.28 }}
                  />
                ))}
              </div>
              <ul className="mt-3.5 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                {parts.map((p) => (
                  <li
                    key={p.key}
                    className="flex items-center gap-2 text-xs transition-opacity duration-300"
                    style={{ opacity: p.on ? 1 : 0.6 }}
                  >
                    <span aria-hidden className="size-2 shrink-0 rounded-[3px]" style={{ background: p.colour }} />
                    <span className="min-w-0 flex-1 truncate font-light text-muted-foreground">{p.name}</span>
                    <span className="text-foreground">{money(p.amount)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <dl className="mx-6 mb-6 grid grid-cols-3 divide-x divide-hairline/70 border-t border-hairline/70 pt-4 text-center">
        <div className="px-2">
          <dt className="text-xs font-light text-muted-foreground">Payments</dt>
          <dd className="mt-1 text-lg font-light text-foreground">{month.payments}</dd>
        </div>
        <div className="px-2">
          <dt className="text-xs font-light text-muted-foreground">{previous ? `All of ${previous.label}` : "Last month"}</dt>
          <dd className="mt-1 text-lg font-light text-foreground">{previous ? money(previous.collected) : "—"}</dd>
        </div>
        <div className="px-2">
          <dt className="text-xs font-light text-muted-foreground">From past tenants</dt>
          <dd className="mt-1 text-lg font-light text-foreground">{money(month.former)}</dd>
        </div>
      </dl>
    </GlassCard>
  );
}
