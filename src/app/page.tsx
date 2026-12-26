/* eslint-disable @next/next/no-img-element */
import { CountUp } from "@/components/Motion";
import { RevealOnScroll } from "@/components/Reveal";
import { ScrollFx } from "@/components/ScrollFx";
import { LiveRefresh } from "@/components/LiveRefresh";
import { db } from "@/lib/db";
import { BUNDLED_ICON_TOKENS } from "@/lib/terminal/known-icons";
import { TokenIcon } from "@/components/terminal/TokenIcon";
import { getOverview, getPool, getStatus, listPools, listTokens, type Overview, type PoolEvent, type PoolRow, type Status, type TokenRow } from "@/lib/terminal/data";
import { ago, apr, feeLabel, fromRaw, num, usd } from "@/lib/terminal/format";
import { poolFeeAprs } from "@/lib/terminal/portfolio";
import { listVaults, type VaultInfo } from "@/lib/terminal/vault";

export const dynamic = "force-dynamic";

const HYLQ_POOL = "0x0db7e0f143e646af6711173d3f2343f8634b0f4054b0fd5bbb9598d9085b3d60";
const FEED_POOL = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc"; // HYPE/USDC 0.3%, the reference pool

const GO = [
  { id: "trade", href: "/terminal/swap", title: "Swap", text: "Buy or sell any token in its pool, with a live quote before you sign.", note: "Open swap", icon: "M7 7h11l-3-3M17 17H6l3 3" },
  { id: "liquidity", href: "/terminal/pools?sort=tvl", title: "Add liquidity", text: "Pick a pool and a price range, then earn the swap fees it collects.", note: "Largest pools", icon: "M12 3c3.5 4 6 7 6 10a6 6 0 0 1-12 0c0-3 2.500-6 6-10z" },
  { id: "vaults", href: "/terminal/vaults", title: "Vaults", text: "Deposit once. The vault holds the position and puts fees back in.", note: "Vaults", icon: "M4 6h16v12H4zM12 10v4M9 12h6" },
  { id: "portfolio", href: "/terminal/positions", title: "Portfolio", text: "Your tokens, positions and uncollected fees on one page.", note: "Connect a wallet", icon: "M4 19V9m5 10V5m5 14v-7m5 7V8" },
  { id: "rewards", href: "/terminal/rewards", title: "Rewards", text: "Points for liquidity in the HYPE/HYLQ pool, counted every hour.", note: "Season 1", icon: "M12 4l2.300 4.700 5.200.800-3.800 3.700.900 5.200L12 15.900 7.400 18.400l.900-5.200L4.500 9.500l5.200-.800z" },
  { id: "hylq", href: `/terminal/pools/${HYLQ_POOL}`, title: "$HYLQ", text: "The HYPE/HYLQ pool on Uniswap v4: price, depth and every swap.", note: "Open the pool", icon: "", token: true },
];

const NAV: [string, string][] = [["Markets", "/terminal"], ["Pools", "/terminal/pools"], ["Tokens", "/terminal/tokens"], ["Portfolio", "/terminal/positions"], ["Vaults", "/terminal/vaults"], ["Rewards", "/terminal/rewards"], ["Airdrop", "/terminal/airdrop"]];

const VENUES: { name: string; icon: string }[] = [
  { name: "Hyperliquid", icon: "hype.svg" }, { name: "Kinetiq", icon: "elysium.png" }, { name: "Elysium", icon: "elysium.png" },
  { name: "Uniswap v4", icon: "uniswap.svg" }, { name: "Uniswap v3", icon: "uniswap.svg" },
];

const FEATURES: { title: string; line: string; img: string; href: string }[] = [
  { title: "Every pool comes with its numbers", line: "Price, liquidity, volume and fees for each Uniswap v4 and v3 pool, read from the chain.", img: "pools", href: "/terminal/pools" },
  { title: "See it. Trade it. One panel", line: "Buy and sell from any pool page. The quote comes from Uniswap's own Quoter.", img: "pool", href: `/terminal/pools/${FEED_POOL}` },
  { title: "Ranked by real volume", line: "New, trending, largest and most traded. Tokens and pools, refreshed as blocks arrive.", img: "tokens", href: "/terminal/tokens" },
  { title: "Pick a range with the math shown", line: "The Optimizer compares price ranges for a pool from seven days of on-chain data.", img: "optimizer", href: "/terminal/optimizer" },
  { title: "Signals with the figures behind them", line: "Volume spikes, price moves and fee changes across pools, each with its numbers.", img: "intel", href: "/terminal/intelligence" },
  { title: "One vault for any pool", line: "A shared full-range position that compounds its fees. Anyone can create one for a v4 pool.", img: "vaults", href: "/terminal/vaults" },
];

