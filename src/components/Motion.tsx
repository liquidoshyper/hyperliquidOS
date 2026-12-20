"use client";

import { animate, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

const compact = (v: number, prefix: string) => {
  const body = Math.abs(v) >= 10_000
    ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(v)
    : new Intl.NumberFormat("en-US", { maximumFractionDigits: Math.abs(v) < 100 && !Number.isInteger(v) ? 2 : 0 }).format(v);
  return prefix + body;
};

/** Counts up to `value` once it scrolls into view. The final text is in the markup from the start for readers and no-JS. */
export function CountUp({ value, prefix = "" }: { value: number; prefix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const reduce = useReducedMotion();
  const [text, setText] = useState(compact(value, prefix));
  useEffect(() => {
    if (!inView || reduce) { setText(compact(value, prefix)); return; }
    const c = animate(0, value, { duration: 1.4, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => setText(compact(v, prefix)) });
    return () => c.stop();
  }, [inView, reduce, value, prefix]);
  return <span ref={ref} aria-label={compact(value, prefix)}>{text}</span>;
}

/** Children rise in one after another when the group scrolls into view. */
export function Stagger({ children, className, as = "div" }: { children: React.ReactNode[]; className?: string; as?: "div" | "ul" }) {
  const reduce = useReducedMotion();
  const Tag = as === "ul" ? motion.ul : motion.div;
  const Item = as === "ul" ? motion.li : motion.div;
  return (
    <Tag className={className} initial={reduce ? false : "hidden"} whileInView="show" viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.07 } } }}>
      {children.map((c, i) => (
        <Item key={i} variants={{ hidden: { opacity: 0, y: 22, filter: "blur(6px)" }, show: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.7, ease: [0.2, 0.8, 0.2, 1] } } }}>{c}</Item>
      ))}
    </Tag>
  );
}

/** A button-like link that leans toward the pointer and springs back. */
export function Magnetic({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const [o, setO] = useState({ x: 0, y: 0 });
  return (
    <motion.a href={href} className={className} animate={o} transition={{ type: "spring", stiffness: 260, damping: 18, mass: 0.5 }}
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        setO({ x: (e.clientX - r.left - r.width / 2) * 0.22, y: (e.clientY - r.top - r.height / 2) * 0.3 });
      }}
      onPointerLeave={() => setO({ x: 0, y: 0 })} whileTap={reduce ? undefined : { scale: 0.97 }}>
      {children}
    </motion.a>
  );
}
