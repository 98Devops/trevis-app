import { useEffect, useMemo, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2Icon } from "lucide-react";
import { useLabels } from "@/lib/vertical-labels";
import { localTodayISO } from "@/lib/dateGuards";
import { PAYMENT_METHODS as METHODS, type PaymentMethod as Method } from "@/lib/payment-methods";
// Engine modules (brief §3) — consumed without modification.
import { useData, useAuth } from "@/parts/p1_imports_context.jsx";
import { usePortfolioCoverage, useTenantCoverageRow } from "../coverage-context";
import { usePortfolio } from "../use-portfolio";
import { useMoney } from "../use-money";
import { moneyExact } from "../fmt";
import { RefundFacts, type RefundFactsValue } from "./refund-facts";
import { removeStudent } from "@/services/studentService.js";
import { recordRefund, refundError } from "@/services/refundService.js";
import { refundFacts, leavingDateError } from "@/services/refundCalculator.js";
import { refundedTo } from "@/services/moneyLedger.js";
import { vacateWithRefund } from "@/services/vacateWithRefund.js";

export type VacateTenantDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  tenantName: string;
  onSuccess?: () => void;
};

type Mode = "none" | "refund";

/**
 * Confirms a destructive vacate (status → VACATED). The engine soft-deletes:
 * payment history stays, coverage cache is cleared, the row is no longer ACTIVE.
 * Surfaces { error } per brief §5 and refreshes both stores on success.
 *
 * Two additions (design: docs/superpowers/specs/2026-12-08-refunds-and-costs-design.md):
 *  - "Left on": the day the tenant actually left, written to check_out_date.
 *  - An optional refund, suggested from the unused days after that date. The
 *    tenant is vacated FIRST and the refund saved second; if the refund fails
 *    the tenant stays vacated and the message says where to record it. A refund
 *    is its own record and changes nothing about coverage or "received".
 */
