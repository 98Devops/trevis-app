import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { SearchIcon } from "lucide-react";
import { usePortfolio } from "@/components/propnest/use-portfolio";
import { useNav } from "@/lib/propnest-nav";
import { ACTIVE_LABELS } from "@/lib/vertical-labels";
import { cn } from "@/lib/utils";
import { roomLabel } from "./parts";

/**
 * Find a tenant from any screen: type a name, a house or a room number and
 * open their profile. A plain combobox — arrow keys, Enter, Escape.
 */
export function TenantSearch({ className }: { className?: string }) {
  const { allTenants } = usePortfolio();
  const { openTenant } = useNav();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return allTenants
      .filter((t) => `${t.name} ${t.property} room ${t.room}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [query, allTenants]);

  const showList = open && query.trim().length > 0;
  const many = ACTIVE_LABELS.occupantPlural.toLowerCase();

  const choose = (id: string) => {
    openTenant(id);
    setQuery("");
    setOpen(false);
    input.current?.blur();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") { setOpen(false); return; }
    if (!showList || matches.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => (i + 1) % matches.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (i - 1 + matches.length) % matches.length); }
    else if (e.key === "Enter") { e.preventDefault(); choose(matches[Math.min(active, matches.length - 1)].id); }
  };

  return (
    <div className={cn("relative w-full max-w-md", className)}>
      <SearchIcon aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && matches[active] ? `${listId}-${matches[active].id}` : undefined}
        aria-label={`Search ${many}`}
        placeholder={`Search ${many}`}
        autoComplete="off"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className={cn(
          "h-10 w-full rounded-full bg-foreground/5 pl-11 pr-4 text-sm font-light text-foreground outline-none transition-[background-color,box-shadow] duration-300",
          "shadow-[inset_0_0_0_1px_var(--hairline)] placeholder:text-muted-foreground",
          "hover:bg-foreground/7 focus:bg-foreground/8 focus:shadow-[inset_0_0_0_1px_var(--ring)]",
          "[&::-webkit-search-cancel-button]:hidden",
        )}
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={`Matching ${many}`}
          className="glass-float absolute inset-x-0 top-[calc(100%+0.5rem)] z-50 overflow-hidden rounded-2xl p-1.5"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-3 text-sm font-light text-muted-foreground">
              No one matches "{query.trim()}". Try a name or a room number.
            </li>
          ) : matches.map((t, i) => (
            <li
              key={t.id}
              id={`${listId}-${t.id}`}
              role="option"
              aria-selected={i === active}
              // Keep focus in the input so the list doesn't close before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(t.id)}
              className={cn(
                "flex cursor-pointer items-baseline justify-between gap-3 rounded-xl px-3 py-2 text-sm",
                i === active && "bg-foreground/8",
              )}
            >
              <span className="truncate text-foreground">{t.name}</span>
              <span className="shrink-0 text-xs font-light text-muted-foreground">
                {t.property}, {roomLabel(t.room)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
