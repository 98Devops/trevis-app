import { usePortfolio } from "./use-portfolio";
import { usePortfolioAttention } from "./coverage-context";
import { money } from "./fmt";
import { StatCard } from "./stat-card";
import { DeltaPill } from "./delta-pill";

export function PropNestStats() {
  const { totals } = usePortfolio();
  // Coverage-derived attention + balances (matches Finance/Tenants and Trevis's
  // arrears), not the month-based expected−collected figure. totalBalanceDue =
  // partial-payment balances + stacked overdue months (balanceOwed, engine-derived).
  const { totalBalanceDue, owingCount } = usePortfolioAttention();

  return (
    <>
      <StatCard
        featured
        label="Collected this month"
        value={money(totals.collected)}
        delta={
          <DeltaPill tone={totals.collectionRate >= 90 ? "positive" : totals.collectionRate >= 70 ? "neutral" : "negative"}>
            {totals.collectionRate}%
          </DeltaPill>
        }
        caption={
          totals.collectedFormer > 0
            ? `of ${money(totals.expected)} expected · incl. ${money(totals.collectedFormer)} from former tenants`
            : `${money(totals.collected)} of ${money(totals.expected)} expected`
        }
        progress={totals.collectionRate}
      />
      <StatCard
        label="Expected"
        value={money(totals.expected)}
        caption={`${totals.activeStudents} active tenant${totals.activeStudents === 1 ? "" : "s"}`}
      />
      <StatCard
        label="Outstanding"
        value={money(totalBalanceDue)}
        delta={owingCount > 0 ? (
          <DeltaPill tone="negative">{owingCount}</DeltaPill>
        ) : (
          <DeltaPill tone="positive">0</DeltaPill>
        )}
        caption={owingCount === 0
          ? "Everyone paid up"
          : `${owingCount} tenant${owingCount === 1 ? "" : "s"} owing`}
      />
      <StatCard
        label="Occupancy"
        value={`${totals.occupancyRate}%`}
        caption={
          totals.overCapacity > 0
            ? `${totals.occupiedBeds} of ${totals.totalBeds} beds · ${totals.overCapacity} over capacity`
            : `${totals.occupiedBeds} of ${totals.totalBeds} beds`
        }
        progress={totals.occupancyRate}
      />
    </>
  );
}
