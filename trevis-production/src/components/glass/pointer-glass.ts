import { useEffect } from "react";

/**
 * Lets every `.glass-tilt` card answer the pointer: the card leans toward the
 * cursor and a pool of its tone follows it. One listener for the whole app
 * writes four custom properties on the card under the pointer; the stylesheet
 * does the rest (see `glass-card` and `glass-tilt` in index.css).
 *
 * Does nothing for touch screens or when the visitor asks for reduced motion —
 * cards then simply lift on hover.
 */
export function usePointerGlass() {
  useEffect(() => {
    const prefers = (query: string) => window.matchMedia?.(query).matches ?? false;
    if (prefers("(prefers-reduced-motion: reduce)") || !prefers("(hover: hover)")) return;

    let card: HTMLElement | null = null;
    let latest: PointerEvent | null = null;
    let frame = 0;

    const release = (el: HTMLElement) => {
      for (const name of ["--rx", "--ry", "--mx", "--my"]) el.style.removeProperty(name);
    };

    const apply = () => {
      frame = 0;
      const e = latest;
      if (!e) return;
      const under = e.target instanceof Element ? e.target.closest<HTMLElement>(".glass-tilt") : null;
      if (under !== card) {
        if (card) release(card);
        card = under;
      }
      if (!card) return;
      const box = card.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
      const y = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
      // A wide card leans less than a small one, or its far edge would swing.
      const reach = Math.min(1, 320 / box.width);
      card.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
      card.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
      card.style.setProperty("--rx", ((x * 2 - 1) * reach).toFixed(3));
      card.style.setProperty("--ry", (y * 2 - 1).toFixed(3));
    };

    const onMove = (e: PointerEvent) => {
      latest = e;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      latest = null;
      if (card) release(card);
      card = null;
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
      if (card) release(card);
    };
  }, []);
}
