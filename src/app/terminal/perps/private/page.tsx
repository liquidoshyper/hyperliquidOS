import { NimbusFunding } from "@/components/terminal/NimbusFunding";
import { PerpsHero } from "@/components/perps/PerpsNav";
import { PrivateFundingCalc } from "@/components/terminal/PrivateFundingCalc";

export const metadata = { title: "Private trading account · HYLQ Terminal" };

const STEPS: { title: string; body: string; where: string }[] = [
  { title: "New account", where: "", body: "Add a fresh account in your wallet. Never send to it from your main one." },
  { title: "Deposit", where: "", body: "From your main account into the pool. This part is public." },
  { title: "Withdraw", where: "", body: "To the new account. A relayer sends it, so your main account does not appear." },
  { title: "Trade", where: "", body: "Bridge to Hyperliquid from the new account, then trade on HYLQ Perps." },
];

const HIDDEN = [
  "Which account paid for the trading account",
  "Your main account's link to any perp position",
  "What is left in your Nimbus balance",
];
const VISIBLE = [
  "The deposit from your main account into Nimbus, with token and amount",
  "The withdrawal arriving at the trading account, with token and amount",
  "Every position, size and liquidation price of the trading account on Hyperliquid",
];
const HABITS = [
  "Withdraw a different amount from the one you deposited.",
  "Leave time between the deposit and the withdrawal.",
  "Never move funds directly between the two accounts, in either direction.",
  "Take profit out the same way: back into Nimbus first, then to wherever it goes.",
];

export default function PrivatePerpsPage() {
  return (
    <div className="pz">
      <PerpsHero active="private" title={<>Private account <span className="t-badge">Preview</span></>} line="Trade perps from an account nobody can link to you." />
      <div className="pvx">
      <NimbusFunding />

      <details className="pvx-more">
        <summary>How it works</summary>
        <div className="pv-flow" role="img" aria-label="Main account deposits into Nimbus; Nimbus pays the trading account; the trading account trades on Hyperliquid. Only the middle is hidden.">
          <span className="pv-node">Main account</span><i className="pv-arrow pub">deposit</i>
          <span className="pv-node pool">Nimbus pool</span><i className="pv-arrow pub">withdraw</i>
          <span className="pv-node">Trading account</span><i className="pv-arrow">orders</i>
          <span className="pv-node">Hyperliquid</span>
        </div>
        <ol className="pvx-list">{STEPS.map((s) => <li key={s.title}><b>{s.title}.</b> {s.body}</li>)}</ol>
      </details>
      <details className="pvx-more">
        <summary>What stays public</summary>
        <div className="pv-two">
          <div className="pv-card"><h3>Hidden</h3><ul>{HIDDEN.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div className="pv-card"><h3>Still public</h3><ul>{VISIBLE.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div>
        <ul className="pv-habits">{HABITS.map((x) => <li key={x}>{x}</li>)}</ul>
      </details>
      <details className="pvx-more">
        <summary>Fees</summary>
        <PrivateFundingCalc />
      </details>

      <p className="pvx-foot">Powered by Nimbus, built by Umbra. HYPE only, pool capped at $250,000, addresses are screened. HYLQ holds no funds and no keys. <a href="https://docs.umbraprivacy.com/protocol" target="_blank" rel="noreferrer">Docs</a> · <a href="/terminal/perps">Back to Perps</a></p>
      </div>
    </div>
  );
}
