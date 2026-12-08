import { Area, AreaChart, CartesianGrid, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money, moneyCompact } from "@/components/propnest/fmt";
import { GlassCard, PaneHeader } from "./parts";
import type { MonthTotal } from "./house-view";

/**
 * Twelve months of rent received as one thin line, with this month marked.
 * This is where to look back: pointing at a month shows its figure in a small
 * label and changes nothing else on the page.
 */
export function TrendChart({ months, scopeName }: { months: MonthTotal[]; scopeName: string }) {
  const total = months.reduce((sum, m) => sum + m.collected, 0);
  const best = months.reduce((top, m) => (m.collected > top.collected ? m : top), months[0]);
  const inView = months[months.length - 1];
  const labelOf = new Map(months.map((m) => [m.key, m.label]));

  return (
    <GlassCard className="flex flex-col">
      <PaneHeader
        title="The last 12 months"
        note={`Rent received, ${scopeName.toLowerCase() === "all houses" ? "all houses" : scopeName}. Point at a month for its figure.`}
        action={
          <div className="text-right">
            <div className="text-xl font-light tracking-[-0.02em] text-foreground">{money(total)}</div>
            {best && best.collected > 0 && (
              <div className="text-xs font-light text-muted-foreground">
                best month {best.label}, {moneyCompact(best.collected)}
              </div>
            )}
          </div>
        }
      />
      {/* Inline height so the chart has a size on first paint. */}
      <div className="w-full flex-1 px-3 pb-3 pt-4" style={{ minHeight: 232 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={months} margin={{ top: 12, right: 18, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="trend-line" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--glow-ink)" stopOpacity={0} />
                <stop offset="28%" stopColor="var(--glow-ink)" stopOpacity={0.7} />
                <stop offset="100%" stopColor="var(--glow-ink)" stopOpacity={1} />
              </linearGradient>
              <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--glow-ink)" stopOpacity={0.1} />
                <stop offset="100%" stopColor="var(--glow-ink)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="currentColor" strokeOpacity={0.05} vertical={false} />
            <XAxis
              dataKey="key"
              tickFormatter={(key) => labelOf.get(String(key)) ?? ""}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "currentColor", opacity: 0.6, fontSize: 11, fontWeight: 300 }}
              interval={0}
              dy={6}
            />
            <YAxis
              tickFormatter={(v) => moneyCompact(Number(v))}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "currentColor", opacity: 0.6, fontSize: 11, fontWeight: 300 }}
              tickCount={3}
              width={50}
            />
            <Tooltip
              cursor={{ stroke: "currentColor", strokeOpacity: 0.25, strokeWidth: 1 }}
              contentStyle={{
                background: "var(--glass-solid)",
                border: "1px solid var(--glass-edge-lo)",
                borderRadius: 12,
                fontSize: 12,
                backdropFilter: "blur(20px)",
                boxShadow: "0 14px 34px -10px var(--glass-shadow)",
              }}
              labelStyle={{ color: "var(--muted-foreground)", fontWeight: 300 }}
              itemStyle={{ color: "var(--foreground)" }}
              labelFormatter={(key) => months.find((m) => m.key === key)?.title ?? String(key)}
              formatter={(value) => [money(Number(value)), "Received"]}
            />
            {inView && (
              <ReferenceLine x={inView.key} stroke="var(--glow-ink)" strokeOpacity={0.35} strokeWidth={1} />
            )}
            <Area
              type="monotone"
              dataKey="collected"
              stroke="url(#trend-line)"
              strokeWidth={1}
              fill="url(#trend-fill)"
              dot={false}
              activeDot={{ r: 3, fill: "var(--glow-ink)", stroke: "var(--glass-edge-hi)", strokeWidth: 1 }}
              isAnimationActive={false}
              style={{ filter: "drop-shadow(0 0 4px var(--glow-soft))" }}
            />
            {inView && (
              <ReferenceDot
                x={inView.key}
                y={inView.collected}
                r={3.5}
                fill="var(--glow-ink)"
                stroke="var(--glass-edge-hi)"
                strokeWidth={1}
                style={{ filter: "drop-shadow(0 0 6px var(--glow))" }}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </GlassCard>
  );
}
