import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SearchIcon } from "lucide-react";
import { Panel } from "./panel";
import { StatCard } from "./stat-card";
import { DeltaPill } from "./delta-pill";
import { DisplayStatusBadge, displaySubLabel, balanceNote } from "./coverage";
import { money } from "./fmt";
import { usePortfolio, usePortfolioCoverage, usePortfolioAttention, usePortfolioFinance } from "./use-portfolio";
import { useNav } from "@/lib/propnest-nav";
import { cn } from "@/lib/utils";

// Same lenses as Finance: Overdue + Partial are the two ways to owe (Partial is
// money-based), the rest are coverage badges. (No 'Owing' chip.)
type Filter = "ALL" | "OVERDUE" | "DUE_TODAY" | "PARTIAL" | "EXPIRING_SOON" | "PAID_UP";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "ALL",            label: "All" },
  { key: "OVERDUE",        label: "Overdue" },
  { key: "DUE_TODAY",      label: "Due today" },
  { key: "PARTIAL",        label: "Partial" },
  { key: "EXPIRING_SOON",  label: "Expiring soon" },
  { key: "PAID_UP",        label: "Paid up" },
];

export function Tenants() {
  const { allTenants, totals } = usePortfolio();
  const { loading } = usePortfolioCoverage();
  const { count: attentionCount, totalBalanceDue } = usePortfolioAttention();
  // Engine-derived balances (balanceOwed) — replaces the legacy calendar-month
  // rent−paid figure that reset to full rent every 1st.
  const { records: financeRecords } = usePortfolioFinance();
  const { openProperty, openTenant } = useNav();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");

  // One shared coverage row per tenant (balanceDue, displayStatus, paidUntil…) —
  // the same records Finance renders, so the two pages can never disagree.
  const rowById = useMemo(
    () => new Map(financeRecords.map((r) => [r.id, r])),
    [financeRecords],
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTenants
      .map((t) => {
        const cov = rowById.get(t.id) ?? null;
        return { ...t, cov, balanceDue: cov?.balanceDue ?? 0 };
      })
      .filter((t) => {
        if (q && !(t.name.toLowerCase().includes(q) || t.property.toLowerCase().includes(q) || t.room.toLowerCase().includes(q))) return false;
        // Partial is money-based (catches overdue under-payers too); the rest
        // match the coverage badge.
        if (filter === "PARTIAL") return (t.cov?.partialShortAmount ?? 0) > 0;
        if (filter !== "ALL") return t.cov?.displayStatus === filter;
        return true;
      });
  }, [allTenants, rowById, search, filter]);


  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            <span className="text-brand-gradient">Tenants</span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {allTenants.length} active tenant{allTenants.length === 1 ? "" : "s"} across {totals.totalBeds} bed{totals.totalBeds === 1 ? "" : "s"}
            {loading && <span className="ml-2 italic">· loading coverage…</span>}
          </p>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          featured
          label="Active tenants"
          value={String(allTenants.length)}
          caption={`${totals.occupancyRate}% occupancy`}
          progress={totals.occupancyRate}
        />
        <StatCard
          label="Coverage current"
          value={String(Math.max(0, allTenants.length - attentionCount))}
          caption="paid through future"
        />
        <StatCard
          label="Needs attention"
          value={String(attentionCount)}
          delta={attentionCount > 0
            ? <DeltaPill tone="negative">{attentionCount}</DeltaPill>
            : <DeltaPill tone="positive">0</DeltaPill>}
          caption={attentionCount === 0 ? "All up to date" : "Coverage expired or ends today"}
        />
        <StatCard
          label="Outstanding"
          value={money(totalBalanceDue)}
          caption="Overdue + partial across the portfolio"
        />
      </section>

      <Panel>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  filter === f.key
                    ? "bg-brand-gradient border-transparent text-white shadow-sm"
                    : "border-border text-muted-foreground hover:bg-muted",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="relative w-full max-w-sm">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tenants, property, room…"
              className="pl-9"
            />
          </div>
        </header>
        <div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-5">Tenant</TableHead>
                <TableHead>Property / Room</TableHead>
                <TableHead>Coverage</TableHead>
                <TableHead className="text-right tabular-nums">Rent</TableHead>
                <TableHead className="pe-5 text-right tabular-nums">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-sm text-muted-foreground">
                    No tenants match your filter.
                  </TableCell>
                </TableRow>
              ) : rows.map((t) => (
                <TableRow key={t.id} className="h-12">
                  <TableCell className="ps-5 font-medium">
                    <button
                      type="button"
                      onClick={() => openTenant(t.id)}
                      className="text-left hover:underline"
                    >
                      {t.name}
                    </button>
                  </TableCell>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => openProperty(t.propertyId)}
                      className="text-left text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <span className="font-medium" style={{ color: t.propertyColor }}>{t.property}</span>
                      <span className="text-muted-foreground/70"> · {t.room}</span>
                    </button>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <DisplayStatusBadge row={t.cov} />
                      <span className="text-xs text-muted-foreground">{displaySubLabel(t.cov)}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{money(t.rent)}</TableCell>
                  <TableCell className="pe-5 text-right tabular-nums">
                    <span className={cn(
                      "font-semibold",
                      (t.cov?.overdueAmount ?? 0) > 0 ? "text-rose-600 dark:text-rose-400"
                        : (t.cov?.partialShortAmount ?? 0) > 0 ? "text-amber-600 dark:text-amber-400"
                        : "text-foreground",
                    )}>{t.balanceDue > 0 ? money(t.balanceDue) : "—"}</span>
                    {t.cov && balanceNote(t.cov) && (
                      <div className="text-[11px] text-muted-foreground">{balanceNote(t.cov)}</div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>
    </div>
  );
}
