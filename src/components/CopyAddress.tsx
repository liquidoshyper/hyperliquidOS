"use client";
import { useState } from "react";

export function CopyAddress({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="copy" aria-label={`Copy ${label}`}
      onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1600); } catch { /* clipboard blocked: the address stays selectable */ } }}>
      <code>{value}</code><span aria-live="polite">{done ? "Copied" : "Copy"}</span>
    </button>
  );
}
