import { NimbusFunding } from "@/components/terminal/NimbusFunding";
import { PrivateFundingCalc } from "@/components/terminal/PrivateFundingCalc";

export const metadata = { title: "Private trading account · HYLQ Terminal" };

const STEPS: { title: string; body: string; where: string }[] = [
  { title: "Make a new account", where: "In your wallet", body: "Add a fresh account in the wallet you already use. It has no history, so nothing ties it to you yet. Do not send to it from your main account." },
  { title: "Deposit into Nimbus", where: "From your main account", body: "Below on this page, or in the Nimbus app, register and deposit the token you will trade with into the pool on Elysium. This deposit is public: anyone can see your main account put that amount in." },
  { title: "Withdraw to the new account", where: "From your Nimbus balance", body: "Withdraw to the new account's address. A relayer sends it, so your main account does not appear. Use a different amount from your deposit, and let some time pass first." },
  { title: "Trade from the new account", where: "On HYLQ Perps", body: "Connect the new account here and trade. The positions are visible on Hyperliquid under that account, with no on-chain path back to your main one." },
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
    <>
      <div className="t-head"><h1>Private trading account <span className="t-badge">Preview</span></h1></div>
      <p className="t-lede">Perps on Hyperliquid are public per account: anyone who knows your wallet can read your positions and your liquidation price. This flow breaks the link instead. You trade from a separate account that was paid for through Nimbus, the shielded pool on Elysium, so nothing on chain connects it to you. HYLQ never holds your funds at any step.</p>

      <section className="t-section">
        <div className="t-section-head"><h2>Four steps</h2><span className="t-dim">Your wallet signs each one</span></div>
        <ol className="pv-steps">
          {STEPS.map((s, i) => (
            <li key={s.title}><span className="pv-n">{i + 1}</span><em>{s.where}</em><b>{s.title}</b><p>{s.body}</p></li>
          ))}
        </ol>
        <div className="pv-flow" role="img" aria-label="Main account deposits into Nimbus; Nimbus pays the trading account; the trading account trades on Hyperliquid. Only the middle is hidden.">
          <span className="pv-node">Main account</span><i className="pv-arrow pub">public deposit</i>
          <span className="pv-node pool">Nimbus pool</span><i className="pv-arrow pub">public withdrawal</i>
          <span className="pv-node">Trading account</span><i className="pv-arrow">orders</i>
          <span className="pv-node">Hyperliquid</span>
        </div>
      </section>

      <section className="t-section">
        <div className="t-section-head"><h2>What it hides, and what it does not</h2></div>
        <div className="pv-two">
          <div className="pv-card"><h3>Hidden</h3><ul>{HIDDEN.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div className="pv-card"><h3>Still public</h3><ul>{VISIBLE.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div>
      </section>

      <section className="t-section">
        <div className="t-section-head"><h2>Do steps 2 and 3 here</h2><span className="t-dim">Elysium mainnet · HYPE · early SDK</span></div>
        <NimbusFunding />
      </section>

      <section className="t-section">
        <div className="t-section-head"><h2>What it costs</h2><span className="t-dim">Nimbus fees, paid by you to Nimbus</span></div>
        <PrivateFundingCalc />
      </section>

      <section className="t-section">
        <div className="t-section-head"><h2>Habits that keep the link broken</h2></div>
        <ul className="pv-habits">{HABITS.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="t-foot">Nimbus is built by Umbra and runs on Solana and Elysium; its app is at <a href="https://app.umbraprivacy.com" target="_blank" rel="noreferrer">app.umbraprivacy.com</a>. Every public address in a Nimbus transaction is screened for sanctions and blocklists, and its relayer handles only tokens liquid enough to swap to HYPE for gas. The pool is capped at $250,000 in total for now. Fees and behaviour here follow <a href="https://docs.umbraprivacy.com/protocol" target="_blank" rel="noreferrer">its documentation</a>; HYLQ does not operate the pool. <a href="/terminal/perps">Back to Perps</a></p>
      </section>
    </>
  );
}
