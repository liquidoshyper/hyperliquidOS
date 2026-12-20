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
        <a href="/terminal">Terminal</a><a href="/terminal/pools">Pools</a><a href="/terminal/tokens">Tokens</a><a href="/terminal/methodology">Methodology</a>
        <a href="https://x.com/hylqfi" target="_blank" rel="noopener noreferrer">X</a>
      </nav>
    </footer>
  );
}
