import { AnalyticsBoard } from "@/components/terminal/AnalyticsBoard";
import { FRAMES, getAnalytics, sampleAnalytics, type Frame } from "@/lib/terminal/analytics";

export const dynamic = "force-dynamic";
export const metadata = { title: "Analytics · HYLQ Terminal" };

const LABEL: Record<Frame, string> = { "24h": "24H", "7d": "7D", "30d": "30D", "90d": "90D", all: "All" };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ tf?: string; sample?: string }> }) {
  const q = await searchParams;
  const frame = (FRAMES as readonly string[]).includes(q.tf ?? "") ? (q.tf as Frame) : "30d";
  const sample = q.sample === "1";
  const data = sample ? sampleAnalytics(frame) : await getAnalytics(frame).catch(() => null);
  const link = (f: Frame) => `/terminal/analytics?tf=${f}${sample ? "&sample=1" : ""}`;
  return (
    <div className="an">
      <header className="pz-hero">
        <div className="pz-head">
          <div><h1>Analytics {sample && <span className="t-badge v3">Sample data</span>}</h1><p>What people do through HYLQ: swaps, liquidity, vaults and perps.</p></div>
          <nav className="pz-nav" aria-label="Time frame">{FRAMES.map((f) => <a key={f} href={link(f)} aria-current={f === frame ? "page" : undefined}>{LABEL[f]}</a>)}</nav>
        </div>
      </header>
      {data ? <AnalyticsBoard key={frame + (sample ? "s" : "")} data={data} /> : <p className="pz-empty">Analytics data is not reachable right now.</p>}
      <p className="pz-foot">{sample
        ? "These figures are made up to show the layout. They are not HYLQ's numbers."
        : "Counted from transactions HYLQ built and then read back from the chain. Swaps are counted from 31 Dec 2026; liquidity, vaults and perps are not counted yet."}</p>
    </div>
  );
}
