import { useMemo, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  PlusIcon, UserMinusIcon, ExternalLinkIcon, PhoneIcon, IdCardIcon, CalendarIcon, BedSingleIcon, BuildingIcon,
  UserIcon, StickyNoteIcon, ArrowRightLeftIcon, FileDownIcon,
} from "lucide-react";
import { useNav } from "@/lib/propnest-nav";
import { useLabels } from "@/lib/vertical-labels";
// Engine modules (brief §3) — consumed without modification.
import { useAuth, useData } from "@/parts/p1_imports_context.jsx";
import { updateStudent, getStudentById } from "@/services/studentService.js";
import { recordPaymentWithCoverage } from "@/services/coverageDatabaseService.js";
import { getTransferHistory } from "@/services/transferService.js";
import { buildCoverageBreakdown } from "@/services/coverageBreakdown.js";
import { buildTenantRecord } from "@/services/tenantRecord.js";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { usePortfolio, usePortfolioCoverage } from "../use-portfolio";
import { useTenantCoverageRow } from "../coverage-context";
import { DisplayStatusBadge, coverageSubLabel } from "../coverage";
import { CoverageBreakdown } from "../coverage-breakdown";
import { EditableField } from "../editable-field";
import { money, formatDate } from "../fmt";
import { RecordPaymentSheet } from "./record-payment-sheet";
import { PaymentRowActions } from "./payment-row-actions";
import { VacateTenantDialog } from "./vacate-tenant-dialog";
import { TransferTenantSheet } from "./transfer-tenant-sheet";

/**
 * Mounted once at the shell level. Opens whenever NavContext.openTenant(id)
 * is called from anywhere (room row, Tenants table, Finance ledger).
 */
