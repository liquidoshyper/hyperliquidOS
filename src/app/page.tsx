/* eslint-disable @next/next/no-img-element */
import { ChainPulse } from "@/components/ChainPulse";
import { ModuleArt } from "@/components/ModuleArt";
import { ParticleWave } from "@/components/ParticleWave";
import { PointerZone } from "@/components/PointerZone";
import { SilkLines } from "@/components/SilkLines";
import { RevealOnScroll } from "@/components/Reveal";
import { RotatingWord } from "@/components/RotatingWord";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteNav } from "@/components/SiteNav";
import { WhitelistCard } from "@/components/WhitelistCard";
import { enabledMethods, WHITELIST_CAP } from "@/lib/env";
import { loadWhitelist } from "@/lib/whitelist";

export const dynamic = "force-dynamic";

const MODULES = [
  { kind: "terminal", name: "Terminal", line: "Pool analytics for Elysium. Depth, volume, fees and ranges in one view.", tag: "First release" },
  { kind: "manager", name: "Manager", line: "Your LP positions in one place. Collect fees and rebalance, each step approved in your wallet.", tag: "First release" },
  { kind: "optimizer", name: "Optimizer", line: "Range and fee tier suggestions, worked out from on-chain data.", tag: "Planned" },
  { kind: "intelligence", name: "Intelligence", line: "Plain-language insight on pools and positions.", tag: "Planned" },
  { kind: "vaults", name: "Vaults", line: "Liquidity strategies, only after independent audits.", tag: "Planned" },
  { kind: "infra", name: "Infrastructure", line: "Adapters and an open API for builders on Elysium.", tag: "Planned" },
] as const;

const STEPS = [
  { n: "01", t: "Connect", d: "Connect a wallet. HYLQ never holds your funds or your keys." },
  { n: "02", t: "Read", d: "Pools and positions are read straight from the Elysium chain." },
  { n: "03", t: "Act", d: "Every action is simulated and previewed, then approved by you." },
];

const TICKER = ["ANALYZE", "MANAGE", "OPTIMIZE", "NON-CUSTODIAL", "ELYSIUM", "LIQUIDITYOS"];

const SWATCHES = ["#00F5B8", "#7DFFE6", "#0B3D3A", "#06131A", "#F8FAFC", "#8B5CF6"];

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ ok, count, me }, sp] = await Promise.all([loadWhitelist(), searchParams]);
  const notice = typeof sp.wl === "string" ? sp.wl : null;

  return (
    <>
      <RevealOnScroll />
      <SiteNav />

      <PointerZone className="hero">
        <div aria-hidden="true" className="wave wave1" />
        <div aria-hidden="true" className="spot" />
        <ParticleWave className="particles" />
        <div className="hero-inner">
          <div className="eyebrow">COMING SOON</div>
          <h1 className="hero-h1"><RotatingWord words={["Analyze", "Manage", "Optimize"]} /> liquidity<br />on Elysium.</h1>
          <p className="hero-sub">The Liquidity Engine of Elysium. Non-custodial tools for liquidity providers.</p>
          <div className="hero-cta">
            <a href="#whitelist" className="btn-cut light">Join the first 1,000</a>
            <a href="/app" className="btn-cut dark">Launch App</a>
          </div>
          <ChainPulse />
        </div>
      </PointerZone>

      <PointerZone id="whitelist" className="band" phase={1.3}>
        <div aria-hidden="true" className="aurora"><i /><i /><i /></div>
        <div className="band-inner">
          <div className="band-copy reveal">
            <div className="eyebrow">WHITELIST</div>
            <h2 className="h2">Join the first 1,000.</h2>
            <p className="body">The dashboard opens when all 1,000 spots are taken. Join with a wallet for the strongest claim to your spot.</p>
          </div>
          <div className="reveal halo" style={{ width: "100%", maxWidth: 420 }}>
            <WhitelistCard initialCount={count} cap={WHITELIST_CAP} initialMe={me} methods={enabledMethods()} notice={notice} available={ok} />
          </div>
        </div>
      </PointerZone>

      <div className="marquee" aria-hidden="true">
        <div className="marquee-track">
          {[0, 1].map((k) => (
            <span key={k}>{TICKER.map((w) => <b key={w}>{w}<i /></b>)}</span>
          ))}
        </div>
      </div>

      <section id="modules" className="section">
        <div className="section-head reveal">
          <div className="eyebrow">LIQUIDITYOS</div>
          <h2 className="h2">One engine. Six modules.</h2>
          <p className="body">Analytics come first. Automation comes only after audits.</p>
        </div>
        <div className="grid">
          {MODULES.map((m, i) => (
            <article key={m.name} className="mod reveal tilt" style={{ transitionDelay: `${(i % 3) * 80}ms` }}>
              <div className="mod-art"><ModuleArt kind={m.kind} /></div>
              <div className="mod-body">
                <div className="mod-top"><h3>{m.name}</h3><span className={`tag${m.tag === "First release" ? " on" : ""}`}>{m.tag}</span></div>
                <p>{m.line}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section id="how" className="section how">
        <div className="section-head reveal">
          <div className="eyebrow">HOW IT WORKS</div>
          <h2 className="h2">Your keys. Your approval. Every time.</h2>
        </div>
        <ol className="steps seq">
          {STEPS.map((s, i) => (
            <li key={s.n} className="step reveal" style={{ transitionDelay: `${i * 90}ms` }}>
              <span className="step-n">{s.n}</span><h3>{s.t}</h3><p>{s.d}</p>
            </li>
          ))}
        </ol>
      </section>

      <PointerZone className="bottom" aria-label="HYLQ" phase={2.1}>
        <SilkLines className="silk" />
        <div className="brand">
        <div className="brand-word reveal" aria-hidden="true">HYLQ</div>
        <div className="swatches reveal">
          {SWATCHES.map((c) => (
            <div key={c} className="swatch" style={{ background: c, animationDelay: `${SWATCHES.indexOf(c) * 0.18}s` }}><img src="/hylq-logo-clean.png" alt="" width={34} height={34} /></div>
          ))}
        </div>
        </div>
        <SiteFooter />
      </PointerZone>
    </>
  );
}
