// Refunds and costs, as loaded by the DataProvider (admins only).
import { useData } from "@/parts/p1_imports_context.jsx";

/** One row of the `refunds` table, plus the tenant's name. */
export type RefundRow = {
  id: string;
  student_id: string;
  property_id: string | null;
  amount: number;
  refund_date: string;
  method: string;
  reason: string | null;
  suggested_amount: number | null;
  paid_until: string | null;
  unused_days: number | null;
  student_name: string;
};

/** One row of the `costs` table. For a fixed cost, `amount` is per month. */
export type CostRow = {
  id: string;
  kind: "fixed" | "variable";
  amount: number;
  category: string;
  description: string | null;
  property_id: string | null;
  cost_date: string;
  ends_on: string | null;
};

type MoneyData = {
  refunds?: RefundRow[];
  costs?: CostRow[];
  moneyLoading?: boolean;
  moneyError?: string | null;
  refreshMoney?: () => void;
};

const NO_REFUNDS: RefundRow[] = [];
const NO_COSTS: CostRow[] = [];
const noop = () => {};

/**
 * Refunds and costs for the screens. Kept apart from the portfolio: when these
 * fail to load, `error` is set and every other screen carries on unchanged.
 */
export function useMoney() {
  const d = useData() as unknown as MoneyData;
  return {
    refunds: d.refunds ?? NO_REFUNDS,
    costs: d.costs ?? NO_COSTS,
    loading: !!d.moneyLoading,
    error: d.moneyError ?? null,
    refreshMoney: d.refreshMoney ?? noop,
  };
}
