export const metadata = { title: "HYLQ Terminal — API" };

import { API_BASE as BASE, HYPE_USDC_POOL, MCP_URL, TOOLS } from "@/lib/terminal/api-spec";

const OPENAPI_URL = `${BASE}/openapi.json`;

type Param = [name: string, values: string, note: string];
interface Endpoint { path: string; what: string; cache: string; params: Param[]; example: string; sample: string }

const ENDPOINTS: Endpoint[] = [
  {
    path: "/status",
    what: "The newest indexed block, how far behind the chain it is, and the totals for the whole chain.",
    cache: "5 s",
    params: [],
    example: "/status",
    sample: `{
  "ok": true,
  "status": { "ready": true, "block": 29349362, "blockTime": "2026-12-22T11:06:59.000Z", "lagSeconds": 17, "statsReady": true },
  "overview": { "pools": 297311, "tokens": 289246, "tvlRefUsd": 5205918.9, "volumeUsd24h": 3829101.3, "feesUsd24h": 8605.1, "swaps24h": 63558, "hypeUsd": 66.03 }
}`,
  },
  {
    path: "/pools",
    what: "Uniswap v4 and v3 pools, ranked.",
    cache: "15 s",
    params: [
      ["sort", "tvl · volume · new · trending", "Default tvl. Trending is most swaps in 24 hours."],
      ["protocol", "v4 · v3", "Leave out for both."],
      ["q", "text", "A pool id, a token address, or the start of a token symbol."],
      ["token", "0x address", "Only pools that hold this token."],
      ["page", "1 to 400", "Default 1."],
      ["pageSize", "1 to 100", "Default 25."],
    ],
    example: "/pools?sort=volume&protocol=v4&pageSize=10",
    sample: `{
  "ok": true,
  "rows": [{
    "poolId": "0xd816…0e7b", "protocol": "v4", "fee": 100, "tickSpacing": 1, "hooks": "0x0000…0000",
    "token0": { "address": "0x…", "symbol": "…", "name": "…", "decimals": 18 },
    "token1": { "address": "0x…", "symbol": "…", "name": "…", "decimals": 6 },
    "createdAt": "2026-11-09T20:21:36.000Z", "tick": -282,
    "tvlRefUsd": 1849069.6, "tvlUsd": 3946589.4, "volumeUsd24h": 9974.7, "feesUsd24h": 0.99, "swaps24h": 53
  }],
  "hasMore": true
}`,
  },
  {
    path: "/pools/{poolId}",
    what: "One pool in full: state, 7 days of hourly activity, recent events and the liquidity at each tick. For a v3 pool the id is the pool address.",
    cache: "10 s",
    params: [],
    example: "/pools/0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc",
    sample: `{
  "ok": true,
  "pool": {
    "poolId": "0xb303…65cc", "protocol": "v4", "fee": 3000, "tickSpacing": 60, "hooks": "0x0000…0000",
    "token0": { "address": "0x0000…0000", "symbol": "HYPE", "name": "HYPE", "decimals": 18 },
    "token1": { "address": "0xb47c…0b65", "symbol": "USDC", "name": "USDC", "decimals": 6 },
    "tick": -234421, "sqrtPriceX96": "643817477971541914323574", "liquidity": "198857186197255015",
    "tvl0": "1098562487076518925387", "tvl1": "58894130654", "price0Usd": 66.03, "price1Usd": 1,
    "tvlRefUsd": 131435.5, "tvlUsd": 131435.5, "volumeUsd24h": 181988.1, "feesUsd24h": 543.3, "swaps24h": 20585,
    "createdBlock": 2213865, "createdTx": "0x5e0d…c937",
    "hours":  [{ "hour": "…", "swaps": 0, "volume0": "…", "volume1": "…", "closeTick": 0 }],
    "events": [{ "kind": "swap", "blockNumber": 0, "time": "…", "txHash": "0x…", "sender": "0x…", "amount0": "…", "amount1": "…" }],
    "ticks":  [{ "tick": 0, "net": "…" }],
    "ticksTruncated": false
  }
}`,
  },
  {
    path: "/tokens",
    what: "Tokens with their on-chain price, pool count and 24 hour activity.",
    cache: "30 s",
    params: [
      ["sort", "tvl · volume · new · trending", "Default tvl."],
      ["page", "number", "Default 1."],
      ["pageSize", "1 to 100", "Default 25."],
    ],
    example: "/tokens?sort=trending&pageSize=10",
    sample: `{
  "ok": true,
  "rows": [{
    "address": "0x0000000000000000000000000000000000000000", "symbol": "HYPE", "name": "HYPE", "decimals": 18,
    "priceUsd": 66.03, "pools": 276189, "tvlRefUsd": 3248975.2, "volumeUsd24h": 2348710.7, "swaps24h": 0
  }],
  "hasMore": true
}`,
  },
  {
    path: "/positions",
    what: "The liquidity positions a wallet holds on Uniswap v4 and v3, with range, holdings and uncollected fees.",
    cache: "none",
    params: [["owner", "0x address", "Required. The wallet to look up."]],
    example: "/positions?owner=0x…",
    sample: `{ "ok": true, "positions": [ … ], "closed": 0, "truncated": false, "feesLive": true, "indexedTo": 29349362 }`,
  },
  {
    path: "/vaults",
    what: "Every HYLQ vault with its pool, share supply and holdings, read from the chain.",
    cache: "30 s",
    params: [],
    example: "/vaults",
    sample: `{
  "ok": true,
  "vaults": [{
    "address": "0xe944…9ec9", "name": "…", "symbol": "…", "poolId": "0xb303…65cc", "hooks": "0x0000…0000",
    "token0": { … }, "token1": { … }, "fee": 3000, "tickSpacing": 60, "tickLower": -887220, "tickUpper": 887220,
    "feeBps": 1000, "feeRecipient": "0x3b4f…BD85", "totalSupply": "0", "amount0": 0, "amount1": 0
  }]
}`,
  },
  {
    path: "/quote",
    what: "What a swap returns right now, asked from Uniswap's own Quoter for that pool, so hook fees are included. It does not include the 0.25% Terminal swap fee.",
    cache: "none",
    params: [
      ["pool", "pool id", "Required."],
      ["zeroForOne", "1 · 0", "Required. 1 pays token0 and receives token1, 0 the other way."],
      ["amount", "integer", "Required. Amount paid in, in the token's smallest unit."],
    ],
    example: "/quote?pool=0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc&zeroForOne=1&amount=1000000000000000000",
    sample: `{ "ok": true, "amountOut": "65833691" }`,
  },
  {
    path: "/logo/{tokenAddress}",
    what: "The token's logo as a 96 px WebP image, taken from the address the token contract itself publishes. Answers 204 when the token has none.",
    cache: "1 year",
    params: [],
    example: "/logo/0x21b49410d4d57b2dd4bac12742566946d4bbda08",
    sample: "image/webp",
  },
];

