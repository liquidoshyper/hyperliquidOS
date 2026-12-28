import { RevenueCalc } from "@/components/terminal/RevenueCalc";
import { Tile } from "@/components/terminal/parts";
import { FEE_RECIPIENT, SWAP_FEE_BIPS, VAULT_FEE_BIPS } from "@/lib/terminal/platform";
import { SPLIT, hylqToken } from "@/lib/terminal/tokenomics";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tokenomics · HYLQ", description: "Where HYLQ platform revenue goes: 80% buyback and burn, 15% growth, 5% holders." };

const PROBLEMS: [string, string][] = [
  ["A token with no tie to the product", "Every swap made through the Terminal and every fee a vault collects pays the platform. 80% of that buys HYLQ, so use of the product reaches the token directly."],
  ["Rewards paid by printing more tokens", "Nothing here is paid by minting. Burns take supply out; campaigns and rewards are paid from revenue the platform has already earned."],
  ["Revenue that stays out of sight", "Fees arrive in one public treasury wallet. Buybacks and burns are ordinary transactions on Elysium that anyone can look up."],
  ["A platform that stops growing", "15% is kept for campaigns, points seasons and development, so growth does not depend on selling tokens."],
];
const FAQ: [string, string][] = [
  ["When does this start?", "The HYLQ contract is deployed and its address is on this page. Buybacks, burns and the holder share follow as the platform earns revenue; each one is a public transaction."],
  ["Where does the revenue come from?", `A ${SWAP_FEE_BIPS / 100}% fee on swaps made through the Terminal, and ${VAULT_FEE_BIPS / 100}% of the trading fees collected by HYLQ vaults. Analytics, the API and position tools are free.`],
  ["What does burn mean here?", "HYLQ bought with platform revenue is sent to an address nobody controls. Those tokens can never move again, so the supply in circulation falls."],
  ["How do holders receive the 5%?", "It is sent directly to wallets that hold HYLQ. The schedule and the snapshot rule are published here before the first payment."],
  ["What about the first HYLQ token?", "The first token is retired. It is not converted, and it has no claim on the new HYLQ or on platform revenue."],
  ["Is this a promise of profit?", "No. The split says where revenue goes. Revenue depends on how much the platform is used, and the price of a token can fall as well as rise."],
  ["Which HYLQ is this?", "Only the contract address shown on this page. Check the address before you buy anything called HYLQ."],
];

export default function TokenomicsPage() {
  const token = hylqToken();
  return (
    <div className="tk">
      <header className="tk-hero">
        <span className="t-badge">Tokenomics</span>
        <h1>Revenue goes back into HYLQ</h1>
        <p>Every dollar the platform earns is split three ways: 80% buys HYLQ and burns it, 15% grows the platform, 5% goes to holders.</p>
      </header>

      <div className="t-tiles nx-bar">
        {SPLIT.map((s) => <Tile key={s.key} label={s.name} value={`${s.pct}%`} note={s.what} />)}
        <Tile label="HYLQ contract" value={token ? `${token.slice(0, 6)}…${token.slice(-4)}` : "Not deployed yet"} note={token ? "On Elysium" : "Published here first"} />
      </div>

      <section className="nx-card tk-card" aria-labelledby="tk-split">
        <h2 id="tk-split">The split</h2>
        <div className="tk-bar" role="img" aria-label="Platform revenue: 80% buyback and burn, 15% growth, 5% holders">
          {SPLIT.map((s) => <span key={s.key} style={{ flexGrow: s.pct, background: s.color }} title={`${s.name}: ${s.pct}% of platform revenue`} />)}
        </div>
        <ul className="tk-legend">{SPLIT.map((s) => <li key={s.key}><i style={{ background: s.color }} aria-hidden="true" /><b>{s.pct}%</b>{s.name}</li>)}</ul>
        <div className="t-table-wrap">
          <table className="t-table tk-table">
            <thead><tr><th scope="col">Share</th><th scope="col">Goes to</th><th scope="col">What it does</th><th scope="col">How it is carried out</th></tr></thead>
            <tbody>{SPLIT.map((s) => <tr key={s.key}><td data-l="Share"><b>{s.pct}%</b></td><td data-l="Goes to"><span className="tk-dot" style={{ background: s.color }} aria-hidden="true" />{s.name}</td><td data-l="What it does">{s.what}</td><td data-l="How it is carried out">{s.how}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <section className="nx-card tk-card" aria-labelledby="tk-flow">
        <h2 id="tk-flow">How a fee becomes a burn</h2>
        <ol className="tk-flow">
          <li><b>Someone uses the platform</b><span>A swap through the Terminal pays {SWAP_FEE_BIPS / 100}%. A vault passes on {VAULT_FEE_BIPS / 100}% of the trading fees it collects.</span></li>
          <li><b>The fee lands in the treasury</b><span>One public wallet on Elysium: <code>{FEE_RECIPIENT.slice(0, 6)}…{FEE_RECIPIENT.slice(-4)}</code>.</span></li>
          <li><b>80% buys HYLQ</b><span>Bought on the open market, in the HYLQ pool on Elysium.</span></li>
          <li><b>The HYLQ is burned</b><span>Sent to an address nobody controls. Supply in circulation goes down.</span></li>
        </ol>
        <div className="tk-side">
          <div><i style={{ background: SPLIT[1].color }} aria-hidden="true" /><b>15% stays to grow the platform</b><span>Campaigns, points seasons and development.</span></div>
          <div><i style={{ background: SPLIT[2].color }} aria-hidden="true" /><b>5% goes to HYLQ holders</b><span>Sent directly to wallets that hold HYLQ.</span></div>
        </div>
      </section>

      <section className="nx-card tk-card" aria-labelledby="tk-sim">
        <h2 id="tk-sim">Try the numbers</h2>
        <RevenueCalc split={SPLIT.map(({ key, pct, name, color }) => ({ key, pct, name, color }))} feeBips={SWAP_FEE_BIPS} />
      </section>

      <section className="tk-card" aria-labelledby="tk-why">
        <h2 id="tk-why">The problems this answers</h2>
        <div className="tk-grid">{PROBLEMS.map(([p, a]) => <div key={p} className="nx-card tk-pa"><span>Problem</span><b>{p}</b><span>Answer</span><p>{a}</p></div>)}</div>
      </section>

      <section className="nx-card tk-card" aria-labelledby="tk-ca">
        <h2 id="tk-ca">Contract address</h2>
        {token ? <p className="tk-ca"><code>{token}</code><a className="t-btn" href={`https://montramarkets.xyz/token/${token}`} target="_blank" rel="noreferrer">Open HYLQ</a></p>
          : <p className="tk-ca-wait">The new HYLQ token is not deployed yet. Its address will appear here first. Until it does, no token is the HYLQ described on this page.</p>}
      </section>

      <section className="tk-card" aria-labelledby="tk-faq">
        <h2 id="tk-faq">Questions</h2>
        <div className="tk-faq">{FAQ.map(([q, a]) => <details key={q} className="nx-card"><summary>{q}</summary><p>{a}</p></details>)}</div>
      </section>
    </div>
  );
}
