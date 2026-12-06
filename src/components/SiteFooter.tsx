/* eslint-disable @next/next/no-img-element */
export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="footer-l">
        <img src="/hylq-mark.png" alt="HYLQ" width={29} height={30} />
        <p>The Liquidity Engine of Elysium.</p>
        <p className="fine-l">Early members may be eligible for a future airdrop. Not guaranteed.</p>
        <p className="fine-l">© 2026 HYLQ</p>
      </div>
      <nav className="footer-r" aria-label="Footer">
        <a href="/#modules">Modules</a><a href="/#how">How it works</a><a href="/#whitelist">Whitelist</a><a href="/app">App</a>
        <a href="https://x.com/hylqfi" target="_blank" rel="noopener noreferrer">X</a>
      </nav>
    </footer>
  );
}
