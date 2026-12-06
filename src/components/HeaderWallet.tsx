"use client";

/** Header "Connect wallet" runs the same signed wallet join as the card. */
export function HeaderWallet() {
  return (
    <button type="button" className="pill" onClick={() => window.dispatchEvent(new Event("hylq:join-wallet"))}>
      Connect wallet
    </button>
  );
}
