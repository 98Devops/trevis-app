import { useEffect, useRef, useState } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNav } from "@/lib/propnest-nav";

/**
 * Back to where you came from: out of a house's detail to the list of houses,
 * otherwise to the screen you were on before this one. It only appears when
 * there is somewhere to go back to.
 */
export function BackButton() {
  const { screen, selectedPropertyId, setSelectedPropertyId } = useNav();
  const [trail, setTrail] = useState<string[]>(() => [window.location.hash || "#dashboard"]);
  const steppingBack = useRef(false);

  useEffect(() => {
    const onHashChange = () => {
      const now = window.location.hash || "#dashboard";
      setTrail((t) => {
        // Our own button, or the phone's back key: one step off the trail.
        if (steppingBack.current || t[t.length - 2] === now) return t.slice(0, -1);
        return t[t.length - 1] === now ? t : [...t, now];
      });
      steppingBack.current = false;
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const inHouse = screen === "properties" && selectedPropertyId !== null;
  if (!inHouse && trail.length < 2) return null;

  const goBack = () => {
    if (inHouse) {
      setSelectedPropertyId(null);
      return;
    }
    steppingBack.current = true;
    window.location.hash = trail[trail.length - 2];
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-9 shrink-0 gap-1.5 rounded-full px-2.5 sm:px-3"
      onClick={goBack}
      aria-label="Back"
      title={inHouse ? "Back to all properties" : "Back to the previous screen"}
    >
      <ArrowLeftIcon className="size-4" />
      <span className="hidden sm:inline">Back</span>
    </Button>
  );
}
