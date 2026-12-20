"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Re-reads the page's data on a timer while the tab is visible, so tables and tiles follow the chain without a reload. */
export function AutoRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== "visible" || document.querySelector("dialog[open]")) return;
      setLeft((n) => {
        if (n > 1) return n - 1;
        router.refresh();
        return seconds;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return <span className="t-auto" title="This page refreshes its data by itself"><i aria-hidden="true" />Auto-refresh in {left}s</span>;
}
