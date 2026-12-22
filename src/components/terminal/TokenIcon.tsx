"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";

// Reference tokens ship with their own mark. Every other token gets a badge drawn from its address,
// so two tokens that copy the same symbol still look different, and on top of it the logo its own
// contract points to, when there is one (served by /api/terminal/logo).
export const KNOWN_ICONS: Record<string, string> = {
  "0x0000000000000000000000000000000000000000": "/icons/hype.svg",
  "0xba876237b0f021a6c6d852d6c26e107997cc5e81": "/icons/hype.svg",
  "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65": "/icons/usdc.svg",
  "0x21b49410d4d57b2dd4bac12742566946d4bbda08": "/hylq-logo-clean.png",
  "0x248888d396a546a69a188f3deb476964e581e9d0": "/icons/hype.svg", // kHYPE, Kinetiq staked HYPE
  "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0": "/icons/elysium.png", // KNTQ
};

export function TokenIcon({ address, symbol, size = 20 }: { address: string; symbol?: string | null; size?: number }) {
  const a = address.toLowerCase();
  const src = KNOWN_ICONS[a];
  const [state, setState] = useState<"wait" | "ok" | "none">("wait");
  const img = useRef<HTMLImageElement>(null);
  // An image the browser already had can finish before React attaches its handlers.
  useEffect(() => {
    const el = img.current;
    if (el?.complete) setState(el.naturalWidth > 0 ? "ok" : "none");
  }, []);
  if (src) return <img className="t-icon" src={src} alt="" width={size} height={size} />;
  const n = parseInt(a.slice(2, 10), 16) || 0;
  const hue = n % 360;
  const hue2 = (hue + 40 + ((n >> 9) % 80)) % 360;
  const letter = (symbol || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase() || "?";
  const id = `g${a.slice(2, 10)}`;
  return (
    <span className="t-icon t-icon-wrap" style={{ width: size, height: size }}>
      <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
        <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={`hsl(${hue} 60% 42%)`} /><stop offset="1" stopColor={`hsl(${hue2} 65% 28%)`} /></linearGradient></defs>
        <circle cx="10" cy="10" r="10" fill={`url(#${id})`} />
        <text x="10" y="14" textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#F8FAFC" fontFamily="inherit">{letter}</text>
      </svg>
      {state !== "none" && /^0x[0-9a-f]{40}$/.test(a) && (
        <img ref={img} src={`/api/terminal/logo/${a}`} alt="" width={size} height={size} loading="lazy" decoding="async"
          style={{ opacity: state === "ok" ? 1 : 0 }} onLoad={() => setState("ok")} onError={() => setState("none")} />
      )}
    </span>
  );
}
