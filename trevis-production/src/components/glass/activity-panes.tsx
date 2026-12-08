import { DisplayStatusBadge, displaySubLabel, balanceNote } from "@/components/propnest/coverage";
import type { AttentionRow } from "@/components/propnest/coverage-context";
import type { LedgerEntry } from "@/components/propnest/use-portfolio";
import { money, formatDate } from "@/components/propnest/fmt";
import { GlassCard, PaneHeader, roomLabel } from "./parts";

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

/** A house's colour, by house name. */
type ToneOf = (house: string) => string | undefined;

/**
 * The latest money in, newest first. A row opens the tenant who paid it; the
 * ring round the initials is the colour of the house they live in.
 */
export function RecentPayments({
  payments, onOpenTenant, toneOf,
}: {
  payments: LedgerEntry[];
  onOpenTenant: (id: string) => void;
  toneOf?: ToneOf;
}) {
  return (
    <GlassCard className="flex flex-col">
      <PaneHeader title="Latest payments" note="Newest first" />
      {payments.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm font-light text-muted-foreground">
          No payments yet. Record one from a tenant's profile.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col px-3 pb-3">
          {payments.map((p) => {
            const tone = toneOf?.(p.property);
            const row = (
              <>
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-[11px] text-foreground shadow-[inset_0_0_0_1px_var(--hairline)]"
                  style={tone ? {
                    background: `color-mix(in srgb, ${tone} 14%, transparent)`,
                    boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${tone} 55%, transparent)`,
                  } : undefined}
                >
                  {initials(p.studentName)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-foreground">{p.studentName}</span>
                  <span className="block truncate text-xs font-light text-muted-foreground">
                    {p.property}, {roomLabel(p.room)}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-sm text-foreground">{money(p.amount)}</span>
                  <span className="block text-xs font-light text-muted-foreground">{formatDate(p.date)}</span>
                </span>
              </>
            );
            return (
              <li key={p.id}>
                {p.former ? (
                  <div className="flex items-center gap-3 rounded-2xl px-3 py-2.5">{row}</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenTenant(p.studentId)}
                    className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left outline-none transition-colors hover:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring/60"
                  >
                    {row}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </GlassCard>
  );
}

/**
 * Tenants to follow up, biggest balance first — the same engine list the
 * Finance and Tenants screens read, so the three can never disagree.
 */
export function FollowUpList({
  rows, loading, onOpenTenant, onSeeAll, toneOf,
}: {
  rows: AttentionRow[];
  loading?: boolean;
  onOpenTenant: (id: string) => void;
  onSeeAll: () => void;
  toneOf?: ToneOf;
}) {
  const top = rows.slice(0, 8);
  return (
    <GlassCard className="flex flex-col">
      <PaneHeader
        title="To follow up"
        note={
          loading ? "Checking coverage…" :
          rows.length === 0 ? "No one is overdue, due today or about to run out" :
          `${rows.length} tenant${rows.length === 1 ? "" : "s"} overdue, due today or about to run out`
        }
        action={
          rows.length > 0 ? (
            <button
              type="button"
              onClick={onSeeAll}
              className="shrink-0 rounded-full px-3 py-1.5 text-xs text-foreground shadow-[inset_0_0_0_1px_var(--hairline)] outline-none transition-colors hover:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              Open Finance
            </button>
          ) : null
        }
      />
      {rows.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm font-light text-muted-foreground">
          {loading ? "" : "Everyone's rent is covered for more than a week."}
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto px-3 pb-3">
          <table className="w-full min-w-[34rem] text-sm">
            <caption className="sr-only">Tenants to follow up, biggest balance first</caption>
            <thead>
              <tr className="text-left text-xs font-light text-muted-foreground">
                <th scope="col" className="px-3 py-2 font-light">Tenant</th>
                <th scope="col" className="px-3 py-2 font-light">House and room</th>
                <th scope="col" className="px-3 py-2 font-light">Status</th>
                <th scope="col" className="px-3 py-2 text-right font-light">Balance</th>
              </tr>
            </thead>
            <tbody>
              {top.map((row) => (
                <tr key={row.id} className="border-t border-hairline/60 transition-colors hover:bg-foreground/4">
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => onOpenTenant(row.id)}
                      className="rounded text-left text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/60"
                    >
                      {row.name}
                    </button>
                    <div className="text-xs font-light text-muted-foreground">{displaySubLabel(row)}</div>
                  </td>
                  <td className="px-3 py-3 font-light text-muted-foreground">
                    {toneOf?.(row.property) && (
                      <span aria-hidden className="mr-2 inline-block size-2 rounded-[3px] align-baseline" style={{ background: toneOf(row.property) }} />
                    )}
                    <span className="text-foreground">{row.property}</span>, {roomLabel(row.room)}
                  </td>
                  <td className="px-3 py-3"><DisplayStatusBadge row={row} /></td>
                  <td className="px-3 py-3 text-right">
                    <div className="text-foreground">{row.balanceDue > 0 ? money(row.balanceDue) : "—"}</div>
                    {balanceNote(row) && (
                      <div className="text-[11px] font-light text-muted-foreground">{balanceNote(row)}</div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > top.length && (
            <p className="px-3 pt-3 text-xs font-light text-muted-foreground">
              And {rows.length - top.length} more in Finance.
            </p>
          )}
        </div>
      )}
    </GlassCard>
  );
}
