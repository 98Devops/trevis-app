// Screens for refunds and costs, rendered with the real calculation modules
// (refundCalculator, moneyLedger) and only the database calls faked — so these
// check that what the owner SEES is what the calculation says.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  role: "ADMIN",
  moneyError: null as string | null,
  refunds: [] as unknown[],
  costs: [] as unknown[],
  properties: [] as unknown[],
  ledger: [] as unknown[],
  found: null as unknown,
  covRow: null as unknown,
  refreshData: vi.fn(),
  refreshCoverage: vi.fn(),
  refreshMoney: vi.fn(),
  removeStudent: vi.fn(),
  recordRefund: vi.fn(),
  deleteRefund: vi.fn(),
  deleteCost: vi.fn(),
  addCost: vi.fn(),
  updateCost: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/supabase", () => ({ supabase: {}, isConfigured: true }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/parts/p1_imports_context.jsx", () => ({
  useAuth: () => ({ user: { id: "user-1", role: h.role } }),
  useData: () => ({
    refresh: h.refreshData,
    unallocated: [],
    refunds: h.refunds,
    costs: h.costs,
    moneyLoading: false,
    moneyError: h.moneyError,
    refreshMoney: h.refreshMoney,
  }),
}));
vi.mock("./use-portfolio", () => ({
  usePortfolio: () => ({
    properties: h.properties,
    ledger: h.ledger,
    totals: { collected: 0, collectedFormer: 0, expected: 0, collectionRate: 0 },
    findTenant: () => h.found,
  }),
}));
vi.mock("./coverage-context", () => ({
  usePortfolioCoverage: () => ({ refresh: h.refreshCoverage }),
  usePortfolioFinance: () => ({ records: [], loading: false, ready: true }),
  useTenantCoverageRow: () => h.covRow,
}));
vi.mock("./monthly-trend", () => ({ MonthlyTrend: () => null }));
vi.mock("./partial-balances-panel", () => ({ PartialBalancesPanel: () => null }));
vi.mock("@/services/studentService.js", () => ({ removeStudent: h.removeStudent }));
vi.mock("@/services/refundService.js", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  recordRefund: h.recordRefund,
  deleteRefund: h.deleteRefund,
}));
vi.mock("@/services/costService.js", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  addCost: h.addCost,
  updateCost: h.updateCost,
  deleteCost: h.deleteCost,
}));

const { MoneyInOut } = await import("./money-in-out");
const { Finance } = await import("./finance");
const { NavProvider } = await import("@/lib/propnest-nav");
const { VacateTenantDialog } = await import("./modals/vacate-tenant-dialog");
const { RecordRefundSheet } = await import("./modals/record-refund-sheet");
const { CostSheet } = await import("./modals/cost-sheet");

const HOUSES = [
  { id: "h1", name: "Maple Court", formerTenants: [] as unknown[] },
  { id: "h2", name: "Oak House", formerTenants: [] as unknown[] },
];
const FIXED_COST = { id: "c1", kind: "fixed", amount: 2000, category: "Salaries and wages", description: "Caretaker", property_id: null, cost_date: "2026-01-01", ends_on: null };
const VARIABLE_COST = { id: "c2", kind: "variable", amount: 400, category: "Repairs and maintenance", description: "Borehole pump", property_id: "h1", cost_date: "2026-12-05", ends_on: null };
const REFUND = { id: "r1", student_id: "s1", property_id: "h1", amount: 50, refund_date: "2026-12-08", method: "Cash", reason: "Left early", suggested_amount: 50, paid_until: "2026-12-23", unused_days: 15, student_name: "Tariro M." };

function setToday(y: number, m: number, d: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(y, m - 1, d, 10, 0, 0));
}

beforeEach(() => {
  h.role = "ADMIN";
  h.moneyError = null;
  h.refunds = [];
  h.costs = [];
  h.properties = HOUSES;
  h.ledger = [];
  h.found = null;
  h.covRow = null;
  for (const fn of [h.refreshData, h.refreshCoverage, h.refreshMoney, h.removeStudent, h.recordRefund, h.deleteRefund, h.deleteCost, h.addCost, h.updateCost, ...Object.values(h.toast)]) {
    fn.mockReset();
  }
  h.removeStudent.mockResolvedValue({ data: {}, error: null });
  h.recordRefund.mockResolvedValue({ data: {}, error: null });
  h.deleteRefund.mockResolvedValue({ error: null });
  h.deleteCost.mockResolvedValue({ error: null });
  h.addCost.mockResolvedValue({ data: {}, error: null });
  h.updateCost.mockResolvedValue({ data: {}, error: null });
});
afterEach(() => { vi.useRealTimers(); });

