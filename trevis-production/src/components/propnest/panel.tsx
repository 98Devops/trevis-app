import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  children: ReactNode;
  className?: string;
  /** Kept for callers that still pass it; the glass edge replaces the stripe. */
  stripe?: boolean;
};

/**
 * The large pane used by every screen for tables and lists: glass resting on
 * the main sheet, with the same refracting edge as the stat cards.
 */
export function Panel({ children, className }: Props) {
  return <div className={cn("glass-card overflow-hidden", className)}>{children}</div>;
}
