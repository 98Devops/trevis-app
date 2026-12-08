import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

type House = { id: string; name: string; color?: string };

/**
 * Floating chips that choose the house in view, each marked with the house's
 * colour. The chosen chip is a solid pane that slides between positions; the
 * rest stay see-through.
 */
export function HouseSwitcher({
  houses, activeId, onSelect,
}: {
  houses: House[];
  activeId: string | null;
  onSelect: (id: string | null, index: number) => void;
}) {
  const reduceMotion = useReducedMotion();
  const colours = houses.map((h) => h.color).filter(Boolean) as string[];
  // "All houses" wears every house's colour at once.
  const every = colours.length > 1 ? `conic-gradient(${[...colours, colours[0]].join(", ")})` : colours[0];
  const items: Array<{ id: string | null; name: string; index: number; swatch?: string }> = [
    { id: null, name: "All houses", index: -1, swatch: every },
    ...houses.map((h, index) => ({ id: h.id, name: h.name, index, swatch: h.color })),
  ];

  return (
    <div className="pointer-events-none sticky bottom-0 z-20 flex justify-center pt-4">
      <div
        role="group"
        aria-label="House in view"
        className="glass-float scroll-glass pointer-events-auto flex max-w-full gap-1 overflow-x-auto rounded-full p-1.5"
      >
        {items.map((item) => {
          const on = item.id === activeId;
          return (
            <button
              key={item.id ?? "all"}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(item.id, item.index)}
              className={cn(
                "group/chip relative shrink-0 rounded-full px-4 py-2 text-sm outline-none transition-colors duration-300",
                "focus-visible:ring-2 focus-visible:ring-ring/60",
                on ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {on ? (
                <motion.span
                  layoutId="house-switcher-pane"
                  aria-hidden
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: "linear-gradient(var(--glow-soft), var(--glow-soft)), var(--chip-active)",
                    boxShadow: "var(--chip-active-shadow), inset 0 0 0 1px color-mix(in srgb, var(--glow-ink) 45%, transparent)",
                  }}
                  transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 34 }}
                />
              ) : (
                <span aria-hidden className="absolute inset-0 rounded-full bg-foreground/0 transition-colors duration-300 group-hover/chip:bg-foreground/6" />
              )}
              <span className="relative flex items-center gap-2 whitespace-nowrap">
                {item.swatch && (
                  <span
                    aria-hidden
                    className={cn(
                      "size-2 rounded-full transition-[transform,box-shadow] duration-300",
                      on ? "scale-125" : "group-hover/chip:scale-125",
                    )}
                    style={{ background: item.swatch, boxShadow: on && item.id ? `0 0 10px 0 ${item.swatch}` : undefined }}
                  />
                )}
                {item.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
