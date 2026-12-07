"use client";

/** One shared pointer tracker for mouse, pen and touch. */
const state = { x: 0, y: 0, at: 0, installed: false };

function install() {
  if (state.installed || typeof window === "undefined") return;
  state.installed = true;
  const set = (x: number, y: number) => { state.x = x; state.y = y; state.at = performance.now(); };
  window.addEventListener("pointermove", (e) => set(e.clientX, e.clientY), { passive: true });
  window.addEventListener("pointerdown", (e) => set(e.clientX, e.clientY), { passive: true });
  window.addEventListener("touchmove", (e) => { const t = e.touches[0]; if (t) set(t.clientX, t.clientY); }, { passive: true });
}

/**
 * Pointer position inside `el` as 0..1. When the pointer is idle or elsewhere (always the case on a
 * phone that is not being touched), returns a slow drifting point so the scene keeps moving.
 */
export function pointerIn(el: Element, now: number, phase = 0): { x: number; y: number; active: boolean } {
  install();
  const r = el.getBoundingClientRect();
  const fresh = now - state.at < 2600;
  const inside = state.x >= r.left && state.x <= r.right && state.y >= r.top && state.y <= r.bottom;
  if (fresh && inside && r.width > 0 && r.height > 0) {
    return { x: (state.x - r.left) / r.width, y: (state.y - r.top) / r.height, active: true };
  }
  const t = now * 0.00035 + phase;
  return { x: 0.5 + 0.32 * Math.sin(t), y: 0.5 + 0.26 * Math.cos(t * 0.77), active: false };
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