/** The value shown on the tile with this label. */
function tile(label: string) {
  const card = screen.getAllByText(label).map((el) => el.closest(".group")).find(Boolean);
  if (!card) throw new Error(`No tile labelled ${label}`);
  return card as HTMLElement;
}
/** The cells of the table row that starts with this text. */
function rowCells(startsWith: string) {
  const row = screen.getAllByRole("row").find((r) => r.textContent?.startsWith(startsWith));
  if (!row) throw new Error(`No row starting ${startsWith}`);
  return within(row).getAllByRole("cell").map((c) => c.textContent);
}
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("Money in and out", () => {
  beforeEach(() => {
    setToday(2026, 12, 8);
    h.ledger = [
      { id: "p1", amount: 6035, date: "2026-12-03", propertyId: "h1" },
      { id: "p2", amount: 18408, date: "2026-11-10", propertyId: "h1" },
    ];
    h.refunds = [REFUND];
    h.costs = [FIXED_COST, VARIABLE_COST];
  });

  it("shows this month's four figures", () => {
    render(<MoneyInOut />);
    expect(tile("Rent received").textContent).toContain("$6,035");
    expect(tile("Rent received").textContent).toContain("December so far");
    expect(tile("Refunds").textContent).toContain("$50");
    expect(tile("Refunds").textContent).toContain("1 refund in December");
    expect(tile("Costs").textContent).toContain("$2,400");
    expect(tile("Costs").textContent).toContain("$2,000 fixed + $400 variable");
    expect(tile("Left after costs").textContent).toContain("$3,585");
  });

  it("lists twelve months, newest first, each row adding up", () => {
    render(<MoneyInOut />);
    expect(rowCells("Dec 2026")).toEqual(["Dec 2026so far", "$6,035", "$50", "$5,985", "$2,000", "$400", "$3,585"]);
    expect(rowCells("Nov 2026")).toEqual(["Nov 2026", "$18,408", "—", "$18,408", "$2,000", "—", "$16,408"]);
    // A month with no rent but a running fixed cost is a loss, shown as one.
    expect(rowCells("Oct 2026")).toEqual(["Oct 2026", "$0", "—", "$0", "$2,000", "—", "-$2,000"]);
    // The fixed cost started in January 2026: it must not count in December 2025.
    expect(rowCells("Jan 2026")).toEqual(["Jan 2026", "$0", "—", "$0", "$2,000", "—", "-$2,000"]);
    expect(screen.queryByText("Dec 2025")).toBeNull();
  });

  it("lists the costs and refunds behind this month", () => {
    render(<MoneyInOut />);
    expect(rowCells("Every month").slice(0, 5)).toEqual(["Every monthfrom Jan 2026", "Salaries and wagesCaretaker", "Whole business", "Fixed", "$2,000"]);
    expect(rowCells("05 Dec 2026").slice(0, 5)).toEqual(["05 Dec 2026", "Repairs and maintenanceBorehole pump", "Maple Court", "Variable", "$400"]);
    expect(rowCells("08 Dec 2026").slice(0, 6)).toEqual(["08 Dec 2026", "Tariro M.", "Maple Court", "Left early", "Cash", "$50"]);
  });

  it("shows cents when a refund has them, and what was suggested when the owner changed it", () => {
    h.refunds = [{ ...REFUND, amount: 13.33, suggested_amount: 20 }];
    render(<MoneyInOut />);
    expect(tile("Refunds").textContent).toContain("$13.33");
    expect(rowCells("Dec 2026")[3]).toBe("$6,021.67");
    expect(rowCells("08 Dec 2026")[5]).toBe("$13.33suggested $20");
  });

  it("deleting a refund asks first, then deletes and reloads", async () => {
    render(<MoneyInOut />);
    fireEvent.click(button("Delete refund of $50 to Tariro M."));
    expect(h.deleteRefund).not.toHaveBeenCalled();
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("$50 to Tariro M., 08 Dec 2026");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete refund" }));
    await waitFor(() => expect(h.deleteRefund).toHaveBeenCalledWith("r1"));
    await waitFor(() => expect(h.refreshMoney).toHaveBeenCalled());
    expect(h.deleteCost).not.toHaveBeenCalled();
  });

  it("when refunds and costs cannot be loaded it says so and shows no figures", () => {
    h.moneyError = "Could not find the table 'public.refunds' in the schema cache";
    render(<MoneyInOut />);
    expect(screen.getByText("Refunds and costs could not be loaded")).not.toBeNull();
    expect(screen.getByText(/Could not find the table/)).not.toBeNull();
    expect(screen.queryByText("Month by month")).toBeNull();
    expect(screen.queryByText("Rent received")).toBeNull();
    fireEvent.click(button("Try again"));
    expect(h.refreshMoney).toHaveBeenCalledTimes(1);
  });
});

