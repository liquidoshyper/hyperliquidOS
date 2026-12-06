import { HeaderWallet } from "@/components/HeaderWallet";
import { WhitelistCard } from "@/components/WhitelistCard";
import { enabledMethods, WHITELIST_CAP } from "@/lib/env";
import { readMemberId } from "@/lib/session";
import { countMembers, getMember } from "@/lib/whitelist";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [count, memberId, sp] = await Promise.all([countMembers(), readMemberId(), searchParams]);
  const me = memberId ? await getMember(memberId) : null;
  const notice = typeof sp.wl === "string" ? sp.wl : null;

  return (
    <div className="page">
      <div aria-hidden="true" className="wave wave1" />
      <div aria-hidden="true" className="wave wave2" />

      <header className="header">
        <a href="/" aria-label="HYLQ home" className="home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/hylq-mark.png" alt="HYLQ" width={33} height={34} />
        </a>
        <div className="header-right">
          <a href="https://x.com/hylqfi" className="handle" target="_blank" rel="noopener noreferrer">@hylqfi</a>
          {!me && <HeaderWallet />}
        </div>
      </header>

      <main className="main">
        <div className="eyebrow">COMING SOON</div>
        <h1 className="h1">The Liquidity Engine<br />of Elysium.</h1>
        <p className="lede">Join the first 1,000.</p>
        <WhitelistCard initialCount={count} cap={WHITELIST_CAP} initialMe={me} methods={enabledMethods()} notice={notice} />
      </main>
    </div>
  );
}
