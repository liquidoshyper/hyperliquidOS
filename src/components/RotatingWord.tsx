"use client";

import { useEffect, useState } from "react";

export function RotatingWord({ words, interval = 2600 }: { words: string[]; interval?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % words.length), interval);
    return () => clearInterval(t);
  }, [words.length, interval]);
  return (
    <span className="chip-word" aria-live="off">
      <span className="sr">{words.join(", ")}</span>
      <span key={i} className="chip-word-in" aria-hidden="true">{words[i]}</span>
    </span>
  );
}
