/* eslint-disable @next/next/no-img-element */
export function SiteNav() {
  return (
    <header className="nav">
      <nav className="nav-left" aria-label="Sections">
        <a href="/#live">Live data</a><a href="/#modules">Modules</a><a href="/tokenomics">Tokenomics</a>
      </nav>
      <a href="/" aria-label="HYLQ home" className="nav-mark"><img src="/hylq-mark.png" alt="HYLQ" width={33} height={34} /></a>
      <div className="nav-right">
        <a href="https://x.com/hylqfi" className="nav-x" target="_blank" rel="noopener noreferrer">@hylqfi</a>
        <a href="/terminal" className="btn-cut">Open Terminal</a>
      </div>
    </header>
  );
}
