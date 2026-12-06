# hylq.fi — coming soon + whitelist

Next.js 16 app for the HYLQ coming soon page. Every whitelist entry is stored in Postgres. The counter on the page is a live `COUNT(*)` from that table. Nothing is sample data.

## How the whitelist works

- **Cap of 1,000** enforced in the database: every claim runs in a transaction behind a Postgres advisory lock, so concurrent joins can never pass 1,000 or share a spot number (`spot` is `UNIQUE`, `CHECK 1..1000`).
- **No duplicates**: `UNIQUE (method, identifier)`. Joining again with the same email / wallet / X account returns the existing spot.
- **Email**: double opt-in. The spot is only claimed when the link in the confirmation email (Resend) is clicked. Links expire after 24 h and work once. Rate limited per IP and per address.
- **Wallet**: the wallet signs a one-time message (no transaction, no approval). The server verifies the signature with viem against a single-use nonce that expires after 10 min.
- **X**: OAuth 2.0 with PKCE. The access token is used once to read the account id and @handle, and is not stored.
- A method without its credentials is hidden from the page, never faked. Wallet needs no credentials.
- A signed, httpOnly cookie remembers which entry a browser made so the page shows the real spot number.
- `GET /api/admin/export` with `Authorization: Bearer $ADMIN_TOKEN` downloads the list as CSV.

Tables are created automatically on first request (`src/lib/schema.ts`).

## Environment

See `.env.example`. Required: `DATABASE_URL`, `SESSION_SECRET`, `SITE_URL`. Optional: Resend (`RESEND_API_KEY`, `EMAIL_FROM`), X (`X_CLIENT_ID`, `X_CLIENT_SECRET`), `ADMIN_TOKEN`.

X developer portal: app type "Web App", OAuth 2.0 on, callback `https://hylq.fi/api/auth/x/callback`, website `https://hylq.fi`.

## Develop

```
npm install
cp .env.example .env.local   # fill in DATABASE_URL and SESSION_SECRET
npm run dev
```
