import { useEffect, useState } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/parts/p1_imports_context.jsx";
import { localTodayISO } from "@/lib/dateGuards";
import { usePortfolio } from "../use-portfolio";
import { useMoney, type CostRow } from "../use-money";
import { COST_CATEGORIES } from "@/services/moneyLedger.js";
import { addCost, updateCost, costError } from "@/services/costService.js";

/** Stands for "no house": the cost belongs to the whole business. */
const WHOLE = "__whole__";

export type CostSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The cost being changed. Absent → a new cost. */
  cost?: CostRow | null;
  /** House to start on for a new cost (the one chosen on the tab, if any). */
  defaultPropertyId?: string | null;
};

const monthOf = (isoDay: string) => {
  const m = /^(\d{4})-(\d{2})/.exec(isoDay);
  if (!m) return "";
  return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
};

/**
 * Add or change one cost. A variable cost counts once, in the month it was
 * paid. A fixed cost counts every month from its start until it is ended — the
 * counting itself lives in services/moneyLedger.js, not here.
 */
export function CostSheet({ open, onOpenChange, cost = null, defaultPropertyId = null }: CostSheetProps) {
  const { properties } = usePortfolio();
  const { refreshMoney } = useMoney();
  const { user } = useAuth() as unknown as { user?: { id?: string } | null };

  const [kind, setKind] = useState<"fixed" | "variable">("variable");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [house, setHouse] = useState<string>(WHOLE);
  const [costDate, setCostDate] = useState(localTodayISO());
  const [endsOn, setEndsOn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [tried, setTried] = useState(false);

  // Start from the cost being changed, or from a clean form, every time it opens.
  useEffect(() => {
    if (!open) return;
    setKind(cost?.kind ?? "variable");
    setAmount(cost ? String(cost.amount) : "");
    setCategory(cost?.category ?? "");
    setDescription(cost?.description ?? "");
    setHouse(cost ? cost.property_id ?? WHOLE : defaultPropertyId ?? WHOLE);
    setCostDate(cost?.cost_date ?? localTodayISO());
    setEndsOn(cost?.ends_on ?? "");
    setSubmitting(false);
    setTried(false);
  }, [open, cost, defaultPropertyId]);

  const fixed = kind === "fixed";
  const problem = costError({ kind, amount, category, costDate, endsOn: fixed ? endsOn || null : null });

  const handleSave = async () => {
    setTried(true);
    if (problem || submitting) return;
    setSubmitting(true);
    try {
      const values = {
        kind,
        amount: Number(amount),
        category,
        description: description || null,
        propertyId: house === WHOLE ? null : house,
        costDate,
        endsOn: fixed ? endsOn || null : null,
        recordedBy: user?.id ?? null,
      };
      const { error } = (cost ? await updateCost(cost.id, values) : await addCost(values)) as {
        error: { message?: string } | null;
      };
      if (error) {
        toast.error(cost ? "Could not save the cost" : "Could not add the cost", {
          description: error.message ?? "Unknown error from the database.",
        });
        return;
      }
      refreshMoney();
      toast.success(cost ? "Cost saved" : "Cost added", {
        description: fixed ? `${category}, every month from ${monthOf(costDate)}` : `${category}, ${monthOf(costDate)}`,
      });
      onOpenChange(false);
    } catch (err) {
      toast.error(cost ? "Could not save the cost" : "Could not add the cost", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md flex flex-col gap-0 p-0">
        <SheetHeader className="border-b">
          <SheetTitle>
            <span className="text-brand-gradient">{cost ? "Change cost" : "Add cost"}</span>
          </SheetTitle>
          <SheetDescription>
            Counted in Money in and out. It does not change any tenant's rent or balance.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="space-y-2">
            <Label id="cs-kind-label">How often</Label>
            <div role="group" aria-labelledby="cs-kind-label" className="grid grid-cols-2 gap-2">
              {([
                { key: "variable", title: "Variable", hint: "Paid once" },
                { key: "fixed", title: "Fixed", hint: "Same amount every month" },
              ] as const).map((k) => (
                <button
                  key={k.key}
                  type="button"
                  aria-pressed={kind === k.key}
                  onClick={() => setKind(k.key)}
                  className={cn(
                    "rounded-md border px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    kind === k.key ? "border-brand-blue bg-brand-blue/10" : "hover:bg-muted",
                  )}
                >
                  <span className="block font-medium text-foreground">{k.title}</span>
                  <span className="block text-xs text-muted-foreground">{k.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="cs-amount">{fixed ? "Amount per month ($)" : "Amount ($)"}</Label>
              <Input
                id="cs-amount"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cs-date">{fixed ? "Starts" : "Date paid"}</Label>
              <Input
                id="cs-date"
                type="date"
                value={costDate}
                onChange={(e) => setCostDate(e.target.value)}
              />
            </div>
          </div>

          {fixed && (
            <div className="space-y-2">
              <Label htmlFor="cs-ends">Ends <span className="text-muted-foreground">(optional)</span></Label>
              <Input
                id="cs-ends"
                type="date"
                min={costDate || undefined}
                value={endsOn}
                onChange={(e) => setEndsOn(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {costDate && monthOf(costDate)
                  ? endsOn && monthOf(endsOn)
                    ? `Counted once in every month from ${monthOf(costDate)} to ${monthOf(endsOn)}.`
                    : `Counted once in every month from ${monthOf(costDate)}, until you set an end date.`
                  : "Counted once in every month from the month it starts."}
                {" "}If the amount changes, end this cost and add a new one, so past months keep the old amount.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="cs-category">Category</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="cs-category" className="w-full">
                <SelectValue placeholder="Choose a category…" />
              </SelectTrigger>
              <SelectContent>
                {COST_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="cs-house">House</Label>
            <Select value={house} onValueChange={setHouse}>
              <SelectTrigger id="cs-house" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={WHOLE}>Whole business</SelectItem>
                {properties.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              A whole-business cost is not split between houses. It is counted only when All houses is chosen.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="cs-description">Description <span className="text-muted-foreground">(optional)</span></Label>
            <Input
              id="cs-description"
              placeholder="e.g. Borehole pump repair"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {tried && problem && (
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{problem}</p>
          )}
        </div>

        <SheetFooter className="flex-row gap-2 border-t bg-card p-4 sm:justify-end">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="gradient" onClick={handleSave} disabled={submitting}>
            {submitting && <Loader2Icon className="animate-spin" />}
            {cost ? "Save cost" : "Add cost"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