const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

interface Live { status: Status | null; o: Overview | null; pools: PoolRow[]; tokens: TokenRow[]; aprs: Map<string, number>; vaults: VaultInfo[]; feed: PoolEvent[]; feedPool: PoolRow | null }

async function liveData(): Promise<Live> {
  const empty: Live = { status: null, o: null, pools: [], tokens: [], aprs: new Map(), vaults: [], feed: [], feedPool: null };
  try {
    const status = await getStatus();
    if (!status.ready) return { ...empty, status };
    const [o, allPools, allTokens, vaults, detail] = await Promise.all([
      getOverview(),
      listPools({ sort: status.statsReady ? "volume" : "new", pageSize: 60 }).then((r) => r.rows),
      listTokens({ sort: status.statsReady ? "volume" : "new", pageSize: 60 }).then((r) => r.rows),
      withTimeout(listVaults(), 4000, [] as VaultInfo[]),
      withTimeout(getPool(FEED_POOL), 4000, null),
    ]);
    // The landing page only shows tokens that have a real logo: one shipped with the site or one their contract points to.
    const has = await withLogo([...new Set([...allTokens.map((t) => t.address), ...allPools.flatMap((p) => [p.token0.address, p.token1.address])])]);
    const pools = allPools.filter((p) => has(p.token0.address) && has(p.token1.address)).slice(0, 12);
    // WHYPE is HYPE in wrapped form and carries the same mark, so it is not listed a second time.
    const tokens = allTokens.filter((t) => has(t.address) && t.priceUsd !== null && t.address.toLowerCase() !== "0xba876237b0f021a6c6d852d6c26e107997cc5e81").slice(0, 14);
    const aprs = await withTimeout(poolFeeAprs(pools.map((p) => p.poolId)), 3000, new Map<string, number>());
    return { status, o, pools, tokens, aprs, vaults, feed: (detail?.events ?? []).filter((e) => e.kind === "swap").slice(0, 6), feedPool: detail };
  } catch {
    return empty;
  }
}

async function withLogo(addresses: string[]): Promise<(a: string) => boolean> {
  const list = addresses.map((a) => a.toLowerCase());
  let stored = new Set<string>();
  try {
    const sql = await db();
    const rows = await withTimeout(sql<{ address: string }[]>`select address from tokens where chain_id = 99901 and address = any(${list}) and logo is not null`, 3000, [] as { address: string }[]);
    stored = new Set(rows.map((r) => r.address.toLowerCase()));
  } catch { /* fall back to the bundled marks only */ }
  return (a) => BUNDLED_ICON_TOKENS.has(a.toLowerCase()) || stored.has(a.toLowerCase());
}

const abs = (raw: string | null) => (raw ? raw.replace("-", "") : null);
const sym = (s: string | null | undefined) => (s && s.trim() ? s.trim().slice(0, 12) : "?");

function PairIcons({ p, size = 30 }: { p: Pick<PoolRow, "token0" | "token1">; size?: number }) {
  return <span className="mx-pairicons"><TokenIcon address={p.token0.address} symbol={p.token0.symbol} size={size} /><TokenIcon address={p.token1.address} symbol={p.token1.symbol} size={size} /></span>;
}

function PoolCard({ p, aprs }: { p: PoolRow; aprs: Map<string, number> }) {
  const a = aprs.get(p.poolId);
  return (
    <a className="mx-pcard" href={`/terminal/pools/${p.poolId}`}>
      <div className="mx-pcard-top"><PairIcons p={p} /><div><b>{sym(p.token0.symbol)}/{sym(p.token1.symbol)}</b><span>{p.protocol === "v3" ? "Uniswap v3" : "Uniswap v4"} · {feeLabel(p.fee)}</span></div></div>
      <div className="mx-pcard-nums">
        <div><span>Volume 24h</span><b className="up">{usd(p.volumeUsd24h, { compact: true })}</b></div>
        <div><span>{a ? "Fee APR" : "TVL"}</span><b>{a ? apr(a) : usd(p.tvlRefUsd, { compact: true })}</b></div>
      </div>
    </a>
  );
}

