/**
 * One description of the open read API, used three ways: the OpenAPI document that apps and
 * GPT-style actions import, the tool list of the MCP endpoint that agents and models call, and
 * the text for people on the API page. Keep the three in step by changing them here.
 */
export const API_ORIGIN = "https://hylq.fi";
export const API_BASE = `${API_ORIGIN}/api/terminal`;
export const MCP_URL = `${API_ORIGIN}/api/mcp`;
export const API_VERSION = "1.1.0";

export const HYPE_USDC_POOL = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc";

export const SERVER_INSTRUCTIONS =
  "HYLQ serves live data for Uniswap v4 and v3 liquidity pools on Elysium (chain ID 99901, gas token HYPE), indexed from the chain. " +
  "Everything here is read-only: no tool can move funds or sign anything. " +
  "Addresses are lowercase 0x strings; the native token HYPE is the zero address. A v4 pool id is 32 bytes, a v3 pool id is the pool's address. " +
  "USD figures are estimates from on-chain prices. `tvlRefUsd` counts only the USDC, HYPE and WHYPE in a pool and is what lists are ranked by. " +
  "`fee` is in hundredths of a basis point (3000 means 0.3%). Token amounts are decimal strings in the token's smallest unit unless a field says otherwise. " +
  "Call get_status first when freshness matters: it says how many seconds the data is behind the chain.";

type Schema = Record<string, unknown>;
export interface ToolSpec {
  /** Tool name for agents and operationId for OpenAPI. */
  name: string;
  title: string;
  description: string;
  /** Path under /api/terminal; `{poolId}` is filled from the argument of that name. */
  path: string;
  /** Query or path parameters, as JSON Schema properties. */
  params: Record<string, Schema>;
  required: string[];
}

const address = { type: "string", pattern: "^0x[0-9a-fA-F]{40}$" };
const sort = { type: "string", enum: ["tvl", "volume", "new", "trending"], default: "tvl" };

export const TOOLS: ToolSpec[] = [
  {
    name: "get_status", title: "Chain and index status",
    description: "The newest indexed block, how many seconds the data is behind the chain, and chain-wide totals: pool and token counts, liquidity, 24 hour volume, fees and swaps, and the HYPE price in USD.",
    path: "/status", params: {}, required: [],
  },
  {
    name: "list_pools", title: "List pools",
    description: "Uniswap v4 and v3 pools on Elysium, ranked. Use `q` to search by token symbol, token address or pool id, and `token` to list only pools that hold one token. Each row has both tokens, fee, liquidity in USD, and 24 hour volume, fees and swap count.",
    path: "/pools",
    params: {
      sort: { ...sort, description: "tvl = most liquidity, volume = most 24 hour volume, new = newest, trending = most swaps in 24 hours." },
      protocol: { type: "string", enum: ["v4", "v3"], description: "Leave out for both." },
      q: { type: "string", description: "A pool id, a token address, or the start of a token symbol." },
      token: { ...address, description: "Only pools that hold this token." },
      page: { type: "integer", minimum: 1, maximum: 400, default: 1 },
      pageSize: { type: "integer", minimum: 1, maximum: 100, default: 25 },
    },
    required: [],
  },
  {
    name: "get_pool", title: "Get one pool",
    description: "One pool in full: tokens, fee, hook, current tick and price, liquidity, token holdings, USD prices, 24 hour activity, 7 days of hourly activity, recent swaps and liquidity changes, and the liquidity at each tick.",
    path: "/pools/{poolId}",
    params: { poolId: { type: "string", pattern: "^0x([0-9a-fA-F]{64}|[0-9a-fA-F]{40})$", description: "A v4 pool id (32 bytes) or a v3 pool address." } },
    required: ["poolId"],
  },
  {
    name: "list_tokens", title: "List tokens",
    description: "Tokens traded on Elysium with their on-chain USD price, number of pools, liquidity and 24 hour volume.",
    path: "/tokens",
    params: {
      sort: { ...sort },
      page: { type: "integer", minimum: 1, default: 1 },
      pageSize: { type: "integer", minimum: 1, maximum: 100, default: 25 },
    },
    required: [],
  },
  {
    name: "get_positions", title: "Liquidity positions of a wallet",
    description: "The Uniswap v4 and v3 liquidity positions a wallet holds on Elysium: pool, price range, whether it is in range, token holdings and uncollected fees.",
    path: "/positions",
    params: { owner: { ...address, description: "The wallet address to look up." } },
    required: ["owner"],
  },
  {
    name: "list_vaults", title: "List HYLQ vaults",
    description: "Every HYLQ vault (auto-compounding full-range positions on Uniswap v4 pools) with its pool, tokens, share supply, holdings and protocol fee, read from the chain.",
    path: "/vaults", params: {}, required: [],
  },
  {
    name: "quote_swap", title: "Quote a swap",
    description: "What a swap would return right now, asked from Uniswap's own Quoter for that pool, so pool and hook fees are included. It does not include the 0.25% fee the HYLQ Terminal adds to swaps made through it. A quote only: nothing is traded.",
    path: "/quote",
    params: {
      pool: { type: "string", pattern: "^0x([0-9a-fA-F]{64}|[0-9a-fA-F]{40})$", description: "Pool id." },
      zeroForOne: { type: "string", enum: ["1", "0"], description: "1 pays token0 and receives token1; 0 pays token1 and receives token0." },
      amount: { type: "string", pattern: "^[0-9]{1,39}$", description: "Amount paid in, as an integer in the token's smallest unit (for an 18-decimal token, 1 token is 1000000000000000000)." },
    },
    required: ["pool", "zeroForOne", "amount"],
  },
];

