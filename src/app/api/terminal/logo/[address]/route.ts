import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// A token's logo is whatever its own contract points to on IPFS (read by the indexer). This route
// fetches that file from public IPFS gateways, checks it really is a raster image, shrinks it and
// lets the CDN keep it: an IPFS id names its content, so the answer for an id never changes.
const GATEWAYS = (process.env.IPFS_GATEWAYS ?? "https://ipfs.io/ipfs/,https://dweb.link/ipfs/,https://gateway.pinata.cloud/ipfs/,https://w3s.link/ipfs/")
  .split(",").map((g) => g.trim()).filter(Boolean);
const MAX_BYTES = 6 * 1024 * 1024;
const REF = /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,80})(?:\/[A-Za-z0-9._~-]{1,80}){0,4}$/;

/** The image type, judged from the file's first bytes rather than from what the gateway claims. SVG is refused on purpose. */
function sniff(b: Uint8Array): string | null {
  const at = (s: string, o = 0) => [...s].every((ch, i) => b[o + i] === ch.charCodeAt(0));
  if (b[0] === 0x89 && at("PNG", 1)) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (at("GIF8")) return "image/gif";
  if (at("RIFF") && at("WEBP", 8)) return "image/webp";
  if (at("ftyp", 4) && (at("avif", 8) || at("avis", 8))) return "image/avif";
  return null;
}

async function fromGateway(base: string, ref: string): Promise<{ bytes: Uint8Array; type: string }> {
  const res = await fetch(base + ref, { signal: AbortSignal.timeout(7000), headers: { Accept: "image/*" } });
  if (!res.ok) throw new Error(`${new URL(base).host} ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("too large");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("too large");
  const type = sniff(bytes);
  if (!type) throw new Error("not a raster image");
  return { bytes, type };
}

const none = (seconds: number, why = "") =>
  new Response(null, {
    status: 204,
    headers: { "Cache-Control": `public, max-age=${seconds}`, "Netlify-CDN-Cache-Control": `public, max-age=${seconds}`, ...(why ? { "X-Logo-Miss": why.slice(0, 180) } : {}) },
  });

const image = (bytes: Uint8Array, type: string) =>
  new Response(bytes as BodyInit, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Netlify-CDN-Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });

type Img = { bytes: Uint8Array; type: string };
// One fetch per logo at a time, and a short memory of failures, so a page full of icons does not
// turn into a burst of gateway requests that gets this server throttled.
const inflight = new Map<string, Promise<Img>>();
const failed = new Map<string, { at: number; why: string }>();
const FAIL_TTL = 5 * 60_000;

const reason = (e: unknown) =>
  e instanceof AggregateError ? e.errors.map((x) => (x as Error)?.message ?? String(x)).join("; ") : (e as Error)?.message ?? String(e);

/** Two gateways first, the rest only if both fail. The pair is picked from the id so load spreads. */
async function fetchLogo(ref: string): Promise<Img> {
  const start = [...ref].reduce((n, ch) => (n + ch.charCodeAt(0)) % GATEWAYS.length, 0);
  const order = GATEWAYS.map((_, i) => GATEWAYS[(start + i) % GATEWAYS.length]);
  let img: Img;
  try {
    img = await Promise.any(order.slice(0, 2).map((g) => fromGateway(g, ref)));
  } catch (first) {
    if (order.length <= 2) throw first;
    try {
      img = await Promise.any(order.slice(2).map((g) => fromGateway(g, ref)));
    } catch (second) {
      throw new Error(`${reason(first)}; ${reason(second)}`);
    }
  }
  // Icons are drawn at 20 to 40 px, so a small WebP is enough. If the image library is not there, pass the file through.
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(img.bytes, { limitInputPixels: 40_000_000 }).resize(96, 96, { fit: "cover" }).webp({ quality: 82 }).toBuffer();
    img = { bytes: new Uint8Array(out), type: "image/webp" };
  } catch { /* keep the original */ }
  return img;
}

export async function GET(_req: Request, { params }: { params: Promise<{ address: string }> }) {
  const address = (await params).address.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) return none(86400);
  let ref: string | null = null;
  let checked = false;
  let sql: Awaited<ReturnType<typeof db>>;
  try {
    sql = await db();
    const rows = await sql`SELECT logo, logo_checked_at IS NOT NULL AS checked FROM tokens WHERE chain_id = 99901 AND address = ${address}`;
    ref = rows[0]?.logo ?? null;
    checked = rows[0]?.checked ?? false;
  } catch {
    return none(60, "database"); // database not reachable, or the logo column is not there yet
  }
  // No logo on the contract: remember that for a day. Not asked yet: look again soon.
  if (!ref || !REF.test(ref)) return none(checked ? 86400 : 300);

  // Already fetched once: an IPFS id names its content, so the stored copy never goes stale.
  try {
    const hit = await sql`SELECT mime, bytes FROM token_logo_cache WHERE ref = ${ref}`;
    if (hit[0]) return image(new Uint8Array(hit[0].bytes as Buffer), hit[0].mime as string);
  } catch { /* table not there yet: fetch as before */ }

  const bad = failed.get(ref);
  if (bad && Date.now() - bad.at < FAIL_TTL) return none(120, bad.why);

  let job = inflight.get(ref);
  if (!job) {
    job = fetchLogo(ref).finally(() => inflight.delete(ref!));
    inflight.set(ref, job);
  }
  let img: Img;
  try {
    img = await job;
  } catch (e) {
    const why = reason(e);
    failed.set(ref, { at: Date.now(), why });
    if (failed.size > 5000) failed.clear();
    return none(120, why); // no gateway answered with an image; try again in a little while
  }
  // Keep small results only; a file that could not be shrunk is served but not stored.
  if (img.bytes.length <= 200_000) {
    try {
      await sql`INSERT INTO token_logo_cache (ref, mime, bytes) VALUES (${ref}, ${img.type}, ${Buffer.from(img.bytes)}) ON CONFLICT (ref) DO NOTHING`;
    } catch { /* serving the image matters more than storing it */ }
  }
  return image(img.bytes, img.type);
}
