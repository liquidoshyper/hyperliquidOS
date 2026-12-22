"use client";

import { useEffect } from "react";
import { prefersReducedMotion } from "@/lib/pointer";

/**
 * Scroll-linked motion for the landing page.
 * [data-par="0.2"]  moves at a fraction of the scroll speed (sets --py, in px).
 * [data-fade]       fades and lifts as it leaves the top of the viewport (sets --fo, 1 to 0).
 * [data-grow]       sets --gp, 0 to 1, as the element travels up through the viewport.
 * .mx-progress      gets --sp, 0 to 1, for the page as a whole.
 */
export function ScrollFx() {
  useEffect(() => {
    if (prefersReducedMotion()) return;
    // Touch devices scroll on the compositor: moving large masked layers from script there shows up as flicker, so parallax is desktop only.
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const par = touch ? [] : [...document.querySelectorAll<HTMLElement>("[data-par]")].map((el) => ({ el, k: Number(el.dataset.par) || 0 }));
    const fade = [...document.querySelectorAll<HTMLElement>("[data-fade]")];
    const grow = [...document.querySelectorAll<HTMLElement>("[data-grow]")];
    const bar = document.querySelector<HTMLElement>(".mx-progress");
    let raf = 0;
    const frame = () => {
      raf = 0;
      const vh = window.innerHeight, y = window.scrollY;
      for (const { el, k } of par) {
        const host = (el.closest("section") ?? el) as HTMLElement;
        const r = host.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) continue;
        el.style.setProperty("--py", `${(-r.top * k).toFixed(1)}px`);
      }
      for (const el of fade) {
        const r = el.getBoundingClientRect();
        const t = Math.min(1, Math.max(0, (r.top + r.height * 0.5) / (vh * 0.45)));
        el.style.setProperty("--fo", t.toFixed(3));
      }
      for (const el of grow) {
        const r = el.getBoundingClientRect();
        const t = Math.min(1, Math.max(0, (vh - r.top) / (vh * 0.85)));
        el.style.setProperty("--gp", t.toFixed(3));
      }
      if (bar) {
        const max = document.documentElement.scrollHeight - vh;
        bar.style.setProperty("--sp", max > 0 ? (y / max).toFixed(4) : "0");
      }
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(frame); };
    frame();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return null;
}
