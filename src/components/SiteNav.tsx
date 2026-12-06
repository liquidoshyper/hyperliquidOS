/* eslint-disable @next/next/no-img-element */
export function SiteNav({ app = false }: { app?: boolean }) {
  return (
    <header className="nav">
      <nav className="nav-left" aria-label="Sections">
        {!app && <><a href="#modules">Modules</a><a href="#how">How it works</a><a href="#whitelist">Whitelist</a></>}
        {app && <a href="/">Home</a>}
      </nav>
      <a href="/" aria-label="HYLQ home" className="nav-mark"><img src="/hylq-mark.png" alt="HYLQ" width={33} height={34} /></a>
      <div className="nav-right">
        <a href="https://x.com/hylqfi" className="nav-x" target="_blank" rel="noopener noreferrer">@hylqfi</a>
        {!app && <a href="/app" className="btn-cut">Launch App</a>}
      </div>
    </header>
  );
}
