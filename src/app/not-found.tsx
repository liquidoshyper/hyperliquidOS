export const metadata = { title: "Page not found · HYLQ" };

export default function NotFound() {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
      <div>
        <h1 style={{ margin: "0 0 10px", fontSize: 28, letterSpacing: "-.02em" }}>This page does not exist</h1>
        <p style={{ margin: "0 0 22px", color: "var(--muted)" }}>The link may be mistyped, or the page has moved.</p>
        <p style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", margin: 0 }}>
          <a className="t-btn" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }} href="/terminal">Open the Terminal</a>
          <a className="t-btn ghost" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }} href="/">Home</a>
        </p>
      </div>
    </main>
  );
}
