import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useHouseScope } from "./house-scope";

/**
 * The room behind the glass. The photo is the interface's light source: every
 * pane blurs and tints whatever is here, so changing the room changes the mood
 * of the whole screen. Photos live in public/rooms (see DEMO.md for sources).
 */
const LOUNGE = "/rooms/lounge.webp";
const HOUSE_ROOMS = ["/rooms/sitting-room.webp", "/rooms/bedroom.webp", "/rooms/kitchen.webp", "/rooms/flat.webp"];

/** Room for the n-th house in the portfolio; the lounge stands for "all houses". */
// eslint-disable-next-line react-refresh/only-export-components
export function roomForHouse(index: number): string {
  return index < 0 ? LOUNGE : HOUSE_ROOMS[index % HOUSE_ROOMS.length];
}

export function RoomBackdrop({ src = LOUNGE }: { src?: string }) {
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState(src);
  const layer = useRef<HTMLDivElement>(null);

  // Cross-fade only once the next photo has arrived, so the glass never sits
  // over an empty frame.
  useEffect(() => {
    if (src === shown) return;
    let live = true;
    const next = new Image();
    next.onload = next.onerror = () => { if (live) setShown(src); };
    next.src = src;
    return () => { live = false; };
  }, [src, shown]);

  // Parallax: the room drifts a few pixels against the pointer, which is what
  // makes the panes read as floating in front of it.
  useEffect(() => {
    const el = layer.current;
    if (!el || reduceMotion) return;
    if (!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        el.style.setProperty("--px", (e.clientX / window.innerWidth - 0.5).toFixed(3));
        el.style.setProperty("--py", (e.clientY / window.innerHeight - 0.5).toFixed(3));
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, [reduceMotion]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-background">
      <div
        ref={layer}
        className="absolute -inset-8 transition-transform duration-700 ease-out"
        style={{ transform: "translate3d(calc(var(--px, 0) * -28px), calc(var(--py, 0) * -18px), 0)" }}
      >
        <AnimatePresence initial={false}>
          <motion.div
            key={shown}
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${shown})`, filter: "var(--room-filter)", transition: "filter 600ms ease" }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 1.1, ease: "easeInOut" }}
          />
        </AnimatePresence>
      </div>
      <div className="absolute inset-0" style={{ background: "var(--room-veil)" }} />
    </div>
  );
}

/** The backdrop wired to the dashboard's house switcher. */
export function HouseBackdrop() {
  const { houseIndex } = useHouseScope();
  return <RoomBackdrop src={roomForHouse(houseIndex)} />;
}
