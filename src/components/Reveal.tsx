"use client";

import { useEffect } from "react";
import { prefersReducedMotion } from "@/lib/pointer";

/** Page motion: adds .in to .reveal / .seq elements on scroll, and tilts .tilt cards toward the pointer. */
export function RevealOnScroll() {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>(".reveal, .seq");
    if (prefersReducedMotion()) { els.forEach((e) => e.classList.add("in")); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    }, { rootMargin: "0px 0px -10% 0px", threshold: 0.12 });
    els.forEach((e) => io.observe(e));

    const cards = document.querySelectorAll<HTMLElement>(".tilt");
    const move = (e: PointerEvent) => {
      const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.setProperty("--sx", `${(x * 100).toFixed(1)}%`);
      el.style.setProperty("--sy", `${(y * 100).toFixed(1)}%`);
      if (e.pointerType === "mouse") {
        el.style.setProperty("--ry", `${((x - 0.5) * 9).toFixed(2)}deg`);
        el.style.setProperty("--rx", `${((0.5 - y) * 9).toFixed(2)}deg`);
      }
      el.classList.add("lit");
    };
    const leave = (e: PointerEvent) => {
      const el = e.currentTarget as HTMLElement;
      el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); el.classList.remove("lit");
    };
    cards.forEach((c) => {
      c.addEventListener("pointermove", move); c.addEventListener("pointerdown", move);
      c.addEventListener("pointerleave", leave); c.addEventListener("pointercancel", leave);
    });
    return () => {
      io.disconnect();
      cards.forEach((c) => {
        c.removeEventListener("pointermove", move); c.removeEventListener("pointerdown", move);
        c.removeEventListener("pointerleave", leave); c.removeEventListener("pointercancel", leave);
      });
    };
  }, []);
  return null;
}
