import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { Tile } from "@/components/terminal/parts";
import { getPool } from "@/lib/terminal/data";
import { priceAtTick, REFERENCE_TOKENS } from "@/lib/terminal/format";
import { coreStatus, hourlyVolatility, perpQuotes, rangeWidth, signalsFor, TESTNET_CHAIN_ID, type PerpQuote } from "@/lib/terminal/hypercore";

export const dynamic = "force-dynamic";
export const metadata = { title: "Precompiles lab · HYLQ Terminal" };

// Testnet perp indices (they differ from mainnet: testnet perp 0 is SOL, BTC is 3).
const PERPS = [135, 3, 4, 0];
const HYPE_USDC_POOL = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc";

const num = (v: number | null, d = 5) => (v === null ? "–" : v.toLocaleString("en-US", { maximumSignificantDigits: d }));
const pct = (v: number | null, d = 2) => (v === null ? "–" : (v * 100).toLocaleString("en-US", { maximumFractionDigits: d, signDisplay: "exceptZero" }) + "%");
const soft = async <T,>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };

async function mainnetHypePool(): Promise<number | null> {
  const pool = await soft(getPool(HYPE_USDC_POOL));
  if (!pool || pool.tick === null) return null;
  const raw = priceAtTick(pool.tick, pool.token0.decimals, pool.token1.decimals);
  // Price of HYPE in USDC: flip when HYPE is token1.
  const hypeIs1 = REFERENCE_TOKENS.has(pool.token1.address) && pool.token1.symbol !== "USDC";
  if (raw === null) return null;
  return hypeIs1 ? 1 / raw : raw;
}

