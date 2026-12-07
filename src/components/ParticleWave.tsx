"use client";

import { useEffect, useRef } from "react";
import { pointerIn, prefersReducedMotion } from "@/lib/pointer";

/** Hero: dot-field wave in brand teal. The surface swells and brightens under the pointer. */
export function ParticleWave({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const reduce = prefersReducedMotion();
    let raf = 0, w = 0, h = 0, visible = true, px = 0.5, py = 0.5;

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
      const p = pointerIn(canvas, t);
      px += (p.x - px) * 0.07; py += (p.y - py) * 0.07;
      const cols = w < 640 ? 80 : 150, rows = w < 640 ? 26 : 34;
      ctx.clearRect(0, 0, w, h);
      const time = t * 0.00022;
      for (let r = 0; r < rows; r++) {
        const depth = r / (rows - 1);
        const y0 = h * (0.18 + depth * 0.82);
        const amp = h * (0.05 + depth * 0.16);
        const size = 0.5 + depth * 1.5;
        const dy = depth - py;
        for (let c = 0; c < cols; c++) {
          const u = c / (cols - 1);
          const dx = u - px;
          const near = Math.exp(-(dx * dx) / 0.018 - (dy * dy) / 0.16);   // pointer influence
          const x = (u - 0.5) * w * (1 + depth * 0.9) + w / 2;
          const y = y0 + Math.sin(u * 6.2 + time * 3 + depth * 2.4) * amp * 0.55
                       + Math.sin(u * 13.1 - time * 2.1 + r * 0.35) * amp * 0.22
                       - near * amp * 1.1;
          const crest = 0.5 + 0.5 * Math.sin(u * 6.2 + time * 3 + depth * 2.4);
          const a = Math.min(1, (0.08 + depth * 0.5) * (0.35 + crest * 0.65) + near * 0.6);
          ctx.fillStyle = crest > 0.8 || near > 0.35 ? `rgba(125,255,230,${a})` : `rgba(0,245,184,${a * 0.8})`;
          const s = size * (1 + near * 0.9);
          ctx.fillRect(x, y, s, s);
        }
      }
    };
    const loop = (t: number) => { if (visible) draw(t); raf = requestAnimationFrame(loop); };
    if (reduce) draw(0); else raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, []);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
