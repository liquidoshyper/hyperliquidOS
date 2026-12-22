/* eslint-disable @next/next/no-img-element */
import { ChainPulse } from "@/components/ChainPulse";
import { CopyAddress } from "@/components/CopyAddress";
import { Halftone } from "@/components/Halftone";
import { ModuleArt } from "@/components/ModuleArt";
import { CountUp, Magnetic, Stagger } from "@/components/Motion";
import { PointerZone } from "@/components/PointerZone";
import { RevealOnScroll } from "@/components/Reveal";
import { RotatingWord } from "@/components/RotatingWord";
import { SilkLines } from "@/components/SilkLines";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteNav } from "@/components/SiteNav";
import { PairName } from "@/components/terminal/parts";
import { WHITELIST_CAP } from "@/lib/env";
import { getOverview, getStatus, listPools, type Overview, type PoolRow, type Status } from "@/lib/terminal/data";
import { ago, feeLabel, usd } from "@/lib/terminal/format";
import { loadWhitelist } from "@/lib/whitelist";

export const dynamic = "force-dynamic";

const HYLQ_TOKEN = "0x21b49410d4d57b2dd4bac12742566946d4bbda08";
const HYLQ_POOL = "0x0db7e0f143e646af6711173d3f2343f8634b0f4054b0fd5bbb9598d9085b3d60";

const MODULES = [
  { kind: "terminal", name: "Terminal", line: "Every Uniswap v4 and v3 pool on Elysium. Price, liquidity, volume and activity read from the chain, with swaps from your own wallet.", tag: "Live", href: "/terminal" },
  { kind: "manager", name: "Manager", line: "Your LP positions in one place: range, holdings and fees. Collect, add, remove and rebalance, each confirmed in your wallet.", tag: "Live", href: "/terminal/positions" },
  { kind: "optimizer", name: "Optimizer", line: "Compare price ranges for any pool, worked out from on-chain data.", tag: "Beta", href: "/terminal/optimizer" },
  { kind: "intelligence", name: "Intelligence", line: "Signals on volume, price and fees across pools, each with the numbers behind it.", tag: "Beta", href: "/terminal/intelligence" },
  { kind: "vaults", name: "Vaults", line: "One shared full-range position per pool. Deposit, withdraw and compound fees, and create a vault for any Uniswap v4 pool.", tag: "Live", href: "/terminal/vaults" },
  { kind: "infra", name: "Infrastructure", line: "An open API for builders on Elysium: pools, tokens, positions, vaults and live swap quotes as JSON.", tag: "Beta", href: "/terminal/api" },
] as const;

const STEPS = [
  { n: "01", t: "Read", d: "HYLQ's own indexer reads every pool event from the Elysium chain. No third-party data." },
  { n: "02", t: "Check", d: "Each number has a written method, and the page shows how fresh the data is." },
  { n: "03", t: "Act", d: "When position tools arrive, every action is previewed and approved in your wallet. HYLQ never holds funds." },
];

// Names in the strip; `icon` is a file in /public/icons. Kinetiq and Elysium share one mark (file from Rizky).
const TICKER: { name: string; icon: string }[] = [{ name: "HYPERLIQUID", icon: "hype.svg" }, { name: "KINETIQ", icon: "elysium.png" }, { name: "ELYSIUM", icon: "elysium.png" }, { name: "UNISWAP", icon: "uniswap.svg" }];

async function liveData(): Promise<{ status: Status | null; overview: Overview | null; pools: PoolRow[]; label: string }> {
  try {
    const status = await getStatus();
    if (!status.ready) return { status, overview: null, pools: [], label: "" };
    const overview = await getOverview();
    let pools = status.statsReady ? (await listPools({ sort: "tvl", pageSize: 6 })).rows : [];
    let label = "Top pools by TVL";
    if (!pools.length) { pools = (await listPools({ sort: "new", pageSize: 6 })).rows; label = "Newest pools"; }
    return { status, overview, pools, label };
  } catch {
    return { status: null, overview: null, pools: [], label: "" };
  }
}

