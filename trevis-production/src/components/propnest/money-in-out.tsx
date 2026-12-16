import { useMemo, useState } from "react";
import { Panel } from "./panel";
import { StatCard } from "./stat-card";
import { moneyExact, formatDate } from "./fmt";
import { usePortfolio } from "./use-portfolio";
import { useMoney, type CostRow, type RefundRow } from "./use-money";
import { CostSheet } from "./modals/cost-sheet";
import { RecordRefundSheet } from "./modals/record-refund-sheet";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Download, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import { downloadCsv, timestamp } from "@/lib/csv";
import { toast } from "sonner";
import { monthKey } from "@/services/incomeLedger.js";
import { monthlyMoney, costsInMonth, refundsInMonth } from "@/services/moneyLedger.js";
import { deleteCost } from "@/services/costService.js";
import { deleteRefund } from "@/services/refundService.js";

const ALL = "__all__";

type MonthRow = {
  key: string; label: string; received: number; refunds: number; netRent: number;
  fixed: number; variable: number; costs: number; left: number; shared: number;
};
type CountedCost = CostRow & { counted: number };
type PendingDelete =
  | { type: "cost"; id: string; label: string }
  | { type: "refund"; id: string; label: string };

/** "2026-12" → "Dec 2026" (or "December 2026"). */
const monthLabel = (key: string, long = false) => {
  const [y, m] = key.split("-").map(Number);
  if (!y || !m) return key;
  return new Date(y, m - 1, 1).toLocaleString("en-US", { month: long ? "long" : "short", year: "numeric" });
};

/**
 * Finance → Money in and out (admins only): rent received, refunds and costs
 * month by month, and what is left. Every figure comes from
 * services/moneyLedger.js; nothing is worked out here. "Received" is the income
 * ledger's figure, so it always matches the Dashboard's chart, and recording a
 * refund or a cost never changes it.
 */