const token = {
  type: "object",
  properties: { address: { type: "string" }, symbol: { type: "string" }, name: { type: "string" }, decimals: { type: "integer" } },
};
const poolRow = {
  type: "object",
  properties: {
    poolId: { type: "string" }, protocol: { type: "string", enum: ["v4", "v3"] },
    fee: { type: "integer", description: "Hundredths of a basis point; 3000 is 0.3%." },
    tickSpacing: { type: "integer" }, hooks: { type: "string", description: "Hook contract; the zero address when the pool has none." },
    token0: token, token1: token, createdAt: { type: "string", format: "date-time" }, tick: { type: "integer" },
    tvlRefUsd: { type: "number", description: "USD value of the USDC, HYPE and WHYPE in the pool." },
    tvlUsd: { type: "number", description: "USD value of both tokens when both have a price." },
    volumeUsd24h: { type: "number" }, feesUsd24h: { type: "number" }, swaps24h: { type: "integer" },
  },
  additionalProperties: true,
};
const answers: Record<string, Schema> = {
  get_status: { type: "object", properties: { ok: { type: "boolean" }, status: { type: "object", additionalProperties: true }, overview: { type: ["object", "null"], additionalProperties: true } } },
  list_pools: { type: "object", properties: { ok: { type: "boolean" }, rows: { type: "array", items: poolRow }, hasMore: { type: "boolean" } } },
  get_pool: { type: "object", properties: { ok: { type: "boolean" }, pool: poolRow } },
  list_tokens: { type: "object", properties: { ok: { type: "boolean" }, rows: { type: "array", items: { ...token, additionalProperties: true } }, hasMore: { type: "boolean" } } },
  get_positions: { type: "object", properties: { ok: { type: "boolean" }, positions: { type: "array", items: { type: "object", additionalProperties: true } } }, additionalProperties: true },
  list_vaults: { type: "object", properties: { ok: { type: "boolean" }, vaults: { type: "array", items: { type: "object", additionalProperties: true } } } },
  quote_swap: { type: "object", properties: { ok: { type: "boolean" }, amountOut: { type: "string", description: "Amount received, in the smallest unit of the token bought." } } },
};

/** The OpenAPI 3.1 document for the read API. */
export function openApiDocument() {
  const paths: Record<string, unknown> = {};
  for (const t of TOOLS) {
    const parameters = Object.entries(t.params).map(([name, s]) => {
      const { description, ...schema } = s as { description?: string };
      return { name, in: t.path.includes(`{${name}}`) ? "path" : "query", required: t.required.includes(name), ...(description ? { description } : {}), schema };
    });
    paths[`/api/terminal${t.path}`] = {
      get: {
        operationId: t.name, summary: t.title, description: t.description, parameters,
        responses: {
          "200": { description: "The answer.", content: { "application/json": { schema: answers[t.name] } } },
          "400": { description: "The request is wrong; `error` says why." },
          "404": { description: "Nothing with that id." },
          "503": { description: "The database or the chain cannot be reached right now." },
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "HYLQ Terminal API", version: API_VERSION,
      description: "Live data for Uniswap v4 and v3 liquidity pools on Elysium (chain ID 99901), indexed from the chain. Read-only, open to everyone, no key. " + SERVER_INSTRUCTIONS,
    },
    servers: [{ url: API_ORIGIN }],
    externalDocs: { description: "API reference for people", url: `${API_ORIGIN}/terminal/api` },
    paths,
  };
}
