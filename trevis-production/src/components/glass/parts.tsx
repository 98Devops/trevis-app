import { useEffect, type ComponentProps, type ReactNode } from "react";
import { motion, useReducedMotion, useSpring, useTransform } from "framer-motion";
import { cn } from "@/lib/utils";

/** A pane of glass resting on a sheet. `lift` makes it tip toward the pointer. */
export function GlassCard({ className, lift, ...props }: ComponentProps<"div"> & { lift?: boolean }) {
  return <div className={cn("glass-card", lift && "glass-tilt", className)} {...props} />;
}

/** Hairline meter — a 1px track with a 2px fill. `ink` is any CSS colour. */
export function Meter({ value, ink, className, label }: { value: number; ink?: string; className?: string; label?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      className={cn("hairline-track", className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
    >
      <div
        className="hairline-fill"
        style={{
          width: `${pct}%`,
          ...(ink ? { background: ink, boxShadow: `0 0 10px 0 color-mix(in srgb, ${ink} 35%, transparent)` } : null),
        }}
      />
    </div>
  );
}

/** "Room 5" whether the stored label is "5" or already "Room 5". */
// eslint-disable-next-line react-refresh/only-export-components
export function roomLabel(room: string): string {
  const r = (room ?? "").trim();
  if (!r || r === "—") return "no room";
  return /^room\s/i.test(r) ? r : `Room ${r}`;
}

/** Title row of a pane: a medium-weight title, a light line of context, an optional control. */
export function PaneHeader({ title, note, action }: { title: ReactNode; note?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-4 px-6 pt-5">
      <div className="min-w-0">
        <h2 className="text-[15px] font-medium text-foreground">{title}</h2>
        {note && <p className="mt-0.5 text-xs font-light text-muted-foreground">{note}</p>}
      </div>
      {action}
    </header>
  );
}

/**
 * A figure that rolls to its new value instead of snapping, so a change of
 * house reads as the same dashboard re-counting. `format` turns the number
 * into text (money, a percentage); the default is the whole number.
 */
export function CountUp({ value, format }: { value: number; format?: (n: number) => string }) {
  const reduceMotion = useReducedMotion();
  const spring = useSpring(value, { stiffness: 170, damping: 27 });
  useEffect(() => {
    if (reduceMotion) spring.jump(value);
    else spring.set(value);
  }, [spring, value, reduceMotion]);
  const text = useTransform(spring, (v) => (format ? format(Math.round(v)) : String(Math.round(v))));
  return <motion.span>{text}</motion.span>;
}

/**
 * An on/off switch with its meaning written beside it. Off is a hairline
 * outline; on fills with the accent, so "this is on" reads from across the
 * room. `caption` is the visible word; `label` is the full sentence for
 * screen readers.
 */
export function HairlineSwitch({
  checked, onCheckedChange, label, caption, className,
}: { checked: boolean; onCheckedChange: (next: boolean) => void; label: string; caption?: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); onCheckedChange(!checked); }}
      className={cn(
        "group/switch flex shrink-0 items-center gap-2 rounded-full text-[11px] outline-none transition-colors duration-300",
        "focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent",
        checked ? "text-glow-ink" : "text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "relative h-5 w-9 shrink-0 rounded-full transition-[background-color,box-shadow] duration-300",
          checked
            ? "bg-glow-ink shadow-[0_0_14px_-2px_var(--glow)]"
            : "bg-foreground/6 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_30%,transparent)] group-hover/switch:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_55%,transparent)]",
        )}
      >
        <span
          className={cn(
            "absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full transition-[left,background-color] duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)]",
            checked ? "left-[19px] bg-white shadow-[0_1px_3px_rgb(0_0_0/0.3)]" : "left-[3px] bg-foreground/50",
          )}
        />
      </span>
      {caption && <span aria-hidden className={checked ? "font-medium" : undefined}>{caption}</span>}
    </button>
  );
}
