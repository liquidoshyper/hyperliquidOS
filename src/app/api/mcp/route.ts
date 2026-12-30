import { NextResponse } from "next/server";
import { API_VERSION, SERVER_INSTRUCTIONS, TOOLS } from "@/lib/terminal/api-spec";

export const dynamic = "force-dynamic";

/**
 * The read API as a Model Context Protocol server over Streamable HTTP, so agents and models can
 * call it as tools. Stateless: no sessions, no streams, every answer is one JSON body.
 *
 * It speaks both eras of the protocol. 2026-07-28 carries the version in each request's `_meta`
 * and starts with `server/discover`; 2025-03-26 to 2025-11-25 start with an `initialize` handshake.
 * Every tool is a read of /api/terminal, so nothing reachable from here can move funds.
 */
const MODERN = "2026-07-28";
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const SERVER_INFO = { name: "hylq-terminal", title: "HYLQ Terminal", version: API_VERSION };
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const SERVER_KEY = "io.modelcontextprotocol/serverInfo";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

type Json = Record<string, unknown>;
interface Rpc { jsonrpc?: string; id?: string | number | null; method?: unknown; params?: Json }

const toolList = TOOLS.map((t) => ({
  name: t.name, title: t.title, description: t.description,
  inputSchema: { type: "object", properties: t.params, required: t.required, additionalProperties: false },
  annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
}));

// A plain per-address limit so one caller cannot occupy the server. Kept in memory: one web instance serves the site.
const WINDOW_MS = 60_000, LIMIT = 120;
const seen = new Map<string, { start: number; n: number }>();
function allowed(req: Request): boolean {
  // X-Real-IP is written by the host; the first X-Forwarded-For entry is whatever the caller sent.
  const who = req.headers.get("x-real-ip") || "unknown";
  const now = Date.now();
  if (seen.size > 5000) for (const [k, v] of seen) if (now - v.start > WINDOW_MS) seen.delete(k);
  const e = seen.get(who);
  if (!e || now - e.start > WINDOW_MS) { seen.set(who, { start: now, n: 1 }); return true; }
  return ++e.n <= LIMIT;
}

/** Long lists inside a pool answer are cut for models; the full data stays on the HTTP endpoint. */
function trimPool(body: Json): Json {
  const pool = body.pool as Json | undefined;
  if (!pool) return body;
  const hours = Array.isArray(pool.hours) ? pool.hours : [];
  const events = Array.isArray(pool.events) ? pool.events : [];
  const ticks = Array.isArray(pool.ticks) ? pool.ticks : [];
  return {
    ...body,
    pool: { ...pool, hours: hours.slice(-24), events: events.slice(0, 15), ticks: undefined, tickCount: ticks.length },
    note: "hours holds the last 24 of 7 days, events the newest 15, and per-tick liquidity is left out. The full answer is at /api/terminal/pools/{poolId}.",
  };
}