export function TenantProfileDrawer() {
  const { selectedTenantId, closeTenant, openProperty } = useNav();
  const { findTenant } = usePortfolio();
  const { coverageMap, refresh: refreshCoverage } = usePortfolioCoverage() as unknown as {
    coverageMap: Map<string, { status: string; daysRemaining?: number; daysOverdue?: number; coverageEnd?: string }>;
    refresh: () => void;
  };
  const labels = useLabels();
  const auth = useAuth() as unknown as { user?: { role?: string; id?: string; email?: string } | null } | null;
  const isAdmin = auth?.user?.role?.toUpperCase() === "ADMIN";
  const { refresh: refreshData } = useData() as unknown as { refresh: () => void };

  // Persist one student column, then reconcile every screen. Throws on error so
  // EditableField surfaces it as a toast (brief §5). updateStudent only rebuilds
  // coverage on room/status changes — these profile fields don't, so it's cheap.
  const saveField = (column: string) => async (next: string) => {
    if (!selectedTenantId) return;
    const { error } = (await updateStudent(selectedTenantId, { [column]: next || null })) as {
      error: { message: string } | null;
    };
    if (error) throw new Error(error.message);
    refreshData();
    refreshCoverage();
  };

  const [payOpen, setPayOpen] = useState(false);
  const [vacateOpen, setVacateOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  // One-click clear: the partial line whose balance is being marked paid (records
  // the exact remainder against that month via R11, then recomputes everything).
  const [clearTarget, setClearTarget] = useState<{ paymentId: string; amount: number; label: string } | null>(null);
  const [clearing, setClearing] = useState(false);
  // Download record: guards against a double tap while the two fetches run.
  const [exporting, setExporting] = useState(false);

  const doClear = async () => {
    if (!clearTarget || !selectedTenantId) return;
    setClearing(true);
    try {
      const res = (await recordPaymentWithCoverage({
        studentId: selectedTenantId,
        amount: clearTarget.amount,
        paymentDate: new Date().toISOString().slice(0, 10),
        paymentMethod: "Cash",
        receiptNumber: null,
        notes: `Balance cleared for ${clearTarget.label}`,
        recordedBy: auth?.user?.id ?? null,
        settlesPaymentId: clearTarget.paymentId,
      } as unknown as Parameters<typeof recordPaymentWithCoverage>[0])) as { rebuildError?: unknown };
      refreshData();
      refreshCoverage();
      toast[res?.rebuildError ? "warning" : "success"](
        res?.rebuildError ? "Cleared · coverage may be stale" : "Balance cleared",
        { description: res?.rebuildError ? "Run Repair Coverage from Settings." : `${money(clearTarget.amount)} recorded for ${clearTarget.label}` },
      );
    } catch (err) {
      toast.error("Couldn't clear balance", { description: err instanceof Error ? err.message : "Unknown error" });
    } finally {
      setClearing(false);
      setClearTarget(null);
    }
  };

  const found = findTenant(selectedTenantId);
  const open = !!selectedTenantId;

  // History sorting derived even when found is null to keep hook order stable.
  const sortedHistory = useMemo(() => {
    const list = found?.tenant.payHistory ?? [];
    return [...list].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }, [found]);

  // Engine-derived balance (balanceOwed via the shared coverage store) — the
  // same number the Attention list, Finance ledger, and payment sheet show.
  const covRow = useTenantCoverageRow(selectedTenantId);

  // Partial balances by month — the tracked money owed from short payments, read
  // DIRECTLY from the coverage engine's per-cycle shortfalls (no monthly_obligations,
  // no month_year). Labels are the cycle date range, so a June→Aug tenant can never
  // show a phantom "May". Empty under the legacy coverage flag.
  const openBalances = useMemo(() => (covRow?.cycles ?? []).filter((c) => c.shortfall > 0), [covRow]);

  // Tenant record & statement of account — the downloadable proof document.
  // Fetches the raw student row (check-out, emergency contact, created_at — not
  // in the portfolio shape) and the transfer trail, then assembles the model
  // from the SAME engine outputs the drawer displays (covRow, breakdown) so the
  // paper can never disagree with the screen. Works for vacated tenants too.
  const downloadRecord = async () => {
    if (!found || !selectedTenantId || exporting) return;
    setExporting(true);
    try {
      // The PDF library is loaded only now, so the app bundle stays small.
      const [{ downloadTenantRecordPdf }, { data: studentRow, error: studentErr }, { data: transfers, error: transferErr }] = await Promise.all([
        import("@/lib/tenantRecordPdf"),
        getStudentById(selectedTenantId) as Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>,
        getTransferHistory(selectedTenantId) as Promise<{ data: unknown[]; error: { message: string } | null }>,
      ]);
      if (studentErr) throw new Error(studentErr.message);
      if (transferErr) {
        // The statement is still worth having without the transfer trail.
        toast.warning("Transfer history unavailable", { description: transferErr.message });
      }
      const { tenant: t, property: prop, room: rm } = found;
      const history = (t.payHistory ?? []).filter((p) => p.date);
      const breakdown = buildCoverageBreakdown(
        history.map((p) => ({
          amount: p.amount, payment_date: p.date,
          coverStart: p.coverStart ?? null, coverEnd: p.coverEnd ?? null, coverDays: p.coverDays ?? null,
        })),
        rm.rent,
      );
      const record = buildTenantRecord({
        student: studentRow ?? {
          id: t.id, full_name: t.name, phone: t.phone, national_id: t.idNumber,
          status: t.dbStatus, check_in_date: t.date !== "—" ? t.date : null, notes: t.notes,
        },
        property: { name: prop.name },
        room: { no: rm.no, rent: rm.rent },
        payHistory: history,
        transfers: (transfers ?? []) as Parameters<typeof buildTenantRecord>[0]["transfers"],
        coverageRow: covRow as unknown as Record<string, unknown> | null,
        breakdown,
        generatedBy: auth?.user?.email ?? null,
      });
      // A real PDF file, downloaded exactly like the CSV reports — no print
      // dialog, no pop-up tab, so Android, iPhone/iPad and desktop all behave.
      const filename = downloadTenantRecordPdf(record);
      toast.success("Record PDF downloaded", {
        description: `${filename} · ${record.totals.count} payment${record.totals.count === 1 ? "" : "s"} · ${record.residence.stays.length} stay${record.residence.stays.length === 1 ? "" : "s"}`,
      });
    } catch (err) {
      toast.error("Couldn't build the record", { description: err instanceof Error ? err.message : "Unknown error" });
    } finally {
      setExporting(false);
    }
  };

  if (!found) {
    // Drawer still mounted (closed) so transitions feel right when the id arrives.
    return (
      <Sheet open={open} onOpenChange={(o) => !o && closeTenant()}>
        <SheetContent className="w-full sm:max-w-lg flex flex-col gap-0 p-0">
          <SheetHeader className="border-b">
            <SheetTitle>{labels.occupant} not found</SheetTitle>
            <SheetDescription>This record may have been removed or refreshed.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
    );
  }

  const { tenant, property, room } = found;
  const cov = coverageMap.get(tenant.id) ?? null;
  const totalPaid = sortedHistory.reduce((s, p) => s + Number(p.amount || 0), 0);
  const nowMonth = new Date().toISOString().slice(0, 7);
  const thisMonthPaid = sortedHistory
    .filter((p) => (p.date || "").startsWith(nowMonth))
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const isActive = tenant.status !== "VACATED" && tenant.status !== "VACANT";

  return (
    <>
      <Sheet open={open} onOpenChange={(o) => !o && closeTenant()}>
        <SheetContent className="w-full sm:max-w-lg flex flex-col gap-0 p-0">
          <SheetHeader className="border-b">
            <SheetTitle className="flex flex-wrap items-center gap-2">
              <span className="text-brand-gradient text-xl font-bold">{tenant.name}</span>
              {/* Lifecycle (DB) status — the legacy month-derived pill ("partial"/
                  "paid") is retired; ONE money+time status lives in the badge. */}
              {tenant.dbStatus && tenant.dbStatus !== "ACTIVE" && (
                <Badge variant="outline">{tenant.dbStatus.toLowerCase()}</Badge>
              )}
              <DisplayStatusBadge row={covRow} />
            </SheetTitle>
            <SheetDescription className="flex flex-wrap items-center gap-1.5 text-xs">
              <BuildingIcon className="size-3.5" />
              <button
                type="button"
                className="font-medium underline-offset-2 hover:underline"
                style={{ color: property.color }}
                onClick={() => { closeTenant(); openProperty(property.id); }}
              >
                {property.name}
              </button>
              <span>·</span>
              <BedSingleIcon className="size-3.5" />
              <span>{room.no}</span>
              <span>·</span>
              <span className="tabular-nums">{money(room.rent)}/{labels.ratePeriod === "month" ? "mo" : "night"}</span>
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto">
            {/* KPI strip */}
            <section className="grid grid-cols-2 gap-3 border-b p-5">
              {/* balanceOwed (engine) = time overdue + grounded partial. ONE short
                  sub-line (coverage-through date); the days KPI carries overdue. */}
              <Kpi
                label="Balance owed"
                value={money(covRow?.balanceDue ?? 0)}
                tone={(covRow?.balanceDue ?? 0) > 0 ? "negative" : "neutral"}
                sub={
                  covRow?.noCoverage
                    ? (covRow.balanceDays > 0 ? `No payments yet · ${covRow.balanceDays} days owed` : "No payments yet")
                    : covRow?.paidUntil
                      ? `Paid until ${formatDate(covRow.paidUntil)}`
                      : undefined
                }
              />
              <Kpi label="Paid this month" value={money(thisMonthPaid)} />
              <Kpi label="Paid all-time" value={money(totalPaid)} />
              <Kpi
                label={cov?.status === "OVERDUE" ? "Days overdue" : "Days remaining"}
                value={String(cov?.status === "OVERDUE" ? (cov.daysOverdue ?? 0) : (cov?.daysRemaining ?? 0))}
                tone={cov?.status === "OVERDUE" ? "negative" : "neutral"}
                sub={coverageSubLabel(cov)}
              />
            </section>

            {/* Personal info — inline-editable (brief §15 #1) */}
            <section className="space-y-3 border-b p-5">
              <h3 className="text-sm font-semibold text-foreground">Details</h3>
              <EditableField
                icon={<UserIcon className="size-4" />}
                label={`${labels.occupant} name`}
                value={tenant.name}
                placeholder="Full name"
                onSave={saveField("full_name")}
              />
              <EditableField
                icon={<PhoneIcon className="size-4" />}
                label="Phone"
                type="tel"
                value={tenant.phone}
                placeholder="e.g. +1 555 0100"
                onSave={saveField("phone")}
              />
              <EditableField
                icon={<IdCardIcon className="size-4" />}
                label="National ID"
                value={tenant.idNumber}
                placeholder="ID number"
                onSave={saveField("national_id")}
              />
              <EditableField
                icon={<CalendarIcon className="size-4" />}
                label="Check-in"
                type="date"
                value={tenant.date && tenant.date !== "—" ? tenant.date : ""}
                onSave={saveField("check_in_date")}
              />
              <EditableField
                icon={<StickyNoteIcon className="size-4" />}
                label="Notes"
                type="textarea"
                value={tenant.notes ?? ""}
                placeholder="Anything to remember…"
                onSave={saveField("notes")}
              />
            </section>

            {/* Coverage breakdown — chain-aware ledger replay (Trevis parity).
                storedCoverageEnd lets it flag cache drift vs the ledger. */}
            <CoverageBreakdown
              payHistory={sortedHistory}
              monthlyRent={room.rent}
              storedCoverageEnd={selectedTenantId ? coverageMap.get(selectedTenantId)?.coverageEnd ?? null : null}
            />

            {/* Partial balances by month — engine per-cycle shortfalls (the ONE
                source; no monthly_obligations). Labelled by cycle date range. */}
            {openBalances.length > 0 && (
              <section className="border-b p-5">
                <h3 className="mb-3 text-sm font-semibold text-foreground">Partial balances by month</h3>
                <div className="space-y-2">
                  {openBalances.map((m) => (
                    <div key={m.cycleStart} className="flex items-center justify-between gap-3 rounded-md border bg-muted/30 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <span className="font-medium text-foreground">{m.rangeLabel}</span>
                        <span className="ml-2 text-xs text-muted-foreground">paid {money(m.applied)} of {money(m.rent)}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                          {money(m.shortfall)}
                        </span>
                        {isActive && m.paymentId && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => setClearTarget({ paymentId: m.paymentId as string, amount: m.shortfall, label: m.rangeLabel })}
                          >
                            Clear
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Tap Clear once the remainder is paid — the balance clears and coverage updates.</p>
              </section>
            )}

            {/* Payment history */}
            <section className="p-5">
              <h3 className="mb-3 flex items-center justify-between text-sm font-semibold text-foreground">
                Payment history
                <span className="text-xs font-normal text-muted-foreground">
                  {sortedHistory.length} payment{sortedHistory.length === 1 ? "" : "s"}
                </span>
              </h3>
              {sortedHistory.length === 0 ? (
                <div className="rounded-md border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
                  No payments recorded yet.
                </div>
              ) : (
                <div className="overflow-hidden rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="ps-4">Date</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead>Receipt</TableHead>
                        <TableHead className="text-right tabular-nums">Amount</TableHead>
                        <TableHead className="pe-2 w-9" aria-label="Actions" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sortedHistory.map((p) => (
                        <TableRow key={p.id} className="h-11">
                          <TableCell className="ps-4 tabular-nums">
                            {p.date ? formatDate(p.date) : "—"}
                            {/* Engine-stamped covered period — the manager's
                                "$40 from 20 Jul – 1 Aug" line, automated. */}
                            {p.coverStart && p.coverEnd && (
                              <div className="text-[11px] text-muted-foreground">
                                covers {formatDate(p.coverStart)} → {formatDate(p.coverEnd)}
                                {p.coverDays ? ` · ${p.coverDays}d` : ""}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-muted-foreground">{p.method ?? "—"}</TableCell>
                          <TableCell className="text-muted-foreground">{p.receipt ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums font-semibold">{money(Number(p.amount))}</TableCell>
                          <TableCell className="pe-2">
                            <PaymentRowActions
                              payment={p}
                              canDelete={isAdmin}
                              onChanged={() => { refreshData(); refreshCoverage(); }}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t bg-card p-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { closeTenant(); openProperty(property.id); }}
            >
              <ExternalLinkIcon /> Open property
            </Button>
            <div className="flex items-center gap-2">
              {/* Available for active AND vacated tenants — a vacated tenant's
                  record is exactly the one most likely to be needed as proof.
                  Sits with the other actions, outlined, so it can't be missed. */}
              <Button
                variant="outline"
                onClick={downloadRecord}
                disabled={exporting}
                title="Download this tenant's full record: details, where they have stayed, coverage and every payment"
              >
                <FileDownIcon /> {exporting ? "Building PDF…" : "Download PDF"}
              </Button>
              {isAdmin && isActive && (
                <Button variant="outline" onClick={() => setTransferOpen(true)}>
                  <ArrowRightLeftIcon /> Transfer
                </Button>
              )}
              {isAdmin && isActive && (
                <Button variant="outline" onClick={() => setVacateOpen(true)} className="text-rose-600 hover:text-rose-700 dark:text-rose-400">
                  <UserMinusIcon /> Vacate
                </Button>
              )}
              {isActive && (
                <Button variant="gradient" onClick={() => setPayOpen(true)}>
                  <PlusIcon /> Record payment
                </Button>
              )}
            </div>
          </footer>
        </SheetContent>
      </Sheet>

      {/* Nested sheets — mounted alongside so opening one doesn't unmount the drawer */}
      <RecordPaymentSheet
        open={payOpen}
        onOpenChange={setPayOpen}
        defaultStudentId={tenant.id}
      />

      {/* One-click clear confirm — records the exact remainder against that month. */}
      <AlertDialog open={!!clearTarget} onOpenChange={(o) => { if (!o && !clearing) setClearTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear this balance?</AlertDialogTitle>
            <AlertDialogDescription>
              Records {clearTarget ? money(clearTarget.amount) : ""} as paid for {clearTarget?.label ?? "this month"} and recomputes coverage. The line disappears once the month reaches full rent.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); doClear(); }} disabled={clearing}>
              {clearing ? "Clearing…" : "Mark as paid"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <VacateTenantDialog
        open={vacateOpen}
        onOpenChange={setVacateOpen}
        tenantId={tenant.id}
        tenantName={tenant.name}
        onSuccess={closeTenant}
      />
      <TransferTenantSheet
        open={transferOpen}
        onOpenChange={setTransferOpen}
        tenantId={tenant.id}
        tenantName={tenant.name}
        fromRoomId={room.id}
        fromLabel={`${property.name} · ${room.no}`}
        currentRent={room.rent}
      />
    </>
  );
}

function Kpi({ label, value, sub, tone }: {
  label: string; value: string; sub?: string; tone?: "neutral" | "negative";
}) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`mt-1 tabular-nums text-xl font-semibold ${tone === "negative" ? "text-rose-600 dark:text-rose-400" : "text-foreground"}`}>
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