export default async function Home() {
  const { status, o, pools, tokens, aprs, vaults, feed, feedPool } = await liveData();
  const full = status?.statsReady ?? false;
  const isLive = !!status?.ready && (status.lagSeconds ?? 1e9) < 120;
  const cards = tokens.slice(0, 6);

  return (
    <div className="mx">
      <RevealOnScroll />
      <ScrollFx />
      <LiveRefresh seconds={15} />
      <header className="mx-nav">
        <a href="/" className="mx-brand" aria-label="HYLQ home"><img src="/hylq-mark.png" alt="" width={29} height={30} /><b>HYLQ</b></a>
        <nav aria-label="Product">{NAV.map(([l, h]) => <a key={h} href={h}>{l}</a>)}</nav>
        <a href="/terminal" className="mx-btn sm">Open Terminal</a>
        <details className="mx-menu">
          <summary aria-label="Menu"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10" /></svg></summary>
          <div className="mx-menu-pop">
            {[...NAV, ["Optimizer", "/terminal/optimizer"], ["Intelligence", "/terminal/intelligence"], ["API", "/terminal/api"]].map(([l, h]) => <a key={h} href={h}>{l}<span aria-hidden="true">→</span></a>)}
          </div>
        </details>
      </header>

      <section className="mx-hero">
        <div className="mx-sky" aria-hidden="true" data-par="0.28"><i className="mx-stars" /><i className="mx-limb" /></div>
        {pools.length >= 6 && (
          <div className="mx-float" aria-hidden="true">
            {pools.slice(0, 6).map((p, i) => (
              <div key={p.poolId} className={`mx-fl f${i}`} data-par={[0.34, 0.2, 0.12, 0.26, 0.08, 0.4][i]}>
                <div className="mx-fl-top"><PairIcons p={p} size={22} /><span>{sym(p.token0.symbol)}/{sym(p.token1.symbol)}</span></div>
                <b>{usd(p.volumeUsd24h, { compact: true })}</b>
                <i>vol 24h · {feeLabel(p.fee)}</i>
              </div>
            ))}
          </div>
        )}
        <div className="mx-hero-copy" data-fade="">
          <a href="/terminal" className="mx-pill"><span className="dot" aria-hidden="true" />{isLive ? "Live on Elysium" : "On Elysium"}{status?.block ? ` · block ${status.block.toLocaleString("en-US")}` : ""}</a>
          <h1>Every pool on Elysium.<br /><em>Any token, any hour.</em></h1>
          <p>Prices, volume and fees are public and read straight from the chain. Find a pool, trade it, add liquidity or put it in a vault, all from your own wallet.</p>
          <div className="mx-cta"><a href="/terminal" className="mx-btn">Open Terminal</a><a href="/terminal/pools" className="mx-btn ghost">Explore pools</a></div>
        </div>
        {pools.length > 0 && (
          <div className="mx-rail" aria-label={full ? "Most traded pools, last 24 hours" : "Newest pools"}>
            <div className="mx-rail-track">
              {[0, 1].map((k) => <div className="mx-rail-set" key={k} aria-hidden={k === 1}>{pools.map((p) => <PoolCard key={p.poolId} p={p} aprs={aprs} />)}</div>)}
            </div>
          </div>
        )}
        {o && <div className="mx-badge"><b><CountUp value={o.pools} /></b> pools indexed{full ? <> · <b><CountUp value={o.swaps24h} /></b> swaps in 24h · <b><CountUp value={o.volumeUsd24h} prefix="$" /></b> volume</> : null}</div>}
      </section>

      {cards.length > 0 && (
        <section className="mx-section">
          <div className="mx-head reveal"><h2>Every token, out in the open.</h2><p>The most traded tokens on Elysium in the last 24 hours, with the price worked out from their deepest pool.</p></div>
          <div className="mx-grid3">
            {cards.map((t, i) => (
              <a key={t.address} href={`/terminal/tokens/${t.address}/trade?to=add`} className="mx-tcard reveal" style={{ transitionDelay: `${(i % 3) * 70}ms` }}>
                <div className="mx-tcard-top"><TokenIcon address={t.address} symbol={t.symbol} size={44} /><div><b>{sym(t.symbol)}</b><span>{(t.name || "").slice(0, 28) || "Token"}</span></div><i>Add liquidity</i></div>
                <div className="mx-tcard-price">{t.priceUsd !== null ? usd(t.priceUsd) : "No price"}</div>
                <dl><div><dt>Volume 24h</dt><dd>{usd(t.volumeUsd24h, { compact: true })}</dd></div><div><dt>Liquidity</dt><dd>{usd(t.tvlRefUsd, { compact: true })}</dd></div><div><dt>Pools</dt><dd>{t.pools.toLocaleString("en-US")}</dd></div></dl>
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="mx-section mx-steps">
        <div className="mx-steps-copy reveal">
          <h2>Set your amount.<br />Let it compound.</h2>
          <ol>
            <li><span>01</span><div><b>Pick a pool</b><p>Search by symbol or address. Each pool shows its volume, fees and liquidity.</p></div></li>
            <li><span>02</span><div><b>Set your amount</b><p>Add liquidity in a range you choose, or deposit into the pool&apos;s vault.</p></div></li>
            <li><span>03</span><div><b>Let it compound</b><p>A vault collects its trading fees and puts them back into the position.</p></div></li>
          </ol>
          <div className="mx-cta"><a href="/terminal/vaults" className="mx-btn">Open Vaults</a><a href="/terminal/pools" className="mx-btn ghost">Add liquidity</a></div>
        </div>
        <div className="mx-steps-side">
          {vaults.length > 0 && (
            <div className="mx-panel reveal">
              <div className="mx-panel-head"><b>Vaults</b><a href="/terminal/vaults">All vaults</a></div>
              {vaults.slice(0, 3).map((v) => (
                <a key={v.address} href={`/terminal/vaults/${v.address}`} className="mx-row">
                  <PairIcons p={v} size={26} />
                  <div className="mx-row-main"><b>{sym(v.token0.symbol)}/{sym(v.token1.symbol)}</b><span>Full range · fees compounded</span></div>
                  <div className="mx-row-num"><b>{100 - v.feeBps / 100}%</b><span>fees to depositors</span></div>
                </a>
              ))}
            </div>
          )}
          {feed.length > 0 && feedPool && (
            <div className="mx-panel reveal">
              <div className="mx-panel-head"><b>While you were away</b><a href={`/terminal/pools/${FEED_POOL}`}>{sym(feedPool.token0.symbol)}/{sym(feedPool.token1.symbol)} pool</a></div>
              {feed.map((e) => {
                const a0 = fromRaw(abs(e.amount0), feedPool.token0.decimals), a1 = fromRaw(abs(e.amount1), feedPool.token1.decimals);
                return (
                  <a key={e.txHash + e.blockNumber + e.amount0} className="mx-row" href={`https://elysium.kinetiq.xyz/explorer/tx/${e.txHash}`} target="_blank" rel="noopener noreferrer">
                    <span className="mx-swapdot" aria-hidden="true" />
                    <div className="mx-row-main"><b>Swap · {a0 !== null ? num(a0, 3) : "?"} {sym(feedPool.token0.symbol)} ⇄ {a1 !== null ? num(a1, 2) : "?"} {sym(feedPool.token1.symbol)}</b><span>{e.sender.slice(0, 6)}…{e.sender.slice(-4)}</span></div>
                    <div className="mx-row-num"><span>{ago(e.time)}</span></div>
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="mx-open">
        <div className="mx-head center reveal"><h2>Exchanges close.<br />These pools don&apos;t.</h2></div>
        <div className="mx-mq"><div className="mx-mq-track">{[0, 1, 2, 3].map((k) => <span key={k} aria-hidden={k > 0}>{VENUES.map((v) => <b key={v.name}><img src={`/icons/${v.icon}`} alt="" width={22} height={22} />{v.name}</b>)}</span>)}</div></div>
        {tokens.length > 0 && (
          <div className="mx-mq rev"><div className="mx-mq-track">{[0, 1].map((k) => <span key={k} aria-hidden={k > 0}>{tokens.map((t) => <b key={t.address}><TokenIcon address={t.address} symbol={t.symbol} size={22} />{sym(t.symbol)}<i>{t.priceUsd !== null ? usd(t.priceUsd) : "Trading"}</i></b>)}</span>)}</div></div>
        )}
      </section>

      <section className="mx-section">
        <div className="mx-head center reveal"><h2>The only terminal where<br />every number is on-chain.</h2></div>
        <div className="mx-grid3">
          {FEATURES.map((f, i) => (
            <a key={f.img} href={f.href} className="mx-fcard reveal" style={{ transitionDelay: `${(i % 3) * 70}ms` }}>
              <div className="mx-fcard-img"><img src={`/landing/${f.img}.webp`} alt="" loading="lazy" width={1440} height={900} /></div>
              <h3>{f.title}</h3><p>{f.line}</p>
            </a>
          ))}
        </div>
      </section>

      <section className="mx-devices">
        <div className="mx-sky low" aria-hidden="true" data-par="0.12"><i className="mx-limb" /></div>
        <div className="mx-head center reveal"><h2>Check a pool on the go.<br />Manage it at your desk.</h2><p>The same Terminal on phone and desktop. Connect the wallet you already use.</p></div>
        <div className="mx-device-row" data-grow="">
          <div className="mx-desk"><div className="mx-desk-bar" aria-hidden="true"><i /><i /><i /><span>hylq.fi/terminal</span></div><img src="/landing/markets.webp" alt="The HYLQ Terminal markets page on desktop" loading="lazy" width={1440} height={900} /></div>
          <div className="mx-phone"><img src="/landing/m-pool.webp" alt="A pool page in the HYLQ Terminal on a phone" loading="lazy" width={585} height={1266} /></div>
        </div>
      </section>

      <section className="mx-section mx-go">
        <div className="mx-head reveal"><h2>Go straight to it.</h2><p>Every part of the Terminal is one tap away.</p></div>
        <div className="mx-go-grid">
          {GO.map((g, i) => (
            <a key={g.href} href={g.href} className="mx-go-card reveal" style={{ transitionDelay: `${i * 70}ms` }}>
              <span className="mx-go-ic" aria-hidden="true">{g.token ? <img src="/hylq-logo-clean.png" alt="" width={26} height={26} /> : <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={g.icon} /></svg>}</span>
              <b>{g.title}</b>
              <p>{g.text}</p>
              <i>{g.id === "vaults" ? `${vaults.length} ${vaults.length === 1 ? "vault" : "vaults"} open` : g.id === "trade" && o ? `${o.pools.toLocaleString("en-US")} pools` : g.note}<span aria-hidden="true">→</span></i>
            </a>
          ))}
        </div>
      </section>

      <section className="mx-final" data-par="0.1">
        <h2 className="reveal">Read every pool,<br />or just trade them.</h2>
        {o && <p className="reveal">{o.pools.toLocaleString("en-US")} pools and {o.tokens.toLocaleString("en-US")} tokens, indexed from the first block.</p>}
        <div className="mx-cta center reveal"><a href="/terminal" className="mx-btn">Open Terminal</a><a href="/terminal/api" className="mx-btn ghost">Build on the API</a></div>
      </section>

      <footer className="mx-foot">
        <div className="mx-foot-l"><a href="/" className="mx-brand"><img src="/hylq-mark.png" alt="" width={29} height={30} /><b>HYLQ</b></a><p>The Liquidity Engine of Elysium.</p><p>© 2026 HYLQ</p><a href="https://x.com/hylqfi" target="_blank" rel="noopener noreferrer">X · @hylqfi</a></div>
        <div className="mx-foot-cols">
          <div><b>Product</b><a href="/terminal">Markets</a><a href="/terminal/pools">Pools</a><a href="/terminal/tokens">Tokens</a><a href="/terminal/positions">Portfolio</a><a href="/terminal/vaults">Vaults</a><a href="/terminal/rewards">Rewards</a></div>
          <div><b>Tools</b><a href="/terminal/optimizer">Optimizer</a><a href="/terminal/intelligence">Intelligence</a><a href="/terminal/api">API</a></div>
          <div><b>Resources</b><a href="/terminal/methodology">Methodology</a><a href="https://elysium.kinetiq.xyz/explorer" target="_blank" rel="noopener noreferrer">Explorer</a></div>
        </div>
      </footer>
    </div>
  );
}