export default async function LabPage() {
  const [status, quotes, poolPrice] = await Promise.all([soft(coreStatus()), soft(perpQuotes(PERPS)), mainnetHypePool()]);
  const rows: PerpQuote[] = quotes ?? [];
  const hype = rows.find((q) => q.name === "HYPE") ?? null;
  const signals = rows.flatMap((q) => signalsFor(q));
  const vols = await Promise.all(rows.map(async (q) => ({ q, vol: await hourlyVolatility(q.name) })));
  const band = (v: number, hours: number, sigmas: number) => "±" + (rangeWidth(v, hours, sigmas) * 100).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%";

  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Precompiles lab <span className="t-badge v3">Testnet</span></h1><AutoRefresh seconds={20} /></div>
      <p className="t-lead">Hyperliquid order book data read from Elysium testnet (chain {TESTNET_CHAIN_ID}) through the EL1Read precompiles. This page is an experiment: it is not part of the live Terminal, and testnet prices are not market prices.</p>

      <div className="t-tiles">
        <Tile label="HyperCore oracle" value={status ? (status.live ? "Live" : `Status ${status.status}`) : "No answer"} note={status ? `snapshot ${status.coreAgeMs.toLocaleString("en-US")} ms old` : "testnet RPC did not answer"} />
        <Tile label="HyperCore height" value={status ? status.coreHeight.toLocaleString("en-US") : "–"} note="read from precompile 0xE15" />
        <Tile label="HYPE mark, testnet" value={hype?.mark ? "$" + num(hype.mark) : "–"} note="read from precompile 0x806" />
        <Tile label="HYPE pool price, mainnet" value={poolPrice ? "$" + num(poolPrice) : "–"} note="HYPE/USDC 0.3% pool on Elysium" />
      </div>

      <section className="t-section">
        <div className="t-section-head"><h2>Reference prices</h2><span className="t-muted">Read on chain, no contract of ours</span></div>
        {rows.length === 0 ? <p className="t-empty">The testnet precompiles did not answer. Reload in a moment.</p> : (
          <div className="t-table-wrap"><table className="t-table">
            <thead><tr><th scope="col">Market</th><th scope="col" className="r">Mark</th><th scope="col" className="r">Oracle</th><th scope="col" className="r">Mark vs oracle</th><th scope="col" className="r">Bid</th><th scope="col" className="r">Ask</th><th scope="col" className="r">Spread</th><th scope="col" className="r">Funding, hourly</th><th scope="col" className="r">Funding, yearly</th></tr></thead>
            <tbody>
              {rows.map((q) => (
                <tr key={q.perp}>
                  <td><strong>{q.name}</strong> <span className="t-muted">perp {q.perp} · {q.maxLeverage}x</span></td>
                  <td className="r">{num(q.mark)}</td>
                  <td className="r">{num(q.oracle)}</td>
                  <td className="r">{q.mark && q.oracle ? pct(q.mark / q.oracle - 1) : "–"}</td>
                  <td className="r">{num(q.bid)}</td>
                  <td className="r">{num(q.ask)}</td>
                  <td className="r">{q.bid && q.ask ? pct(q.ask / q.bid - 1, 3) : "–"}</td>
                  <td className="r">{pct(q.fundingHourly, 4)}</td>
                  <td className="r">{q.fundingHourly === null ? "–" : pct(q.fundingHourly * 24 * 365, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="t-foot">Mark 0x806, oracle 0x807, best bid and ask 0x80E, funding 0x8EF, market details 0x80A. Funding shows the last hour that paid.</p>
      </section>

      <section className="t-section">
        <div className="t-section-head"><h2>Signals</h2><span className="t-muted">Rules over the reads above</span></div>
        {signals.length === 0 ? <p className="t-empty">Nothing stands out right now.</p> : (
          <div className="t-table-wrap"><table className="t-table">
            <thead><tr><th scope="col">Level</th><th scope="col">Signal</th><th scope="col">What it means</th></tr></thead>
            <tbody>{signals.map((s, i) => (<tr key={i}><td><span className={`t-badge ${s.level === "watch" ? "v4" : "v3"}`}>{s.level}</span></td><td>{s.title}</td><td className="t-muted">{s.detail}</td></tr>))}</tbody>
          </table></div>
        )}
        <p className="t-foot">Rules: mark 0.5% or more from oracle, spread 0.2% or more, an empty book side, funding 30% a year or more. On mainnet the same rules will compare each pool price with its HyperCore mark.</p>
      </section>

      <section className="t-section">
        <div className="t-section-head"><h2>Ranges from Hyperliquid volatility</h2><span className="t-muted">Hourly closes, last 7 days</span></div>
        {vols.every((v) => !v.vol) ? <p className="t-empty">No hourly history came back.</p> : (
          <div className="t-table-wrap"><table className="t-table">
            <thead><tr><th scope="col">Market</th><th scope="col" className="r">Hourly volatility</th><th scope="col" className="r">1 day, 1σ</th><th scope="col" className="r">1 day, 2σ</th><th scope="col" className="r">7 days, 1σ</th><th scope="col" className="r">7 days, 2σ</th><th scope="col" className="r">Hours used</th></tr></thead>
            <tbody>{vols.map(({ q, vol }) => (
              <tr key={q.perp}>
                <td><strong>{q.name}</strong></td>
                {vol ? (<>
                  <td className="r">{(vol.hourly * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%</td>
                  <td className="r">{band(vol.hourly, 24, 1)}</td><td className="r">{band(vol.hourly, 24, 2)}</td>
                  <td className="r">{band(vol.hourly, 168, 1)}</td><td className="r">{band(vol.hourly, 168, 2)}</td>
                  <td className="r">{vol.hours}</td>
                </>) : <td className="r t-muted" colSpan={6}>no history</td>}
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <p className="t-foot">Each cell is the range width around the current price that would have held the price for that horizon, from the standard deviation of hourly returns. Thin testnet markets such as HYPE give very wide bands. Live prices come from the precompiles. The hourly history comes from Hyperliquid&apos;s info API, because the testnet RPC serves past heights only a few seconds back.</p>
      </section>
    </>
  );
}