const CONTRACTS: [string, string][] = [
  ["Chain", "Elysium, chain ID 99901, gas token HYPE"],
  ["Uniswap v4 PoolManager", "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1"],
  ["Uniswap v4 PositionManager", "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518"],
  ["Uniswap v4 StateView", "0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE"],
  ["Universal Router", "0xa13f7611115752deb2b13813bdde16a5073e4b45"],
  ["Permit2", "0x000000000022D473030F116dDEE9F6B43aC78BA3"],
  ["HYLQ vault factory", "0xef49c91e17b5590513131f27cb130ef42c5ed7fc"],
  ["$HYLQ", "0x21b49410d4d57b2dd4bac12742566946d4bbda08"],
];

export default function ApiPage() {
  return (
    <article className="t-prose t-api">
      <h1 className="t-h1">API</h1>
      <p className="t-lead">The data behind the Terminal, as JSON. Open to everyone, no key.</p>

      <h2>Basics</h2>
      <p>Every endpoint is a GET under <code>{BASE}</code> and answers JSON with an <code>ok</code> field. Browsers on any site may call it. Addresses are lowercase. Amounts in a token&apos;s smallest unit, liquidity and prices in Q96 come as decimal strings, because they do not fit a JavaScript number. Dollar figures are plain numbers.</p>
      <p>Answers are cached for the time shown on each endpoint, so asking more often returns the same data. When the database or the chain cannot be reached the answer is status 503 with <code>{`{ "ok": false }`}</code>. A request that is wrong gets 400 or 404 with an <code>error</code> text.</p>
      <pre className="t-code">{`const res = await fetch("${BASE}/pools?sort=volume&pageSize=5");
const { rows } = await res.json();
for (const p of rows) console.log(p.token0.symbol, p.token1.symbol, p.volumeUsd24h);`}</pre>

      <h2>Use it from anywhere</h2>
      <p>The same data is reachable four ways, so a website, a mobile app, a script in a terminal, an agent or an AI model can all use it.</p>
      <div className="t-table-wrap">
        <table className="t-table">
          <thead><tr><th>For</th><th>Address</th><th>What it is</th></tr></thead>
          <tbody>
            <tr><td>Apps, websites, scripts</td><td><code>{BASE}</code></td><td className="t-ep-note">Plain JSON over HTTPS. Works with fetch, curl, Python, anything.</td></tr>
            <tr><td>Agents and AI models</td><td><code>{MCP_URL}</code></td><td className="t-ep-note">A Model Context Protocol server. The model calls the data as tools.</td></tr>
            <tr><td>GPT actions, client generators</td><td><code>{OPENAPI_URL}</code></td><td className="t-ep-note">The API described as OpenAPI 3.1.</td></tr>
            <tr><td>Models reading the site</td><td><code>https://hylq.fi/llms.txt</code></td><td className="t-ep-note">A short plain-text guide to all of the above.</td></tr>
          </tbody>
        </table>
      </div>

      <h3>Terminal</h3>
      <pre className="t-code">{`curl -s "${BASE}/pools?sort=volume&pageSize=5"`}</pre>

      <h3>Python</h3>
      <pre className="t-code">{`import json, urllib.request

with urllib.request.urlopen("${BASE}/tokens?sort=volume&pageSize=5") as res:
    for t in json.load(res)["rows"]:
        print(t["symbol"], t["priceUsd"], t["volumeUsd24h"])`}</pre>

      <h3>Claude, ChatGPT and other AI apps</h3>
      <p>Add a custom connector (some apps call it a remote MCP server) and give it the address <code>{MCP_URL}</code>. It needs no sign-in. After that you can ask in plain words, for example &quot;which Elysium pools had the most volume today?&quot;, and the model fetches the answer from HYLQ. For a custom GPT, create an action and import <code>{OPENAPI_URL}</code>.</p>

      <h3>Agents and code</h3>
      <p>Any MCP client can connect over Streamable HTTP. To check the server by hand:</p>
      <pre className="t-code">{`curl -s ${MCP_URL} \\
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"quote_swap","arguments":{"pool":"${HYPE_USDC_POOL}","zeroForOne":"1","amount":"1000000000000000000"}}}'`}</pre>
      <div className="t-table-wrap">
        <table className="t-table">
          <thead><tr><th>Tool</th><th>What it does</th></tr></thead>
          <tbody>{TOOLS.map((t) => <tr key={t.name}><td><code>{t.name}</code></td><td className="t-ep-note">{t.description}</td></tr>)}</tbody>
        </table>
      </div>
      <p>Every tool only reads. Nothing here can move funds or sign for a wallet. The server answers up to 120 requests a minute per caller, and supports protocol versions 2025-03-26 through 2026-07-28.</p>

      <h2>Endpoints</h2>
      {ENDPOINTS.map((e) => (
        <section key={e.path} className="t-ep">
          <div className="t-ep-head"><span className="t-ep-get">GET</span><code>{e.path}</code><span className="t-ep-cache">cache {e.cache}</span></div>
          <p>{e.what}</p>
          {e.params.length > 0 && (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead><tr><th>Parameter</th><th>Values</th><th>Meaning</th></tr></thead>
                <tbody>{e.params.map(([n, v, note]) => <tr key={n}><td><code>{n}</code></td><td>{v}</td><td className="t-ep-note">{note}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <div className="t-ep-label">Example</div>
          <pre className="t-code">{BASE + e.example}</pre>
          <div className="t-ep-label">Answer</div>
          <pre className="t-code">{e.sample}</pre>
        </section>
      ))}

      <h2>Field notes</h2>
      <p><code>tvlRefUsd</code> counts only the USDC, HYPE and WHYPE in a pool and is what lists are ranked by. <code>tvlUsd</code> also counts the other token when it has a price. <code>fee</code> is in hundredths of a basis point, so 3000 is 0.3%. A pool whose fee is set by its hook reports the dynamic-fee flag instead, and its <code>feesUsd24h</code> can be 0. The <a href="/terminal/methodology">Methodology</a> page explains how each number is worked out.</p>

      <h2>Contracts</h2>
      <p>For reading the chain directly or building transactions yourself.</p>
      <div className="t-table-wrap">
        <table className="t-table">
          <tbody>{CONTRACTS.map(([k, v]) => <tr key={k}><td>{k}</td><td><code>{v}</code></td></tr>)}</tbody>
        </table>
      </div>
    </article>
  );
}
