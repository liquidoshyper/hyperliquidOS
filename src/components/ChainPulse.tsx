"use client";

import { useEffect, useState } from "react";

/** Live Elysium block height. Renders nothing unless the chain answers. */
export function ChainPulse() {
  const [block, setBlock] = useState<number | null>(null);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const r = await fetch("/api/chain", { cache: "no-store" }).catch(() => null);
      const d = r?.ok ? await r.json() : null;
      if (!stop) setBlock(d?.ok ? d.block : null);
    };
    tick();
    const t = setInterval(tick, 6000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  if (block === null) return null;
  return (
    <span className="pulse" title="Read live from the Elysium RPC">
      <span className="dot" aria-hidden="true" /> Elysium · block {block.toLocaleString("en-US")}
    </span>
  );
}
