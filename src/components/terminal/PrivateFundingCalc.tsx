"use client";
import { useState } from "react";

const WITHDRAW_FEE = 0.003; // Nimbus protocol fee on a withdrawal, from its fees page
const money = (v: number) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** What reaches the trading account after Nimbus's withdrawal fee, and what that margin controls at a chosen leverage. */
export function PrivateFundingCalc() {
  const [amount, setAmount] = useState("1000");
  const [lev, setLev] = useState(5);
  const a = Math.max(0, Number(amount.replace(/,/g, "")) || 0);
  const fee = a * WITHDRAW_FEE, arrives = a - fee;
  return (
    <div className="pv-calc">
      <div className="pv-in">
        <label><span>Withdraw from Nimbus <i>dollars</i></span><input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} aria-label="Amount to withdraw from Nimbus, in dollars" /></label>
        <label><span>Leverage <i>{lev}x</i></span><input type="range" min={1} max={40} step={1} value={lev} onChange={(e) => setLev(Number(e.target.value))} aria-label="Leverage" /></label>
      </div>
      <dl className="pv-out">
        <div><dt>Deposit into Nimbus</dt><dd>Free</dd></div>
        <div><dt>Nimbus withdrawal fee, 0.30%</dt><dd>{money(fee)}</dd></div>
        <div><dt>Reaches the trading account</dt><dd><b>{money(arrives)}</b></dd></div>
        <div><dt>Position that margin controls at {lev}x</dt><dd>{money(arrives * lev)}</dd></div>
      </dl>
      <p className="pv-foot">Nimbus also charges a small fixed relayer fee for sending the transaction. It does not grow with the amount and is taken from the balance left in the pool.</p>
    </div>
  );
}