export default async function Home() {
  const [{ ok, count, me }, live] = await Promise.all([loadWhitelist(), liveData()]);
  const { status, overview: o, pools } = live;
  const full = status?.statsReady ?? false;

  return (
    <>
      <RevealOnScroll />
      <SiteNav />

      <PointerZone className="hero live-hero">
        <Halftone className="halftone" />
        <div aria-hidden="true" className="hero-fade" />
        <div className="hero-inner">
          <a href="/terminal" className="live-pill"><span className="dot" aria-hidden="true" />LIVE ON ELYSIUM</a>
          <h1 className="hero-h1"><RotatingWord words={["Read", "Track", "Compare"]} /> liquidity<br />on Elysium.</h1>
          <p className="hero-sub">HYLQ is live. Every Uniswap v4 pool on Elysium, read straight from the chain. No wallet needed.</p>
          <div className="hero-cta">
            <Magnetic href="/terminal" className="btn-cut light">Open Terminal</Magnetic>
            <Magnetic href="/terminal/methodology" className="btn-cut dark">How the numbers work</Magnetic>
          </div>
          <ChainPulse />
        </div>
      </PointerZone>

      <section id="live" className="live">
        {o ? (
          <Stagger className="live-stats">
            {[
              <div className="live-stat" key="p"><span>Pools indexed</span><b><CountUp value={o.pools} /></b></div>,
              <div className="live-stat" key="t"><span>Tokens</span><b><CountUp value={o.tokens} /></b></div>,
              full ? <div className="live-stat" key="s"><span>Swaps, 24h</span><b><CountUp value={o.swaps24h} /></b></div>
                   : <div className="live-stat" key="s"><span>Indexed to block</span><b><CountUp value={status?.block ?? 0} /></b></div>,
              full ? <div className="live-stat" key="v"><span>Volume, 24h</span><b><CountUp value={o.volumeUsd24h} prefix="$" /></b></div>
                   : <div className="live-stat" key="v"><span>Status</span><b className="sm">Reading chain history</b></div>,
            ]}
          </Stagger>
        ) : null}

        <div className="window reveal">
          <div className="window-bar">
            <span className="window-dots" aria-hidden="true"><i /><i /><i /></span>
            <span className="window-title">Terminal / Markets</span>
            {status?.ready && <span className="window-live"><span className="dot" aria-hidden="true" />{(status.lagSeconds ?? 1e9) < 120 ? "Live" : "Catching up"}{status.blockTime ? ` · data as of ${ago(status.blockTime)}` : ""}</span>}
          </div>
          {pools.length ? (
            <>
              <div className="window-head"><h2>{live.label}</h2><a href="/terminal/pools">All pools</a></div>
              <ul className="rows">
                {pools.map((p) => (
                  <li key={p.poolId}>
                    <a href={`/terminal/pools/${p.poolId}`}>
                      <span className="rows-pair"><PairName pool={p} /></span>
                      <span className="rows-meta">{feeLabel(p.fee)}</span>
                      <span className="rows-num"><em>TVL</em>{usd(p.tvlRefUsd)}</span>
                      <span className="rows-num"><em>Vol 24h</em>{usd(p.volumeUsd24h)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="window-empty">The Terminal is reading Elysium&apos;s history. Pools appear here as they are indexed. <a href="/terminal">Open the Terminal</a></p>
          )}
        </div>
      </section>

      <div className="marquee" aria-hidden="true">
        <div className="marquee-track">
          {[0, 1, 2, 3].map((k) => <span key={k}>{TICKER.map((w) => <b key={w.name}><img src={`/icons/${w.icon}`} alt="" width={22} height={22} />{w.name}</b>)}</span>)}
        </div>
      </div>

      <section id="modules" className="section">
        <div className="section-head reveal">
          <div className="eyebrow">LIQUIDITYOS</div>
          <h2 className="h2">One engine. Six modules.</h2>
          <p className="body">The Terminal is live. Position tools come next. Automation comes only after audits.</p>
        </div>
        <div className="grid">
          {MODULES.map((m, i) => {
            const body = (
              <>
                <div className="mod-art"><ModuleArt kind={m.kind} /></div>
                <div className="mod-body">
                  <div className="mod-top"><h3>{m.name}</h3><span className={`tag${m.tag === "Live" || m.tag === "Beta" ? " on" : ""}`}>{m.tag}</span></div>
                  <p>{m.line}</p>
                </div>
              </>
            );
            return <a key={m.name} href={m.href} className="mod mod-link reveal tilt" style={{ transitionDelay: `${(i % 3) * 80}ms` }}>{body}</a>;
          })}
        </div>
      </section>

      <PointerZone id="token" className="band" phase={1.3}>
        <div aria-hidden="true" className="aurora"><i /><i /><i /></div>
        <div className="band-inner">
          <div className="band-copy reveal">
            <div className="eyebrow">$HYLQ</div>
            <h2 className="h2">The token is on Elysium.</h2>
            <p className="body">$HYLQ trades in a Uniswap v4 pool against HYPE. Check the contract address before you trade. Anyone can deploy a token with the same name.</p>
            <CopyAddress value={HYLQ_TOKEN} label="the $HYLQ contract address" />
            <div className="hero-cta" style={{ justifyContent: "flex-start" }}>
              <a href={`/terminal/pools/${HYLQ_POOL}`} className="btn-cut light">View the pool</a>
            </div>
          </div>
          <div className="closed reveal halo" id="whitelist">
            <div className="eyebrow">WHITELIST</div>
            <div className="closed-count">{ok ? count.toLocaleString("en-US") : WHITELIST_CAP.toLocaleString("en-US")}<span> / {WHITELIST_CAP.toLocaleString("en-US")}</span></div>
            <div className="closed-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, ((ok ? count : WHITELIST_CAP) / WHITELIST_CAP) * 100)}%` }} /></div>
            <p className="closed-title">The whitelist is full and closed.</p>
            {me ? <p className="closed-me">You hold spot #{me.spot}.</p> : null}
            <p className="fine-l">Every spot is kept on record. Early members may be eligible for a future airdrop. Not guaranteed.</p>
          </div>
        </div>
      </PointerZone>

      <section id="how" className="section how">
        <div className="section-head reveal">
          <div className="eyebrow">HOW IT WORKS</div>
          <h2 className="h2">Straight from the chain. Nothing in between.</h2>
        </div>
        <ol className="steps seq">
          {STEPS.map((s, i) => (
            <li key={s.n} className="step reveal" style={{ transitionDelay: `${i * 90}ms` }}>
              <span className="step-n">{s.n}</span><h3>{s.t}</h3><p>{s.d}</p>
            </li>
          ))}
        </ol>
      </section>

      <PointerZone className="bottom" aria-label="HYLQ" phase={2.1}>
        <SilkLines className="silk" />
        <div className="brand">
          <div className="brand-word reveal" aria-hidden="true">HYLQ</div>
          <div className="reveal" style={{ display: "flex", justifyContent: "center" }}><Magnetic href="/terminal" className="btn-cut light">Open Terminal</Magnetic></div>
        </div>
        <SiteFooter />
      </PointerZone>
    </>
  );
}
