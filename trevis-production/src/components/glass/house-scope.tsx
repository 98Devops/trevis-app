import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * Which house the dashboard is looking at — `null` means the whole portfolio —
 * with that house's position in the portfolio, which picks the room photo behind
 * the glass, and its colour, which becomes the accent for as long as it is in
 * view. Shared so the backdrop and the accent follow the house the manager
 * picked.
 */
type HouseScope = {
  houseId: string | null;
  /** Position of the house in the portfolio list, or -1 for all houses. */
  houseIndex: number;
  setHouse: (id: string | null, index?: number, tone?: string) => void;
};

const HouseScopeContext = createContext<HouseScope>({ houseId: null, houseIndex: -1, setHouse: () => {} });

export function HouseScopeProvider({ children }: { children: ReactNode }) {
  const [scope, setScope] = useState<{ houseId: string | null; houseIndex: number; tone: string | null }>(
    { houseId: null, houseIndex: -1, tone: null },
  );
  const setHouse = useCallback((id: string | null, index = -1, tone?: string) => {
    setScope({ houseId: id, houseIndex: id ? index : -1, tone: id ? tone ?? null : null });
  }, []);

  // The accent is one colour on the page root (see --tone in index.css). Set it
  // there rather than on a wrapper so sheets and menus, which open outside the
  // app's own element, take the same accent.
  const tone = scope.tone;
  useEffect(() => {
    const root = document.documentElement;
    if (tone) root.style.setProperty("--tone", tone);
    else root.style.removeProperty("--tone");
    return () => { root.style.removeProperty("--tone"); };
  }, [tone]);

  const value = useMemo(
    () => ({ houseId: scope.houseId, houseIndex: scope.houseIndex, setHouse }),
    [scope.houseId, scope.houseIndex, setHouse],
  );
  return <HouseScopeContext.Provider value={value}>{children}</HouseScopeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useHouseScope(): HouseScope {
  return useContext(HouseScopeContext);
}