async function callTool(req: Request, name: unknown, args: Json): Promise<{ result?: Json; invalid?: string }> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { invalid: `Unknown tool: ${String(name)}` };
  const fail = (text: string) => ({ result: { content: [{ type: "text", text }], isError: true } });
  for (const key of tool.required) if (args[key] === undefined || args[key] === null || args[key] === "") return fail(`Missing argument: ${key}`);
  let path = tool.path;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(args)) {
    if (!(key in tool.params) || value === undefined || value === null) continue;
    if (typeof value === "object") return fail(`Argument ${key} must be a single value.`);
    const text = String(value);
    if (text.length > 200) return fail(`Argument ${key} is too long.`);
    if (path.includes(`{${key}}`)) {
      if (!/^0x[0-9a-fA-F]+$/.test(text)) return fail(`Argument ${key} must be a 0x id.`);
      path = path.replace(`{${key}}`, text.toLowerCase());
    } else query.set(key, text);
  }
  // Ask this same server over loopback, so tools and the HTTP API can never disagree.
  const port = process.env.PORT || new URL(req.url).port || "3000";
  const qs = query.toString();
  let status = 0, body: Json;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/terminal${path}${qs ? `?${qs}` : ""}`, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
    status = res.status;
    body = (await res.json()) as Json;
  } catch {
    return fail("HYLQ data is not reachable right now. Try again shortly.");
  }
  if (status !== 200 || body.ok !== true) {
    const why = typeof body.error === "string" ? body.error : status === 503 ? "HYLQ data is not reachable right now. Try again shortly." : `The request failed (${status}).`;
    return fail(why);
  }
  if (tool.name === "get_pool") body = trimPool(body);
  return { result: { content: [{ type: "text", text: JSON.stringify(body) }], structuredContent: body, isError: false } };
}

const rpcError = (id: Rpc["id"], code: number, message: string, data?: Json) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data ? { data } : {}) } });
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { ...CORS, "Cache-Control": "no-store" } });

/** Answers one JSON-RPC message. `null` body means a notification that needs no answer. */
async function handle(req: Request, msg: Rpc): Promise<{ status: number; body: unknown | null }> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return { status: 400, body: rpcError(msg?.id, -32600, "Invalid request") };
  const { id, method } = msg;
  const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Json;
  if (id === undefined || id === null) return { status: 202, body: null };

  const meta = (params._meta && typeof params._meta === "object" ? params._meta : {}) as Json;
  const asked = meta[VERSION_KEY];
  const header = req.headers.get("mcp-protocol-version");
  const modern = typeof asked === "string" || method === "server/discover";

  if (modern) {
    if (typeof asked === "string" && header !== asked) return { status: 400, body: rpcError(id, -32020, "MCP-Protocol-Version header does not match the request's protocol version") };
    const named = req.headers.get("mcp-method");
    if (named !== null && named !== method) return { status: 400, body: rpcError(id, -32020, "Mcp-Method header does not match the request's method") };
    const sign = (result: Json) => ({ jsonrpc: "2.0", id, result: { resultType: "complete", ...result, _meta: { [SERVER_KEY]: SERVER_INFO } } });
    if (method === "server/discover")
      return { status: 200, body: sign({ supportedVersions: [MODERN, ...LEGACY], capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS, ttlMs: 3_600_000, cacheScope: "public" }) };
    if (asked !== MODERN) return { status: 400, body: rpcError(id, -32022, "Unsupported protocol version", { supported: [MODERN, ...LEGACY], requested: String(asked) }) };
    if (method === "tools/list") return { status: 200, body: sign({ tools: toolList, ttlMs: 3_600_000, cacheScope: "public" }) };
    if (method === "tools/call") {
      const toolName = req.headers.get("mcp-name");
      if (toolName !== null && toolName !== params.name) return { status: 400, body: rpcError(id, -32020, "Mcp-Name header does not match the tool name") };
      const out = await callTool(req, params.name, (params.arguments ?? {}) as Json);
      return out.invalid ? { status: 200, body: rpcError(id, -32602, out.invalid) } : { status: 200, body: sign(out.result!) };
    }
    return { status: 404, body: rpcError(id, -32601, "Method not found") };
  }

  if (method === "initialize") {
    const want = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    return { status: 200, body: { jsonrpc: "2.0", id, result: { protocolVersion: LEGACY.includes(want) ? want : LEGACY[0], capabilities: { tools: {} }, serverInfo: SERVER_INFO, instructions: SERVER_INSTRUCTIONS } } };
  }
  if (method === "ping") return { status: 200, body: { jsonrpc: "2.0", id, result: {} } };
  if (method === "tools/list") return { status: 200, body: { jsonrpc: "2.0", id, result: { tools: toolList } } };
  if (method === "tools/call") {
    const out = await callTool(req, params.name, (params.arguments ?? {}) as Json);
    return { status: 200, body: out.invalid ? rpcError(id, -32602, out.invalid) : { jsonrpc: "2.0", id, result: out.result } };
  }
  return { status: 200, body: rpcError(id, -32601, "Method not found") };
}

export async function POST(req: Request) {
  if (!allowed(req)) return NextResponse.json(rpcError(null, -32000, "Too many requests. Wait a minute."), { status: 429, headers: { ...CORS, "Retry-After": "60" } });
  let parsed: unknown;
  try {
    const text = await req.text();
    if (text.length > 100_000) return json(rpcError(null, -32600, "Request too large"), 413);
    parsed = JSON.parse(text);
  } catch {
    return json(rpcError(null, -32700, "Parse error"), 400);
  }
  // Batches exist only in 2025-03-26; answer them in the same shape.
  if (Array.isArray(parsed)) {
    if (parsed.length === 0 || parsed.length > 20) return json(rpcError(null, -32600, "Invalid request"), 400);
    const answers = [];
    for (const m of parsed) { const a = await handle(req, m as Rpc); if (a.body) answers.push(a.body); }
    return answers.length ? json(answers) : new NextResponse(null, { status: 202, headers: CORS });
  }
  const { status, body } = await handle(req, parsed as Rpc);
  return body === null ? new NextResponse(null, { status, headers: CORS }) : json(body, status);
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

const notAllowed = () => NextResponse.json(rpcError(null, -32000, "This endpoint takes MCP requests by POST. See https://hylq.fi/terminal/api"), { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });
export const GET = notAllowed;
export const DELETE = notAllowed;
