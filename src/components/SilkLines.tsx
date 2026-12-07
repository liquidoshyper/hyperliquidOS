"use client";

import { useEffect, useRef } from "react";
import { pointerIn, prefersReducedMotion } from "@/lib/pointer";

/** Bottom: fine flowing lines that part around the pointer, with a soft glow where it rests. */
export function SilkLines({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const reduce = prefersReducedMotion();
    let raf = 0, w = 0, h = 0, visible = false, px = 0.5, py = 0.5;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(canvas);

    const draw = (t: number) => {
      const p = pointerIn(canvas, t, 2.1);
      px += (p.x - px) * 0.06; py += (p.y - py) * 0.06;
      ctx.clearRect(0, 0, w, h);
      const cx = px * w, cy = py * h;
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.38);
      glow.addColorStop(0, "rgba(0,245,184,0.16)"); glow.addColorStop(1, "rgba(0,245,184,0)");
      ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);

      const lines = w < 640 ? 22 : 34, step = w < 640 ? 14 : 18, time = t * 0.0003;
      const radius = Math.min(w, h) * 0.3;
      ctx.lineWidth = 1;
      for (let i = 0; i < lines; i++) {
        const v = i / (lines - 1);
        const base = h * (0.04 + v * 0.92);
        const edge = Math.sin(v * Math.PI);
        ctx.beginPath();
        for (let x = -step; x <= w + step; x += step) {
          let y = base + Math.sin(x * 0.0042 + time * 2 + i * 0.42) * 16 * edge + Math.sin(x * 0.011 - time * 3 + i) * 5;
          const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
          if (d < radius) { const f = (1 - d / radius) ** 2; y += (dy >= 0 ? 1 : -1) * f * 46; }
          if (x === -step) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        const near = Math.max(0, 1 - Math.abs(base - cy) / (h * 0.45));
        ctx.strokeStyle = `rgba(${i % 5 === 0 ? "125,255,230" : "0,245,184"},${0.05 + near * 0.3})`;
        ctx.stroke();
      }
    };
    const loop = (t: number) => { if (visible) draw(t); raf = requestAnimationFrame(loop); };
    if (reduce) draw(0); else raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, []);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