export function MoneyInOut() {
  const { properties, ledger } = usePortfolio();
  const { refunds, costs, loading, error, refreshMoney } = useMoney();

  const [house, setHouse] = useState<string>(ALL);
  const propertyId = house === ALL ? null : house;
  // One "now" for the whole screen so every figure agrees on the current month.
  const now = useMemo(() => new Date(), []);
  const currentKey = monthKey(now) as string;

  const rows = useMemo(
    () => monthlyMoney({ ledger, refunds, costs, now, months: 12, propertyId }) as MonthRow[],
    [ledger, refunds, costs, now, propertyId],
  );
  const current = rows[rows.length - 1];
  const newestFirst = useMemo(() => [...rows].reverse(), [rows]);
  const sharedTotal = useMemo(() => Math.round(rows.reduce((s, r) => s + r.shared, 0) * 100) / 100, [rows]);

  // Months offered by the two lists: the 12 on the table, plus any older month
  // that has a refund or a cost dated in it (a back-dated entry stays reachable).
  const monthOptions = useMemo(() => {
    const keys = new Set(rows.map((r) => r.key));
    for (const r of refunds) if (r.refund_date) keys.add(r.refund_date.slice(0, 7));
    for (const c of costs) if (c.cost_date && c.cost_date.slice(0, 7) <= currentKey) keys.add(c.cost_date.slice(0, 7));
    return [...keys].sort().reverse();
  }, [rows, refunds, costs, currentKey]);

  const [costMonth, setCostMonth] = useState(currentKey);
  const [refundMonth, setRefundMonth] = useState(currentKey);

  const costList = useMemo(
    () => costsInMonth(costs, costMonth, currentKey, propertyId) as CountedCost[],
    [costs, costMonth, currentKey, propertyId],
  );
  const refundList = useMemo(
    () => refundsInMonth(refunds, refundMonth, propertyId) as RefundRow[],
    [refunds, refundMonth, propertyId],
  );
  const refundsThisMonth = useMemo(
    () => (refundsInMonth(refunds, currentKey, propertyId) as RefundRow[]).length,
    [refunds, currentKey, propertyId],
  );

  const houseName = (id: string | null) => properties.find((p) => p.id === id)?.name ?? null;

  const [costOpen, setCostOpen] = useState(false);
  const [editing, setEditing] = useState<CostRow | null>(null);
  const [refundOpen, setRefundOpen] = useState(false);
  const [pending, setPending] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openAddCost = () => { setEditing(null); setCostOpen(true); };
  const openEditCost = (c: CostRow) => { setEditing(c); setCostOpen(true); };

  const confirmDelete = async () => {
    if (!pending) return;
    setDeleting(true);
    const what = pending.type === "cost" ? "cost" : "refund";
    try {
      const { error: failed } = (pending.type === "cost" ? await deleteCost(pending.id) : await deleteRefund(pending.id)) as {
        error: { message?: string } | null;
      };
      if (failed) {
        toast.error(`Could not delete the ${what}`, { description: failed.message ?? "Unknown error from the database." });
        return;
      }
      refreshMoney();
      toast.success(pending.type === "cost" ? "Cost deleted" : "Refund deleted", { description: pending.label });
      setPending(null);
    } catch (err) {
      toast.error(`Could not delete the ${what}`, { description: err instanceof Error ? err.message : "Unknown error" });
    } finally {
      setDeleting(false);
    }
  };

  const exportCsv = () => {
    const headers = ["Month", "Rent received", "Refunds", "Net rent", "Fixed costs", "Variable costs", "Total costs", "Left after costs"] as const;
    const body = newestFirst.map((r) => [r.label, r.received, r.refunds, r.netRent, r.fixed, r.variable, r.costs, r.left]);
    const scope = propertyId ? (houseName(propertyId) ?? "house").replace(/\s+/g, "_").replace(/[^\w-]/g, "") : "all_houses";
    downloadCsv(`PropNest_money_in_and_out_${scope}_${timestamp()}.csv`, headers, body);
    toast.success("Exported", { description: `12 months, ${propertyId ? houseName(propertyId) ?? "one house" : "all houses"}.` });
  };

  // The two tables could not be read. Say so here and nowhere else; showing
  // zeros for refunds and costs would be a wrong answer, not a missing one.
  if (error) {
    return (
      <Panel>
        <div className="space-y-3 px-5 py-8 text-center">
          <h3 className="text-base font-semibold text-foreground">Refunds and costs could not be loaded</h3>
          <p className="mx-auto max-w-md text-sm text-muted-foreground">
            The rest of the system is not affected. Check the connection and try again.
          </p>
          <p className="mx-auto max-w-md break-words text-xs text-muted-foreground">{error}</p>
          <Button variant="outline" onClick={() => refreshMoney()} disabled={loading}>
            {loading && <Loader2Icon className="animate-spin" />}
            Try again
          </Button>
        </div>
      </Panel>
    );
  }

  const thisMonth = monthLabel(currentKey, true).split(" ")[0];
  const scopeNote = propertyId ? houseName(propertyId) ?? "This house" : "All houses";

  return (
    <>
      <section className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          Rent received, refunds and costs, counted in the month the money moved.
          {loading && <span className="ml-1 italic">Loading…</span>}
        </p>
        <div className="flex items-center gap-2">
          <label htmlFor="mio-house" className="text-sm text-muted-foreground">House</label>
          <Select value={house} onValueChange={setHouse}>
            <SelectTrigger id="mio-house" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All houses</SelectItem>
              {properties.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>

      {current && (
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            featured
            label="Rent received"
            value={moneyExact(current.received)}
            caption={`${thisMonth} so far`}
          />
          <StatCard
            label="Refunds"
            value={moneyExact(current.refunds)}
            caption={refundsThisMonth > 0 ? `${refundsThisMonth} refund${refundsThisMonth === 1 ? "" : "s"} in ${thisMonth}` : `none in ${thisMonth}`}
          />
          <StatCard
            label="Costs"
            value={moneyExact(current.costs)}
            caption={current.costs > 0 ? `${moneyExact(current.fixed)} fixed + ${moneyExact(current.variable)} variable` : `none recorded for ${thisMonth}`}
          />
          <StatCard
            label="Left after costs"
            value={<span className={cn(current.left < 0 && "text-rose-600 dark:text-rose-400")}>{moneyExact(current.left)}</span>}
            caption="received, less refunds and costs"
          />
        </section>
      )}

      <Panel>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-foreground">Month by month</h3>
            <p className="text-xs text-muted-foreground">{scopeNote}, last 12 months, newest first.</p>
          </div>
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download /> Export CSV
          </Button>
        </header>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-5">Month</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Refunds</TableHead>
              <TableHead className="text-right">Net rent</TableHead>
              <TableHead className="text-right">Fixed costs</TableHead>
              <TableHead className="text-right">Variable costs</TableHead>
              <TableHead className="pe-5 text-right">Left</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {newestFirst.map((r) => (
              <TableRow key={r.key} className="h-11">
                <TableCell className="ps-5 font-medium">
                  {r.label}
                  {r.key === currentKey && <span className="ml-1.5 text-xs font-normal text-muted-foreground">so far</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{moneyExact(r.received)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{r.refunds > 0 ? moneyExact(r.refunds) : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{moneyExact(r.netRent)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{r.fixed > 0 ? moneyExact(r.fixed) : "—"}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{r.variable > 0 ? moneyExact(r.variable) : "—"}</TableCell>
                <TableCell className={cn("pe-5 text-right font-semibold tabular-nums", r.left < 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground")}>
                  {moneyExact(r.left)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <footer className="space-y-1 border-t px-5 py-3 text-xs text-muted-foreground">
          <p>Net rent is received less refunds. Left is net rent less costs. It is not a profit figure: it leaves out anything not entered here.</p>
          {propertyId && sharedTotal > 0 && (
            <p>
              Not counted for this house: costs recorded for the whole business,{" "}
              <span className="font-medium tabular-nums text-foreground">{moneyExact(current?.shared ?? 0)}</span> in {thisMonth} and{" "}
              <span className="font-medium tabular-nums text-foreground">{moneyExact(sharedTotal)}</span> over these 12 months. Choose All houses to include them.
            </p>
          )}
        </footer>
      </Panel>

      <Panel>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-foreground">Costs</h3>
            <p className="text-xs text-muted-foreground">
              What counts in {monthLabel(costMonth, true)}. A fixed cost repeats every month until it is ended.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <MonthSelect id="mio-cost-month" label="Month for the costs list" value={costMonth} onChange={setCostMonth} options={monthOptions} />
            <Button size="sm" variant="gradient" onClick={openAddCost}>
              <PlusIcon /> Add cost
            </Button>
          </div>
        </header>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-5">When</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>House</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="pe-5 w-24 text-right"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {costList.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 whitespace-normal text-center text-sm text-muted-foreground">
                  No costs count in {monthLabel(costMonth, true)}{propertyId ? " for this house" : ""}. Use Add cost to enter one.
                </TableCell>
              </TableRow>
            ) : costList.map((c) => (
              <TableRow key={c.id} className="h-12">
                <TableCell className="ps-5 tabular-nums text-muted-foreground">
                  {c.kind === "fixed" ? (
                    <>
                      <span className="text-foreground">Every month</span>
                      <div className="text-xs">
                        from {monthLabel(c.cost_date.slice(0, 7))}{c.ends_on ? ` to ${monthLabel(c.ends_on.slice(0, 7))}` : ""}
                      </div>
                    </>
                  ) : formatDate(c.cost_date)}
                </TableCell>
                <TableCell>
                  <span className="font-medium text-foreground">{c.category}</span>
                  {c.description && <div className="text-xs text-muted-foreground">{c.description}</div>}
                </TableCell>
                <TableCell className="text-muted-foreground">{c.property_id ? houseName(c.property_id) ?? "Removed house" : "Whole business"}</TableCell>
                <TableCell className="text-muted-foreground">{c.kind === "fixed" ? "Fixed" : "Variable"}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums text-foreground">{moneyExact(c.counted)}</TableCell>
                <TableCell className="pe-5 text-right">
                  <Button size="icon-sm" variant="ghost" onClick={() => openEditCost(c)} aria-label={`Change cost: ${c.category}${c.description ? `, ${c.description}` : ""}`}>
                    <PencilIcon />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                    onClick={() => setPending({ type: "cost", id: c.id, label: `${c.category}${c.description ? `, ${c.description}` : ""}, ${moneyExact(c.amount)}${c.kind === "fixed" ? " a month" : ""}` })}
                    aria-label={`Delete cost: ${c.category}${c.description ? `, ${c.description}` : ""}`}
                  >
                    <Trash2Icon />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>

      <Panel>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-foreground">Refunds</h3>
            <p className="text-xs text-muted-foreground">
              Money given back in {monthLabel(refundMonth, true)} to tenants who have left.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <MonthSelect id="mio-refund-month" label="Month for the refunds list" value={refundMonth} onChange={setRefundMonth} options={monthOptions} />
            <Button size="sm" variant="gradient" onClick={() => setRefundOpen(true)}>
              <PlusIcon /> Record refund
            </Button>
          </div>
        </header>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-5">Date</TableHead>
              <TableHead>Tenant</TableHead>
              <TableHead>House</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Method</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="pe-5 w-14 text-right"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {refundList.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 whitespace-normal text-center text-sm text-muted-foreground">
                  No refunds in {monthLabel(refundMonth, true)}{propertyId ? " for this house" : ""}.
                </TableCell>
              </TableRow>
            ) : refundList.map((r) => (
              <TableRow key={r.id} className="h-12">
                <TableCell className="ps-5 tabular-nums text-muted-foreground">{formatDate(r.refund_date)}</TableCell>
                <TableCell className="font-medium text-foreground">{r.student_name}</TableCell>
                <TableCell className="text-muted-foreground">{r.property_id ? houseName(r.property_id) ?? "Removed house" : "—"}</TableCell>
                <TableCell className="max-w-56 whitespace-normal text-muted-foreground">{r.reason || "—"}</TableCell>
                <TableCell className="text-muted-foreground">{r.method}</TableCell>
                <TableCell className="text-right tabular-nums">
                  <span className="font-semibold text-foreground">{moneyExact(r.amount)}</span>
                  {r.suggested_amount != null && Math.abs(r.suggested_amount - r.amount) >= 0.005 && (
                    <div className="text-[11px] text-muted-foreground">suggested {moneyExact(r.suggested_amount)}</div>
                  )}
                </TableCell>
                <TableCell className="pe-5 text-right">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                    onClick={() => setPending({ type: "refund", id: r.id, label: `${moneyExact(r.amount)} to ${r.student_name}, ${formatDate(r.refund_date)}` })}
                    aria-label={`Delete refund of ${moneyExact(r.amount)} to ${r.student_name}`}
                  >
                    <Trash2Icon />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>

      <CostSheet open={costOpen} onOpenChange={setCostOpen} cost={editing} defaultPropertyId={propertyId} />
      <RecordRefundSheet open={refundOpen} onOpenChange={setRefundOpen} />

      <AlertDialog open={!!pending} onOpenChange={(o) => { if (!o && !deleting) setPending(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pending?.type === "cost" ? "Delete this cost?" : "Delete this refund?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.label}.{" "}
              {pending?.type === "cost"
                ? "It is removed from every month it was counted in. To stop a fixed cost from now on, change it and set an end date instead."
                : "The figures go back to what they were before it was recorded. To correct a refund, delete it and record it again."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); confirmDelete(); }}
              disabled={deleting}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting && <Loader2Icon className="animate-spin" />}
              {pending?.type === "cost" ? "Delete cost" : "Delete refund"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function MonthSelect({
  id, label, value, onChange, options,
}: { id: string; label: string; value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} size="sm" className="w-32" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((k) => (
          <SelectItem key={k} value={k}>{monthLabel(k)}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