describe("Finance tabs", () => {
  beforeEach(() => setToday(2026, 12, 8));

  it("a manager sees the Rent screen with no tabs, exactly as before", () => {
    h.role = "MANAGER";
    render(<NavProvider initial="finance"><Finance /></NavProvider>);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByText("Coverage ledger")).not.toBeNull();
    expect(screen.queryByText("Money in and out")).toBeNull();
  });

  it("an admin starts on Rent and can open Money in and out", () => {
    render(<NavProvider initial="finance"><Finance /></NavProvider>);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Rent", "Money in and out"]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Coverage ledger")).not.toBeNull();
    expect(screen.queryByText("Month by month")).toBeNull();

    fireEvent.click(tabs[1]);
    expect(screen.getAllByRole("tab")[1].getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Month by month")).not.toBeNull();
    expect(screen.queryByText("Coverage ledger")).toBeNull();
  });
});

describe("Vacate dialog", () => {
  const onOpenChange = vi.fn();
  const onSuccess = vi.fn();
  const show = () => render(
    <VacateTenantDialog open onOpenChange={onOpenChange} tenantId="t1" tenantName="Tariro M." onSuccess={onSuccess} />,
  );

  beforeEach(() => {
    setToday(2026, 6, 15);
    onOpenChange.mockReset();
    onSuccess.mockReset();
    // The owner's example: $100 rent, paid $100 on 1 June, leaves 15 June.
    h.found = {
      tenant: { id: "t1", name: "Tariro M.", date: "2026-06-01", payHistory: [{ id: "a", amount: 100, date: "2026-06-01", coverEnd: "2026-06-30" }] },
      room: { id: "room-3", no: "3", rent: 100 },
      property: { id: "h1", name: "Maple Court" },
    };
    h.covRow = { coverageEnd: "2026-06-30" };
  });

  it("suggests $50 for 15 unused days and opens on Record a refund", () => {
    show();
    const dialog = screen.getByRole("alertdialog");
    expect(input("Left on").value).toBe("2026-06-15");
    expect(dialog.textContent).toContain("Paid until30 Jun 2026 (15 unused days)");
    expect(dialog.textContent).toContain("Suggested refund$50");
    expect(dialog.textContent).toContain("Paid in total $100, here 15 days since check-in.");
    expect((screen.getByLabelText("Record a refund") as HTMLInputElement).checked).toBe(true);
    expect(input("Refund amount ($)").value).toBe("50.00");
    expect(button("Vacate and record refund").disabled).toBe(false);
  });

  it("vacates with the leaving date, then records the refund with the figures behind it", async () => {
    show();
    fireEvent.click(button("Vacate and record refund"));
    await waitFor(() => expect(h.recordRefund).toHaveBeenCalled());
    expect(h.removeStudent).toHaveBeenCalledWith("t1", "2026-06-15");
    expect(h.removeStudent.mock.invocationCallOrder[0]).toBeLessThan(h.recordRefund.mock.invocationCallOrder[0]);
    expect(h.recordRefund).toHaveBeenCalledWith({
      studentId: "t1", propertyId: "h1", amount: 50, refundDate: "2026-06-15", method: "Cash", reason: null,
      suggestedAmount: 50, paidUntil: "2026-06-30", unusedDays: 15, recordedBy: "user-1",
    });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(h.toast.success).toHaveBeenCalledWith("Tariro M. vacated", expect.objectContaining({ description: expect.stringContaining("Refund of $50 recorded") }));
    expect(h.refreshData).toHaveBeenCalled();
    expect(h.refreshCoverage).toHaveBeenCalled();
    expect(h.refreshMoney).toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalled();
  });

  it("changing Left on works the suggestion out again", () => {
    show();
    fireEvent.change(input("Left on"), { target: { value: "2026-06-10" } });
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("(20 unused days)");
    expect(dialog.textContent).toContain("Suggested refund$66.67");
    expect(dialog.textContent).toContain("here 10 days since check-in");
    expect(input("Refund amount ($)").value).toBe("66.67");
  });

  it("an amount the owner typed is kept when the date changes", () => {
    show();
    fireEvent.change(input("Refund amount ($)"), { target: { value: "40" } });
    fireEvent.change(input("Left on"), { target: { value: "2026-06-10" } });
    expect(input("Refund amount ($)").value).toBe("40");
  });

  it("refuses a leaving date in the future or before check-in", () => {
    show();
    fireEvent.change(input("Left on"), { target: { value: "2026-06-16" } });
    expect(screen.getByRole("alert").textContent).toBe("The leaving date cannot be in the future.");
    expect(button(/^Vacate/).disabled).toBe(true);
    // No suggestion is shown for a date that cannot be right.
    expect(screen.queryByText("Suggested refund")).toBeNull();
    fireEvent.change(input("Left on"), { target: { value: "2026-05-31" } });
    expect(screen.getByRole("alert").textContent).toBe("The leaving date cannot be before check-in.");
    expect(button(/^Vacate/).disabled).toBe(true);
    fireEvent.click(button(/^Vacate/));
    expect(h.removeStudent).not.toHaveBeenCalled();
  });

  it("refuses a refund above what the tenant has paid", () => {
    show();
    fireEvent.change(input("Refund amount ($)"), { target: { value: "150" } });
    expect(screen.getByRole("alert").textContent).toContain("The most that can be refunded is $100.00.");
    expect(button("Vacate and record refund").disabled).toBe(true);
  });

  it("nothing unused: opens on No refund and vacating records none", async () => {
    h.covRow = { coverageEnd: "2026-06-10" };
    show();
    expect(screen.getByRole("alertdialog").textContent).toContain("Suggested refund$0");
    expect((screen.getByLabelText("No refund") as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText("Refund amount ($)")).toBeNull();
    fireEvent.click(button("Vacate"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(h.removeStudent).toHaveBeenCalledWith("t1", "2026-06-15");
    expect(h.recordRefund).not.toHaveBeenCalled();
    expect(h.toast.success).toHaveBeenCalledWith("Tariro M. vacated", { description: "Payment history kept; bed marked vacant." });
  });

  it("choosing No refund vacates without one even when one was suggested", async () => {
    show();
    fireEvent.click(screen.getByLabelText("No refund"));
    fireEvent.click(button("Vacate"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(h.recordRefund).not.toHaveBeenCalled();
  });

  it("refund fails to save: the tenant is still vacated and the message says where to record it", async () => {
    h.recordRefund.mockResolvedValue({ data: null, error: { message: "permission denied for table refunds" } });
    show();
    fireEvent.click(button("Vacate and record refund"));
    await waitFor(() => expect(h.toast.warning).toHaveBeenCalled());
    expect(h.removeStudent).toHaveBeenCalledTimes(1);
    const [title, options] = h.toast.warning.mock.calls[0] as [string, { description: string }];
    expect(title).toBe("Tariro M. vacated, but the refund was not recorded");
    expect(options.description).toContain("permission denied for table refunds");
    expect(options.description).toContain("Money in and out");
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(h.refreshData).toHaveBeenCalled();
  });

  it("the vacate fails: nothing is refunded and the dialog stays open", async () => {
    h.removeStudent.mockResolvedValue({ data: null, error: { message: "network error" } });
    show();
    fireEvent.click(button("Vacate and record refund"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
    expect(h.recordRefund).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("a manager gets the leaving date but no refund part", async () => {
    h.role = "MANAGER";
    show();
    expect(screen.queryByText("Suggested refund")).toBeNull();
    expect(screen.queryByLabelText("Record a refund")).toBeNull();
    fireEvent.click(button("Vacate"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(h.removeStudent).toHaveBeenCalledWith("t1", "2026-06-15");
    expect(h.recordRefund).not.toHaveBeenCalled();
  });

  it("refunds could not be loaded: vacating still works, without a refund", async () => {
    h.moneyError = "Could not find the table 'public.refunds' in the schema cache";
    show();
    expect(screen.getByText(/Refunds could not be loaded/)).not.toBeNull();
    expect(screen.queryByLabelText("Record a refund")).toBeNull();
    fireEvent.click(button("Vacate"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(h.removeStudent).toHaveBeenCalledWith("t1", "2026-06-15");
    expect(h.recordRefund).not.toHaveBeenCalled();
  });
});

describe("Record refund sheet (tenants who have already left)", () => {
  const onOpenChange = vi.fn();
  beforeEach(() => {
    setToday(2026, 6, 20);
    onOpenChange.mockReset();
    h.properties = [
      {
        ...HOUSES[0],
        formerTenants: [
          { id: "s9", name: "Farai K.", room: "2", roomRent: 100, date: "2026-06-01", checkOut: "2026-06-15", payHistory: [{ id: "a", amount: 100, date: "2026-06-01", coverEnd: "2026-06-30" }] },
          { id: "s8", name: "Rudo N.", room: "5", roomRent: 120, date: "2026-03-01", checkOut: "2026-05-31", payHistory: [] },
        ],
      },
      HOUSES[1],
    ];
  });

  it("lists who has left, most recent first, and filters by search", () => {
    render(<RecordRefundSheet open onOpenChange={onOpenChange} />);
    const names = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(names[0]).toContain("Farai K.");
    expect(names[0]).toContain("Maple Court · 2, left 15 Jun 2026");
    expect(names[1]).toContain("Rudo N.");
    fireEvent.change(input("Who was refunded"), { target: { value: "rudo" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.change(input("Who was refunded"), { target: { value: "zzz" } });
    expect(screen.getByText(/Nobody who has left matches/)).not.toBeNull();
  });

  it("suggests from the paid-until stamp on their last payment and records it", async () => {
    render(<RecordRefundSheet open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText("Farai K."));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Paid until30 Jun 2026 (15 unused days)");
    expect(dialog.textContent).toContain("Suggested refund$50");
    expect(input("Refund amount ($)").value).toBe("50.00");
    expect(input("Date refunded").value).toBe("2026-06-20");
    fireEvent.click(button("Record refund"));
    await waitFor(() => expect(h.recordRefund).toHaveBeenCalledWith({
      studentId: "s9", propertyId: "h1", amount: 50, refundDate: "2026-06-20", method: "Cash", reason: null,
      suggestedAmount: 50, paidUntil: "2026-06-30", unusedDays: 15, recordedBy: "user-1",
    }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(h.refreshMoney).toHaveBeenCalled();
  });

  it("takes an earlier refund off the suggestion", () => {
    h.refunds = [{ ...REFUND, student_id: "s9", amount: 20, refund_date: "2026-06-16" }];
    render(<RecordRefundSheet open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText("Farai K."));
    expect(screen.getByRole("dialog").textContent).toContain("Suggested refund$30");
    expect(screen.getByRole("dialog").textContent).toContain("already refunded $20");
    expect(input("Refund amount ($)").value).toBe("30.00");
  });

  it("a tenant who never paid cannot be refunded", () => {
    render(<RecordRefundSheet open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText("Rudo N."));
    expect(screen.getByRole("alert").textContent).toContain("no payments on record");
    expect(screen.queryByLabelText("Refund amount ($)")).toBeNull();
    expect(button("Record refund").disabled).toBe(true);
  });
});

describe("Cost sheet", () => {
  const onOpenChange = vi.fn();
  beforeEach(() => { setToday(2026, 12, 8); onOpenChange.mockReset(); });

  it("a new cost with nothing filled in is not saved and says what is missing", () => {
    render(<CostSheet open onOpenChange={onOpenChange} />);
    fireEvent.click(button("Add cost"));
    expect(screen.getByRole("alert").textContent).toBe("Enter an amount above zero.");
    fireEvent.change(input("Amount ($)"), { target: { value: "400" } });
    expect(screen.getByRole("alert").textContent).toBe("Choose a category.");
    expect(h.addCost).not.toHaveBeenCalled();
  });

  it("changing a cost saves the new amount against the same cost", async () => {
    render(<CostSheet open onOpenChange={onOpenChange} cost={VARIABLE_COST as never} />);
    expect(input("Amount ($)").value).toBe("400");
    expect(input("Date paid").value).toBe("2026-12-05");
    fireEvent.change(input("Amount ($)"), { target: { value: "450" } });
    fireEvent.click(button("Save cost"));
    await waitFor(() => expect(h.updateCost).toHaveBeenCalledWith("c2", {
      kind: "variable", amount: 450, category: "Repairs and maintenance", description: "Borehole pump",
      propertyId: "h1", costDate: "2026-12-05", endsOn: null, recordedBy: "user-1",
    }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(h.addCost).not.toHaveBeenCalled();
    expect(h.refreshMoney).toHaveBeenCalled();
  });

  it("a fixed cost is per month, has an optional end, and the end is dropped if it becomes variable", async () => {
    render(<CostSheet open onOpenChange={onOpenChange} cost={{ ...FIXED_COST, ends_on: "2027-03-31" } as never} />);
    expect(input("Amount per month ($)").value).toBe("2000");
    expect(input("Starts").value).toBe("2026-01-01");
    expect(screen.getByText(/from January 2026 to March 2027/)).not.toBeNull();
    fireEvent.click(button(/Variable/));
    expect(screen.queryByLabelText(/Ends/)).toBeNull();
    fireEvent.click(button("Save cost"));
    await waitFor(() => expect(h.updateCost).toHaveBeenCalledWith("c1", expect.objectContaining({ kind: "variable", endsOn: null, propertyId: null })));
  });
});
