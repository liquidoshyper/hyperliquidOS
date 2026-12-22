"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-reads the landing page's figures on a timer while the tab is visible. Cards that arrive with a refresh are shown at once. */
export function LiveRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tag = () => document.querySelectorAll<HTMLElement>(".reveal").forEach((e) => { e.dataset.seen = "1"; });
    tag();
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      setTimeout(() => {
        document.querySelectorAll<HTMLElement>(".reveal:not([data-seen])").forEach((e) => { e.classList.add("in"); e.dataset.seen = "1"; });
      }, 2500);
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
