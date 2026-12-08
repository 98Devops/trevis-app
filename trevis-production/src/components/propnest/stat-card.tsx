import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  label: ReactNode;
  value: ReactNode;
  /** Right-aligned chip next to the label (e.g. <DeltaPill />). */
  delta?: ReactNode;
  /** Small text under the value — context, not a metric. */
  caption?: ReactNode;
  /** Optional hairline meter under the value (0..100). */
  progress?: number;
  className?: string;
  /** The lead figure of a screen: its glass carries a wash of the accent. */
  featured?: boolean;
};

/**
 * One figure on a pane of glass: a quiet label, a light numeral, and an
 * optional hairline meter. Tips toward the pointer on hover.
 */
export function StatCard({ label, value, delta, caption, progress, className, featured }: Props) {
  return (
    <div
      className={cn("glass-card glass-tilt group p-5", className)}
      style={featured ? ({ "--wash": "9%" } as CSSProperties) : undefined}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="text-[13px] font-light text-muted-foreground">{label}</div>
        {delta}
      </div>
      <div className="mt-3 text-[2rem] font-light leading-none tracking-[-0.03em] text-foreground">
        {value}
      </div>
      {progress !== undefined && (
        <div className="hairline-track mt-4">
          <div className="hairline-fill" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
        </div>
      )}
      {caption && <div className="mt-2.5 text-xs font-light text-muted-foreground">{caption}</div>}
    </div>
  );
}
