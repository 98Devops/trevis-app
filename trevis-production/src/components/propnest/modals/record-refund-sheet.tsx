import { useEffect, useMemo, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2Icon, SearchIcon } from "lucide-react";
import { useLabels } from "@/lib/vertical-labels";
import { useData, useAuth } from "@/parts/p1_imports_context.jsx";
import { localTodayISO } from "@/lib/dateGuards";
import { PAYMENT_METHODS as METHODS, type PaymentMethod as Method } from "@/lib/payment-methods";
import { usePortfolio } from "../use-portfolio";
import { useMoney } from "../use-money";
import { moneyExact, formatDate } from "../fmt";
import { RefundFacts, type RefundFactsValue } from "./refund-facts";
import { toPayHistory, REMOVED_ROOM_LABEL } from "@/services/incomeLedger.js";
import { refundFacts } from "@/services/refundCalculator.js";
import { refundedTo } from "@/services/moneyLedger.js";
import { recordRefund, refundError } from "@/services/refundService.js";

type PayLine = { id: string; amount: number; date: string; coverEnd?: string | null };

/** A tenant who has left, with what the refund suggestion needs. */
type Former = {
  id: string;
  name: string;
  house: string;
  propertyId: string | null;
  room: string;
  /** Monthly rent of the room they stayed in; 0 when that room was removed. */
  rent: number;
  checkIn: string | null;
  checkOut: string | null;
  payHistory: PayLine[];
};

type RawStudent = {
  id: string;
  full_name?: string | null;
  status?: string | null;
  check_in_date?: string | null;
  check_out_date?: string | null;
  payments?: unknown[];
};

export type RecordRefundSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Record a refund for a tenant who has ALREADY left — one agreed or paid after
 * they were vacated. (A refund at the moment of leaving is recorded in the
 * Vacate dialog.) The amount is suggested from the records and can be changed;
 * a tenant can never be refunded more than they have paid.
 */
