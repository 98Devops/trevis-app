import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { RentThisMonth } from "./rent-this-month";
import type { MonthTotal } from "./house-view";

const november: MonthTotal = { key: "2026-11", label: "Nov", title: "November 2026", collected: 2100, payments: 16, former: 120 };
const december: MonthTotal = { key: "2026-12", label: "Dec", title: "December 2026", collected: 1000, payments: 5, former: 40 };
const houses = [
  { id: "a", name: "Maple Court", color: "#2F7DE9", collected: 600 },
  { id: "b", name: "Birchgate", color: "#BF3FD0", collected: 300 },
];
const today = new Date(2026, 11, 8);

function setup(activeId: string | null = null, month = december) {
  render(
    <RentThisMonth month={month} previous={november} expected={4000} rate={24} houses={houses} activeId={activeId} today={today} />,
  );
}

describe("RentThisMonth", () => {
  it("shows the current month's rent against what is expected", () => {
    setup();
    expect(screen.getByText("December 2026, so far")).toBeInTheDocument();
    expect(screen.getByText("$1,000")).toBeInTheDocument();
    expect(screen.getByText("$4,000")).toBeInTheDocument();
    expect(screen.getByText("24%")).toBeInTheDocument();
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "24");
  });

  it("says how far through the month today is", () => {
    setup();
    expect(screen.getByText("The mark is today, day 8 of 31.")).toBeInTheDocument();
  });

  it("splits the month by house, with rent tied to no house on its own line", () => {
    setup();
    expect(screen.getByText("Where it came from")).toBeInTheDocument();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText("Maple Court")).toBeInTheDocument();
    expect(within(rows[0]).getByText("$600")).toBeInTheDocument();
    expect(within(rows[2]).getByText("No room on record")).toBeInTheDocument();
    expect(within(rows[2]).getByText("$100")).toBeInTheDocument();
  });

  it("sets the house in view against the others", () => {
    setup("b", { ...december, collected: 300 });
    expect(screen.getByText("Birchgate brought in 33% of all rent this month")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("gives last month's total and the rest of the month's figures", () => {
    setup();
    expect(screen.getByText("All of Nov")).toBeInTheDocument();
    expect(screen.getByText("$2,100")).toBeInTheDocument();
    expect(screen.getByText("$40")).toBeInTheDocument();
  });

  it("keeps the bar within its track when more than expected has come in", () => {
    render(<RentThisMonth month={december} expected={500} rate={180} houses={houses} activeId={null} today={today} />);
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByText("180%")).toBeInTheDocument();
  });

  it("says so when nothing has come in yet", () => {
    render(
      <RentThisMonth
        month={{ ...december, collected: 0, payments: 0, former: 0 }}
        expected={4000}
        rate={0}
        houses={houses.map((h) => ({ ...h, collected: 0 }))}
        activeId={null}
        today={today}
      />,
    );
    expect(screen.getByText("Nothing received yet this month")).toBeInTheDocument();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });
});
