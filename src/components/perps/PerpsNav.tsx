const TABS = [
  { id: "markets", href: "/terminal/perps", label: "Markets" },
  { id: "fund", href: "/terminal/perps/fund", label: "Fund" },
  { id: "private", href: "/terminal/perps/private", label: "Private account" },
] as const;

/** Title block and tabs shared by every Perps page, so they read as one product. */
export function PerpsHero({ active, title, line, children }: { active: (typeof TABS)[number]["id"] | "market"; title: React.ReactNode; line?: string; children?: React.ReactNode }) {
  return (
    <header className="pz-hero">
      <nav className="pz-nav" aria-label="Perps">
        {TABS.map((t) => <a key={t.id} href={t.href} aria-current={active === t.id ? "page" : undefined}>{t.label}</a>)}
      </nav>
      <div className="pz-head">
        <div><h1>{title}</h1>{line && <p>{line}</p>}</div>
        {children}
      </div>
    </header>
  );
}