export function RecordRefundSheet({ open, onOpenChange }: RecordRefundSheetProps) {
  const labels = useLabels();
  const { properties } = usePortfolio();
  const { unallocated } = useData() as unknown as { unallocated?: RawStudent[] };
  const { refunds, refreshMoney } = useMoney();
  const { user } = useAuth() as unknown as { user?: { id?: string } | null };

  // Everyone who has left: vacated tenants still attached to a room, plus
  // tenants whose room was since removed. Most recently left first.
  const former = useMemo<Former[]>(() => {
    const out: Former[] = [];
    for (const p of properties) {
      for (const t of p.formerTenants ?? []) {
        out.push({
          id: t.id, name: t.name, house: p.name, propertyId: p.id, room: t.room,
          rent: Number(t.roomRent) || 0,
          checkIn: t.date && t.date !== "—" ? t.date : null,
          checkOut: t.checkOut ?? null,
          payHistory: t.payHistory,
        });
      }
    }
    for (const s of unallocated ?? []) {
      if (String(s.status ?? "").toUpperCase() === "ACTIVE") continue;
      out.push({
        id: s.id, name: s.full_name ?? "Unnamed", house: REMOVED_ROOM_LABEL, propertyId: null, room: "—",
        rent: 0,
        checkIn: s.check_in_date ?? null,
        checkOut: s.check_out_date ?? null,
        payHistory: toPayHistory(s.payments) as PayLine[],
      });
    }
    out.sort((a, b) => String(b.checkOut ?? "").localeCompare(String(a.checkOut ?? "")) || a.name.localeCompare(b.name));
    return out;
  }, [properties, unallocated]);

  const [studentId, setStudentId] = useState("");
  const [search, setSearch] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(localTodayISO());
  const [method, setMethod] = useState<Method>("Cash");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStudentId("");
    setSearch("");
    setAmount("");
    setDate(localTodayISO());
    setMethod("Cash");
    setReason("");
    setSubmitting(false);
  }, [open]);

  const tenant = former.find((t) => t.id === studentId) ?? null;

  const facts = useMemo<RefundFactsValue | null>(() => {
    if (!tenant) return null;
    return refundFacts({
      payHistory: tenant.payHistory,
      monthlyRent: tenant.rent,
      leftOn: tenant.checkOut,
      checkIn: tenant.checkIn,
      refunded: refundedTo(refunds, tenant.id),
    }) as RefundFactsValue;
  }, [tenant, refunds]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return former;
    return former.filter(
      (t) => t.name.toLowerCase().includes(q) || t.house.toLowerCase().includes(q) || String(t.room).toLowerCase().includes(q),
    );
  }, [former, search]);

  const choose = (t: Former) => {
    setStudentId(t.id);
    const f = refundFacts({
      payHistory: t.payHistory, monthlyRent: t.rent, leftOn: t.checkOut, checkIn: t.checkIn,
      refunded: refundedTo(refunds, t.id),
    }) as RefundFactsValue;
    setAmount(f.suggested > 0 ? f.suggested.toFixed(2) : "");
  };

  const amountNum = Number(amount);
  const problem = facts ? refundError({ amount: amountNum, refundDate: date, limit: facts.limit }) : null;
  const nothingPaid = !!facts && facts.limit <= 0;
  const canSubmit = !!tenant && !!facts && !nothingPaid && !problem && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit || !tenant || !facts) return;
    setSubmitting(true);
    try {
      const { error } = (await recordRefund({
        studentId: tenant.id,
        propertyId: tenant.propertyId,
        amount: amountNum,
        refundDate: date,
        method,
        reason: reason || null,
        suggestedAmount: facts.suggested,
        paidUntil: facts.paidUntil,
        unusedDays: facts.unusedDays,
        recordedBy: user?.id ?? null,
      })) as { error: { message?: string } | null };
      if (error) {
        toast.error("Could not record the refund", { description: error.message ?? "Unknown error from the database." });
        return;
      }
      refreshMoney();
      toast.success("Refund recorded", { description: `${moneyExact(amountNum)} to ${tenant.name}` });
      onOpenChange(false);
    } catch (err) {
      toast.error("Could not record the refund", { description: err instanceof Error ? err.message : "Unknown error" });
    } finally {
      setSubmitting(false);
    }
  };

  const occupant = labels.occupant.toLowerCase();
  const occupants = labels.occupantPlural.toLowerCase();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md flex flex-col gap-0 p-0">
        <SheetHeader className="border-b">
          <SheetTitle>
            <span className="text-brand-gradient">Record refund</span>
          </SheetTitle>
          <SheetDescription>
            For a {occupant} who has already left. It is counted in Money in and out and changes nothing else.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!tenant ? (
            <div className="space-y-2">
              <Label htmlFor="rr-search">Who was refunded</Label>
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="rr-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name, house or room…"
                  className="pl-9"
                />
              </div>
              {former.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                  No {occupants} have left yet. To refund someone who is leaving now, use Vacate on their profile.
                </p>
              ) : matches.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                  Nobody who has left matches “{search.trim()}”.
                </p>
              ) : (
                <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
                  {matches.map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => choose(t)}
                        className="block w-full px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted"
                      >
                        <span className="block font-medium text-foreground">{t.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {t.house} · {t.room}
                          {t.checkOut ? `, left ${formatDate(t.checkOut)}` : ", leaving date not recorded"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                Only {occupants} who have left are listed. Someone still staying must be vacated first.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium text-foreground">{tenant.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {tenant.house} · {tenant.room}
                    {tenant.checkOut ? `, left ${formatDate(tenant.checkOut)}` : ", leaving date not recorded"}
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setStudentId("")} disabled={submitting}>
                  Change
                </Button>
              </div>

              {facts && <RefundFacts facts={facts} leftOn={tenant.checkOut} rentKnown={tenant.rent > 0} />}

              {nothingPaid ? (
                <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
                  {facts && facts.refunded > 0
                    ? "Everything this tenant paid has already been refunded."
                    : "This tenant has no payments on record, so there is nothing to refund."}
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="rr-amount">Refund amount ($)</Label>
                      <Input
                        id="rr-amount"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        aria-invalid={amount !== "" && !!problem}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="rr-date">Date refunded</Label>
                      <Input
                        id="rr-date"
                        type="date"
                        max={localTodayISO()}
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                      />
                    </div>
                  </div>
                  {amount !== "" && problem && (
                    <p role="alert" className="-mt-2 text-sm text-rose-600 dark:text-rose-400">{problem}</p>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="rr-method">Method</Label>
                    <Select value={method} onValueChange={(v) => setMethod(v as Method)}>
                      <SelectTrigger id="rr-method" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {METHODS.map((m) => (
                          <SelectItem key={m} value={m}>{m}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="rr-reason">Reason <span className="text-muted-foreground">(optional)</span></Label>
                    <Textarea
                      id="rr-reason"
                      placeholder="e.g. Left early, 15 days unused"
                      rows={3}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <SheetFooter className="flex-row gap-2 border-t bg-card p-4 sm:justify-end">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="gradient" onClick={handleSubmit} disabled={!canSubmit}>
            {submitting && <Loader2Icon className="animate-spin" />}
            Record refund
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