export function VacateTenantDialog({
  open, onOpenChange, tenantId, tenantName, onSuccess,
}: VacateTenantDialogProps) {
  const labels = useLabels();
  const { refresh: refreshData } = useData() as unknown as { refresh: () => void };
  const { refresh: refreshCoverage } = usePortfolioCoverage() as unknown as { refresh: () => void };
  const auth = useAuth() as unknown as { user?: { role?: string; id?: string } | null } | null;
  const isAdmin = auth?.user?.role?.toUpperCase() === "ADMIN";
  const { findTenant } = usePortfolio();
  const { refunds, error: moneyError, refreshMoney } = useMoney();
  // The paid-until date the screens show right now — read BEFORE the vacate
  // clears it, which is why the suggestion is worked out here and not after.
  const covRow = useTenantCoverageRow(tenantId);

  const [submitting, setSubmitting] = useState(false);
  const [leftOn, setLeftOn] = useState(localTodayISO());
  // Until the owner picks an option or types an amount, both follow the suggestion.
  const [mode, setMode] = useState<Mode | null>(null);
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>("Cash");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!open) return;
    setLeftOn(localTodayISO());
    setMode(null);
    setAmount(null);
    setMethod("Cash");
    setReason("");
    setSubmitting(false);
  }, [open]);

  const found = findTenant(tenantId);
  const tenant = found?.tenant ?? null;
  const rent = found?.room.rent ?? 0;
  const propertyId = found?.property.id ?? null;
  const checkIn = tenant && tenant.date && tenant.date !== "—" ? tenant.date : null;
  const paidUntilNow = covRow?.coverageEnd ?? null;

  const facts = useMemo<RefundFactsValue | null>(() => {
    if (!tenant) return null;
    return refundFacts({
      payHistory: tenant.payHistory,
      monthlyRent: rent,
      leftOn,
      paidUntil: paidUntilNow,
      checkIn,
      refunded: refundedTo(refunds, tenantId),
    }) as RefundFactsValue;
  }, [tenant, rent, leftOn, paidUntilNow, checkIn, refunds, tenantId]);

  const dateError = leavingDateError(leftOn, { checkIn }) as string | null;

  // Refunds are the owner's money going out: admins only, and only when the
  // refunds table could be read. Vacating itself never depends on either.
  const refundAvailable = isAdmin && !moneyError && !!facts && facts.limit > 0;
  const suggested = facts?.suggested ?? 0;
  const modeNow: Mode = !refundAvailable ? "none" : mode ?? (suggested > 0 ? "refund" : "none");
  const amountNow = amount ?? (suggested > 0 ? suggested.toFixed(2) : "");
  const wantRefund = modeNow === "refund";
  const today = localTodayISO();
  const refundProblem = wantRefund && facts
    ? (refundError({ amount: Number(amountNow), refundDate: today, limit: facts.limit }) as string | null)
    : null;
  const canConfirm = !submitting && !dateError && !refundProblem;

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setSubmitting(true);
    const occupant = labels.occupant.toLowerCase();
    try {
      const refundAmount = Number(amountNow);
      const result = await vacateWithRefund(
        {
          tenantId,
          leftOn,
          refund: wantRefund && facts
            ? {
                propertyId,
                amount: refundAmount,
                refundDate: today,
                method,
                reason: reason || null,
                suggestedAmount: facts.suggested,
                paidUntil: facts.paidUntil,
                unusedDays: facts.unusedDays,
                recordedBy: auth?.user?.id ?? null,
              }
            : null,
        },
        { removeStudent, recordRefund } as unknown as Parameters<typeof vacateWithRefund>[1],
      );
      if (!result.vacated) {
        toast.error(`Could not vacate ${occupant}`, {
          description: result.error ?? "Unknown error from the database.",
        });
        return;
      }
      refreshData();
      refreshCoverage();
      if (wantRefund) refreshMoney();
      if (wantRefund && !result.refundRecorded) {
        toast.warning(`${tenantName} vacated, but the refund was not recorded`, {
          description: `${result.refundError ?? "Unknown error"}. Record it from Finance, under Money in and out, with Record refund.`,
          duration: 12000,
        });
      } else {
        toast.success(`${tenantName} vacated`, {
          description: wantRefund
            ? `Refund of ${moneyExact(refundAmount)} recorded. Payment history kept; bed marked vacant.`
            : `Payment history kept; bed marked vacant.`,
        });
      }
      onOpenChange(false);
      onSuccess?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Could not vacate ${occupant}`, { description: message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!submitting) onOpenChange(o); }}>
      <AlertDialogContent className="max-h-[92vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>Vacate {tenantName}?</AlertDialogTitle>
          <AlertDialogDescription>
            This marks the {labels.occupant.toLowerCase()} as <span className="font-medium text-foreground">VACATED</span>{" "}
            and clears their derived coverage. Payment history is preserved and the bed
            becomes available for a new {labels.occupant.toLowerCase()}.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="vt-left-on">Left on</Label>
            <Input
              id="vt-left-on"
              type="date"
              max={today}
              min={checkIn ?? undefined}
              value={leftOn}
              onChange={(e) => setLeftOn(e.target.value)}
              aria-invalid={!!dateError}
              aria-describedby={dateError ? "vt-left-on-error" : undefined}
              disabled={submitting}
              className="w-44"
            />
            {dateError && (
              <p id="vt-left-on-error" role="alert" className="text-sm text-rose-600 dark:text-rose-400">{dateError}</p>
            )}
          </div>

          {isAdmin && moneyError && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700/60 dark:bg-amber-900/20 dark:text-amber-300">
              Refunds could not be loaded, so a refund cannot be recorded here. You can still vacate, and record the refund later from Finance.
            </p>
          )}

          {isAdmin && !moneyError && facts && !dateError && (
            <>
              <RefundFacts facts={facts} leftOn={leftOn} />

              {refundAvailable && (
                <fieldset className="space-y-3" disabled={submitting}>
                  <legend className="sr-only">Refund</legend>
                  <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="vt-refund-mode"
                        className="size-4 accent-blue-600"
                        checked={modeNow === "none"}
                        onChange={() => setMode("none")}
                      />
                      No refund
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="vt-refund-mode"
                        className="size-4 accent-blue-600"
                        checked={modeNow === "refund"}
                        onChange={() => setMode("refund")}
                      />
                      Record a refund
                    </label>
                  </div>

                  {wantRefund && (
                    <>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label htmlFor="vt-amount">Refund amount ($)</Label>
                          <Input
                            id="vt-amount"
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            placeholder="0.00"
                            value={amountNow}
                            onChange={(e) => setAmount(e.target.value)}
                            aria-invalid={amountNow !== "" && !!refundProblem}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="vt-method">Method</Label>
                          <Select value={method} onValueChange={(v) => setMethod(v as Method)}>
                            <SelectTrigger id="vt-method" className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {METHODS.map((m) => (
                                <SelectItem key={m} value={m}>{m}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      {amountNow !== "" && refundProblem && (
                        <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{refundProblem}</p>
                      )}
                      <div className="space-y-2">
                        <Label htmlFor="vt-reason">Reason <span className="text-muted-foreground">(optional)</span></Label>
                        <Input
                          id="vt-reason"
                          placeholder="e.g. Left early"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        The refund is dated today and counted in Finance, under Money in and out.
                      </p>
                    </>
                  )}
                </fieldset>
              )}
            </>
          )}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => { e.preventDefault(); handleConfirm(); }}
            disabled={!canConfirm}
            className="bg-destructive text-white hover:bg-destructive/90"
          >
            {submitting && <Loader2Icon className="animate-spin" />}
            {wantRefund ? "Vacate and record refund" : "Vacate"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
