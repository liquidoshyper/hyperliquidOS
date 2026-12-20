"use client";

import { useEffect, useRef } from "react";
import { pointerIn, prefersReducedMotion } from "@/lib/pointer";

/**
 * Animated dot screen: a slow flowing field decides each dot's size and colour, and the pointer
 * pushes a bright ripple through it. Draws one still frame when reduced motion is requested.
 */
export function Halftone({ className, cell = 11, phase = 0 }: { className?: string; cell?: number; phase?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const still = prefersReducedMotion();
    let raf = 0, visible = true, w = 0, h = 0, px = 0.5, py = 0.4;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = () => {
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const field = (x: number, y: number, t: number) =>
      0.5 + 0.25 * Math.sin(x * 2.6 + t * 0.6 + Math.sin(y * 3.1 - t * 0.35) * 1.4)
          + 0.25 * Math.sin(y * 3.4 - t * 0.45 + Math.cos(x * 2.2 + t * 0.25) * 1.7);
    const draw = (now: number) => {
      const t = now * 0.001 + phase;
      const p = pointerIn(canvas, now, phase);
      px += (p.x - px) * (p.active ? 0.12 : 0.03); py += (p.y - py) * (p.active ? 0.12 : 0.03);
      ctx.clearRect(0, 0, w, h);
      const aspect = w / h;
      for (let gy = cell / 2; gy < h; gy += cell) {
        for (let gx = cell / 2; gx < w; gx += cell) {
          const u = gx / w, v = gy / h;
          let f = field(u * aspect, v, t);
          const d = Math.hypot((u - px) * aspect, v - py);
          f += Math.max(0, 0.38 - d) * (0.9 + 0.5 * Math.sin(d * 26 - t * 3));
          f = Math.min(1, Math.max(0, f));
          const r = f * f * cell * 0.52;
          if (r < 0.35) continue;
          // dark teal -> brand teal -> pale mint as the field rises
          const k = f * f;
          ctx.fillStyle = `rgb(${Math.round(8 + 190 * k * f)},${Math.round(70 + 185 * f)},${Math.round(72 + 160 * f)})`;
          ctx.globalAlpha = 0.25 + 0.75 * f;
          ctx.beginPath(); ctx.arc(gx, gy, r, 0, 6.2832); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };
    const loop = (now: number) => { if (visible) draw(now); raf = requestAnimationFrame(loop); };
    size();
    const ro = new ResizeObserver(() => { size(); if (still) draw(4000); });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(canvas);
    if (still) draw(4000); else raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, [cell, phase]);
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
