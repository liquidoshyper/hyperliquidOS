"use client";

import { useEffect, useRef } from "react";

/** Animated dot-field wave drawn on canvas, in brand teal. Pure decoration. */
export function ParticleWave({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, w = 0, h = 0, dpr = 1, visible = true;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(canvas);

    const cols = 150, rows = 34;
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      const time = t * 0.00022;
      for (let r = 0; r < rows; r++) {
        const depth = r / (rows - 1);              // 0 = far, 1 = near
        const y0 = h * (0.18 + depth * 0.82);
        const amp = h * (0.05 + depth * 0.16);
        const size = 0.5 + depth * 1.5;
        for (let c = 0; c < cols; c++) {
          const u = c / (cols - 1);
          const x = (u - 0.5) * w * (1 + depth * 0.9) + w / 2;
          const y = y0 + Math.sin(u * 6.2 + time * 3 + depth * 2.4) * amp * 0.55
                       + Math.sin(u * 13.1 - time * 2.1 + r * 0.35) * amp * 0.22
                       - Math.exp(-((u - 0.5) ** 2) / 0.05) * amp * 0.6;
          const crest = 0.5 + 0.5 * Math.sin(u * 6.2 + time * 3 + depth * 2.4);
          const a = (0.08 + depth * 0.5) * (0.35 + crest * 0.65);
          ctx.fillStyle = crest > 0.8 ? `rgba(125,255,230,${a})` : `rgba(0,245,184,${a * 0.8})`;
          ctx.fillRect(x, y, size, size);
        }
      }
    };
    const loop = (t: number) => { if (visible) draw(t); raf = requestAnimationFrame(loop); };
    if (reduce) draw(0); else raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, []);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
