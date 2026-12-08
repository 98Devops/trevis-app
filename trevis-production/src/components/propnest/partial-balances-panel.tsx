import { useMemo, useState } from "react";
import { Panel } from "./panel";
import { money } from "./fmt";
import { useNav } from "@/lib/propnest-nav";
import { usePortfolioFinance } from "./coverage-context";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SearchIcon, WalletIcon } from "lucide-react";
// Engine-derived: partial balances come from the coverage rows the app already
// loads (per-cycle shortfalls), NOT from monthly_obligations. Single source.
import { buildPartialLedger } from "@/services/partialBalanceService.js";

type PartialLine = {
  id: string;
  studentId: string;
  name: string;
  room: string;
  property: string;
  propertyColor: string | null;
  rangeLabel: string;
  monthLabel: string;
  rent: number;
  applied: number;
  shortfall: number;
  isOverdue: boolean;
};

/**
 * Partial balances — the tracked money owed from short payments (Sasha paid $100
 * of $150 → $50). Read ONLY from the coverage engine's per-cycle shortfalls, so
 * this panel, the "Balance owed" KPI and the tenant drawer always agree. Covered
 * partial payers only (a lapsed under-payer is counted under Overdue). Lives
 * inside Finance. The row label is the cycle date RANGE — never a calendar-month
 * string derived from payment metadata.
 */
export function PartialBalancesPanel() {
  const { openTenant } = useNav();
  const { records, loading } = usePortfolioFinance();

  const [search, setSearch] = useState("");

  const rows = useMemo(() => buildPartialLedger(records) as PartialLine[], [records]);
  const total = useMemo(() => Math.round(rows.reduce((a, r) => a + r.shortfall, 0) * 100) / 100, [rows]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      r.name.toLowerCase().includes(q) || r.property.toLowerCase().includes(q) ||
      r.room.toLowerCase().includes(q) || r.rangeLabel.toLowerCase().includes(q));
  }, [rows, search]);

  return (
    <Panel>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div>
          <h3 className="text-base font-semibold text-foreground">Partial balances</h3>
          <p className="text-xs text-muted-foreground">
            Every unpaid short month across the portfolio — covered or overdue.
            {" "}
            <span className="font-medium text-amber-600 dark:text-amber-400">{money(total)}</span> across {rows.length} month{rows.length === 1 ? "" : "s"}.
          </p>
        </div>
        <div className="relative w-full max-w-xs">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tenant, room, month…" className="pl-9" />
        </div>
      </header>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="ps-5">Tenant</TableHead>
            <TableHead>Property / Room</TableHead>
            <TableHead>Month</TableHead>
            <TableHead className="text-right tabular-nums">Rent</TableHead>
            <TableHead className="text-right tabular-nums">Paid</TableHead>
            <TableHead className="pe-5 text-right tabular-nums">Balance</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="h-24 text-center text-sm text-muted-foreground">
                {rows.length === 0 ? (
                  <span className="inline-flex items-center gap-2"><WalletIcon className="size-4" /> {loading ? "Loading balances…" : "No partial balances — every month is paid in full. 🎉"}</span>
                ) : "No balances match your search."}
              </TableCell>
            </TableRow>
          ) : filtered.map((r) => (
            <TableRow key={r.id} className="h-12">
              <TableCell className="ps-5 font-medium">
                <button type="button" onClick={() => openTenant(r.studentId)} className="text-left hover:underline">{r.name}</button>
                {r.isOverdue && (
                  <span className="ml-2 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">overdue</span>
                )}
              </TableCell>
              <TableCell className="text-muted-foreground">
                <span className="font-medium" style={{ color: r.propertyColor ?? undefined }}>{r.property}</span>
                <span className="text-muted-foreground/70"> · {r.room}</span>
              </TableCell>
              <TableCell className="tabular-nums text-muted-foreground">{r.rangeLabel}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{money(r.rent)}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{money(r.applied)}</TableCell>
              <TableCell className="pe-5 text-right tabular-nums">
                <span className="font-semibold text-amber-600 dark:text-amber-400">{money(r.shortfall)}</span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}
