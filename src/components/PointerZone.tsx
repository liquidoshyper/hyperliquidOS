"use client";

import { useEffect, useRef } from "react";
import { pointerIn, prefersReducedMotion } from "@/lib/pointer";

/**
 * Exposes a smoothed pointer position to CSS as --mx / --my (0..1) on the wrapped element.
 * Follows mouse and touch; drifts on its own when idle.
 */
export function PointerZone({ className, children, phase = 0, ...rest }: React.HTMLAttributes<HTMLElement> & { phase?: number }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (prefersReducedMotion()) return;
    let raf = 0, visible = false, x = 0.5, y = 0.5;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(el);
    const loop = (now: number) => {
      if (visible) {
        const p = pointerIn(el, now, phase);
        const k = p.active ? 0.09 : 0.03;
        x += (p.x - x) * k; y += (p.y - y) * k;
        el.style.setProperty("--mx", x.toFixed(4));
        el.style.setProperty("--my", y.toFixed(4));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, [phase]);
  return <section ref={ref} className={className} {...rest}>{children}</section>;
}
