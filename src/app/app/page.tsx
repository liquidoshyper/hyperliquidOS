import type { Metadata } from "next";
import { SiteNav } from "@/components/SiteNav";
import { WhitelistCard } from "@/components/WhitelistCard";
import { enabledMethods, WHITELIST_CAP } from "@/lib/env";
import { readMemberId } from "@/lib/session";
import { countMembers, getMember } from "@/lib/whitelist";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "HYLQ App — Coming soon" };

const NAV = ["Terminal", "Positions", "Optimizer", "Intelligence", "Vaults"];

export default async function AppPage() {
  const [count, memberId] = await Promise.all([countMembers(), readMemberId()]);
  const me = memberId ? await getMember(memberId) : null;
  const left = Math.max(0, WHITELIST_CAP - count);

  return (
    <div className="app">
      <SiteNav app />
      <div className="app-shell">
        <aside className="app-side" aria-label="App sections (locked)">
          {NAV.map((n) => (
            <div key={n} className="app-nav" aria-disabled="true">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
              {n}
            </div>
          ))}
        </aside>
        <main className="app-main">
          <div className="eyebrow">APP · COMING SOON</div>
          <h1 className="h2" style={{ maxWidth: 640 }}>The dashboard opens when the whitelist is full.</h1>
          <p className="body">{left > 0 ? `${left.toLocaleString("en-US")} of ${WHITELIST_CAP.toLocaleString("en-US")} spots left.` : "The whitelist is full. The dashboard is next."}</p>
          <div style={{ width: "100%", maxWidth: 420, marginTop: 12 }}>
            <WhitelistCard initialCount={count} cap={WHITELIST_CAP} initialMe={me} methods={enabledMethods()} notice={null} />
          </div>
        </main>
      </div>
    </div>
  );
}
