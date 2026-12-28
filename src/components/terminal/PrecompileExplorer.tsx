"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GROUPS, hexAt, READS, type ReadAnswer, type ReadSpec } from "@/lib/terminal/precompiles";

type Row = { state: "idle" | "busy" | "ok" | "no"; res?: ReadAnswer; at?: number };

async function fetchRead(spec: ReadSpec, args: string[]): Promise<ReadAnswer> {
  const q = new URLSearchParams({ id: spec.id });
  for (const a of args) q.append("a", a);
  const r = await fetch(`/api/terminal/lab/read?${q}`, { cache: "no-store" });
  return (await r.json()) as ReadAnswer;
}
const full = (n: number) => "0x" + n.toString(16).padStart(40, "0");

/** Every EL1Read and EL1Write view on Elysium testnet, read live, with editable inputs. Read only. */
export function PrecompileExplorer() {
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [args, setArgs] = useState<Record<string, string[]>>(() => Object.fromEntries(READS.map((r) => [r.id, r.inputs.map((i) => i.def)])));
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [running, setRunning] = useState(false);
  const argsRef = useRef(args);
  argsRef.current = args;
  const stop = useRef(false);

  const read = useCallback(async (spec: ReadSpec) => {
    setRows((p) => ({ ...p, [spec.id]: { ...p[spec.id], state: "busy" } }));
    try {
      const res = await fetchRead(spec, argsRef.current[spec.id]);
      setRows((p) => ({ ...p, [spec.id]: { state: res.ok ? "ok" : "no", res, at: Date.now() } }));
    } catch {
      setRows((p) => ({ ...p, [spec.id]: { state: "no", res: { ok: false, answer: "the page could not reach its server", fields: null, gas: null, ms: 0, to: full(spec.at), data: "0x", used: [] }, at: Date.now() } }));
    }
  }, []);

  /** Two at a time with a short pause: the public testnet node refuses bursts. */
  const readAll = useCallback(async (list: ReadSpec[]) => {
    setRunning(true);
    stop.current = false;
    let next = 0;
    await Promise.all([0, 1].map(async () => {
      while (next < list.length && !stop.current) {
        const spec = list[next++];
        await read(spec);
        await new Promise((r) => setTimeout(r, 160));
      }
    }));
    setRunning(false);
  }, [read]);

  useEffect(() => { void readAll(READS); return () => { stop.current = true; }; }, [readAll]);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? READS.filter((r) => `${r.fn} ${hexAt(r.at)} ${r.use} ${r.sol}`.toLowerCase().includes(f)) : READS;
  }, [filter]);
  const done = READS.filter((r) => rows[r.id]?.state === "ok" || rows[r.id]?.state === "no").length;
  const answering = READS.filter((r) => rows[r.id]?.state === "ok").length;
  const gasTotal = READS.reduce((s, r) => s + (rows[r.id]?.res?.gas ?? 0), 0);
  const slow = Math.max(0, ...READS.map((r) => rows[r.id]?.res?.ms ?? 0));

  return (
    <div className="px">
      <div className="px-bar">
        <div className="px-stat"><b>{answering} of {READS.length}</b><span>{done < READS.length ? `answering, ${READS.length - done} still to read` : "reads answering"}</span></div>
        <div className="px-stat"><b>{gasTotal ? gasTotal.toLocaleString("en-US") : "–"}</b><span>gas for all metered reads</span></div>
        <div className="px-stat"><b>{slow ? `${slow.toLocaleString("en-US")} ms` : "–"}</b><span>slowest answer from the node</span></div>
        <div className="px-tools">
          <input className="px-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter: markPx, 0x8f0, funding, hedge" aria-label="Filter reads" />
          <button type="button" className="t-btn" disabled={running} onClick={() => void readAll(shown)}>{running ? "Reading…" : "Read all"}</button>
        </div>
      </div>

      {GROUPS.map((g) => {
        const list = shown.filter((r) => r.group === g.id);
        if (!list.length) return null;
        return (
          <section className="px-group" key={g.id}>
            <div className="px-ghead"><h3>{g.title}</h3><span>{list.length} {list.length === 1 ? "read" : "reads"}</span></div>
            <p className="px-lead">{g.lead}</p>
            <div className="px-list" role="list">
              {list.map((spec) => {
                const row = rows[spec.id] ?? { state: "idle" as const };
                const isOpen = open === spec.id;
                const a = args[spec.id];
                return (
                  <div className={`px-row${isOpen ? " open" : ""}`} role="listitem" key={spec.id}>
                    <button type="button" className="px-main" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : spec.id)}>
                      <code className="px-addr">{hexAt(spec.at)}</code>
                      <span className="px-fn"><b>{spec.fn}</b><i>{spec.inputs.length ? spec.inputs.map((inp, i) => `${inp.label} ${short(row.res?.used?.[i] ?? a[i])}`).join(" · ") : "no inputs"}</i></span>
                      <span className={`px-dot ${row.state}`}>{row.state === "ok" ? "Answering" : row.state === "no" ? "Refused" : row.state === "busy" ? "Reading" : "Waiting"}</span>
                      <span className="px-ans">{row.res?.answer ?? "…"}</span>
                      <span className="px-gas">{row.res?.gas ? row.res.gas.toLocaleString("en-US") : "–"}<i>gas</i></span>
                    </button>
                    {isOpen && (
                      <div className="px-detail">
                        <p className="px-use"><b>In HYLQ</b> {spec.use}</p>
                        {spec.inputs.length > 0 && (
                          <form className="px-form" onSubmit={(e) => { e.preventDefault(); void read(spec); }}>
                            {spec.inputs.map((inp, i) => (
                              <label key={inp.name}><span>{inp.label} <i>{inp.type}</i></span>
                                <input value={a[i]} spellCheck={false} onChange={(e) => setArgs((p) => ({ ...p, [spec.id]: p[spec.id].map((v, k) => (k === i ? e.target.value : v)) }))} />
                              </label>
                            ))}
                            <button type="submit" className="t-btn" disabled={row.state === "busy"}>Read</button>
                            <button type="button" className="t-btn ghost" onClick={() => setArgs((p) => ({ ...p, [spec.id]: spec.inputs.map((x) => x.def) }))}>Reset</button>
                          </form>
                        )}
                        {spec.inputs.length === 0 && <button type="button" className="t-btn" disabled={row.state === "busy"} onClick={() => void read(spec)}>Read again</button>}
                        <dl className="px-kv">
                          <dt>Solidity</dt><dd><code>{spec.sol}</code></dd>
                          <dt>Call</dt><dd><code>{spec.selector ? "selector + ABI input" : "raw ABI input, no selector"} → {full(spec.at)}</code></dd>
                          {row.res && <><dt>Calldata</dt><dd><code className="px-wrap">{row.res.data === "0x" ? "0x (empty)" : row.res.data}</code></dd></>}
                          <dt>Answer type</dt><dd><code className="px-wrap">{spec.out}</code></dd>
                          {row.res && <><dt>Node reply</dt><dd>{row.res.ms.toLocaleString("en-US")} ms{row.res.gas ? ` · ${row.res.gas.toLocaleString("en-US")} gas for a contract, quoted by readCost` : ""}</dd></>}
                        </dl>
                        {row.res?.fields != null && <pre className="px-json">{JSON.stringify(row.res.fields, null, 2)}</pre>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {shown.length === 0 && <p className="t-empty">No read matches “{filter}”.</p>}
    </div>
  );
}
const short = (v: string | undefined) => (!v ? "" : v.length > 14 && v.startsWith("0x") ? `${v.slice(0, 6)}…${v.slice(-4)}` : v.length > 14 ? Number(v).toLocaleString("en-US") : /^\d{5,}$/.test(v) ? Number(v).toLocaleString("en-US") : v);

type Dry = {
  ok: boolean; error?: string; coin?: string; mark?: number; limit?: number; size?: number; notional?: number; side?: string; coreHeight?: string; ageMs?: number;
  emitter?: string; coreAccount?: string | null; agentNumber?: number | null; payload?: string; payloadBytes?: number; intentId?: string | null; cloid?: string | null;
  verdict?: "accepted" | "refused"; verdictDetail?: string; steps?: { name: string; to: string; note: string }[];
};
const MARKETS = [{ perp: 3, coin: "BTC" }, { perp: 4, coin: "ETH" }, { perp: 0, coin: "SOL" }, { perp: 135, coin: "HYPE" }];

/** Builds a limit order the way a contract would and asks the lane what it would answer. Nothing is sent. */
export function OrderDryRun({ emitter }: { emitter: string }) {
  const [perp, setPerp] = useState(3);
  const [side, setSide] = useState<"buy" | "sell">("sell");
  const [usd, setUsd] = useState("100");
  const [away, setAway] = useState("5");
  const [lane, setLane] = useState<"canonical" | "attested">("canonical");
  const [from, setFrom] = useState(emitter);
  const [res, setRes] = useState<Dry | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async () => {
    setBusy(true);
    try {
      const q = new URLSearchParams({ perp: String(perp), side, usd, away, lane, emitter: from });
      setRes((await (await fetch(`/api/terminal/lab/order?${q}`, { cache: "no-store" })).json()) as Dry);
    } catch { setRes({ ok: false, error: "The page could not reach its server." }); }
    setBusy(false);
  }, [perp, side, usd, away, lane, from]);
  useEffect(() => { void run(); /* first load only */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const money = (v?: number) => (v === undefined ? "–" : "$" + v.toLocaleString("en-US", { maximumSignificantDigits: 7 }));
  return (
    <div className="px-dry">
      <form className="px-form" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <label><span>Market</span><select value={perp} onChange={(e) => setPerp(Number(e.target.value))}>{MARKETS.map((m) => <option key={m.perp} value={m.perp}>{m.coin} perp ({m.perp})</option>)}</select></label>
        <label><span>Side</span><select value={side} onChange={(e) => setSide(e.target.value as "buy" | "sell")}><option value="sell">Sell (a hedge short)</option><option value="buy">Buy</option></select></label>
        <label><span>Size <i>dollars</i></span><input value={usd} inputMode="decimal" onChange={(e) => setUsd(e.target.value)} /></label>
        <label><span>Away from mark <i>percent</i></span><input value={away} inputMode="decimal" onChange={(e) => setAway(e.target.value)} /></label>
        <label><span>Lane</span><select value={lane} onChange={(e) => setLane(e.target.value as "canonical" | "attested")}><option value="canonical">0x3333 canonical</option><option value="attested">0x3334 attested</option></select></label>
        <label className="wide"><span>Sending contract <i>address</i></span><input value={from} spellCheck={false} onChange={(e) => setFrom(e.target.value)} /></label>
        <button type="submit" className="t-btn" disabled={busy}>{busy ? "Simulating…" : "Simulate"}</button>
      </form>
      {res && !res.ok && <p className="px-refused">{res.error}</p>}
      {res?.ok && (
        <div className="px-dry-out">
          <div className="px-verdict">
            <span className={`px-dot ${res.verdict === "accepted" ? "ok" : "no"}`}>{res.verdict === "accepted" ? "Lane accepts" : "Lane refuses"}</span>
            <b>{res.side} {res.size?.toLocaleString("en-US", { maximumSignificantDigits: 8 })} {res.coin} at {money(res.limit)}</b>
            <span>worth {money(res.notional)} · mark {money(res.mark)} · {res.verdictDetail}</span>
          </div>
          <ol className="px-steps">{res.steps?.map((s, i) => <li key={i}><code>{s.to}</code><b>{s.name}</b><span>{s.note}</span></li>)}</ol>
          <dl className="px-kv">
            <dt>HyperCore account</dt><dd><code className="px-wrap">{res.coreAccount ?? "not linked: the contract must call setLink first"}</code>{res.coreAccount ? ` · agent number ${res.agentNumber}` : ""}</dd>
            <dt>Intent id</dt><dd><code className="px-wrap">{res.intentId ?? "unknown"}</code></dd>
            <dt>Client order id</dt><dd><code className="px-wrap">{res.cloid ?? "unknown"}</code> the id to pass to orderByCloid afterwards</dd>
            <dt>Action, {res.payloadBytes} bytes</dt><dd><code className="px-wrap">{res.payload}</code></dd>
          </dl>
        </div>
      )}
      <p className="t-foot">Price steps follow HyperCore: at most five significant digits and 6 minus the market&apos;s size decimals. The lane accepting an intent means its format and the contract&apos;s link are valid. Whether HyperCore then fills it depends on the account&apos;s margin and on its approval of the agent key, which this page does not test. Nothing here is signed or sent.</p>
    </div>
  );
}
