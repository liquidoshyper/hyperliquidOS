# hylq.fi — coming soon + whitelist

Next.js 16 app for the HYLQ coming soon page. Every whitelist entry is stored in Postgres. The counter on the page is a live `COUNT(*)` from that table. Nothing is sample data.

## How the whitelist works

- **Cap of 1,000** enforced in the database: every claim runs in a transaction behind a Postgres advisory lock, so concurrent joins can never pass 1,000 or share a spot number (`spot` is `UNIQUE`, `CHECK 1..1000`).
- **No duplicates**: `UNIQUE (method, identifier)`. Joining again with the same email / wallet / X account returns the existing spot.
- Pages: `/` landing (hero, whitelist, modules, how it works), `/app` dashboard placeholder that stays locked until the whitelist is full. `/api/chain` reads the latest Elysium block live from the public RPC (hidden if unreachable).
- **Email**: double opt-in. The spot is only claimed when the link in the confirmation email (Resend) is clicked. Links expire after 24 h and work once. Rate limited per IP and per address.
- **Wallet**: the wallet signs a one-time message (no transaction, no approval). The server verifies the signature with viem against a single-use nonce that expires after 10 min.
- **X username**: the visitor types their @username and joins. There is no X login (Rizky's choice), so the handle is not proven; it is rate limited to 3 per IP per hour. The page recommends wallet.
- Email is hidden until Resend is configured, never faked. Wallet and X username need no credentials.
- A signed, httpOnly cookie remembers which entry a browser made so the page shows the real spot number.
- `GET /api/admin/export` with `Authorization: Bearer $ADMIN_TOKEN` downloads the list as CSV.

Tables are created automatically on first request (`src/lib/schema.ts`).

## Environment

See `.env.example`. Required: `DATABASE_URL`, `SESSION_SECRET`, `SITE_URL`. Optional: Resend (`RESEND_API_KEY`, `EMAIL_FROM`), `ADMIN_TOKEN`.

## Develop

```
npm install
cp .env.example .env.local   # fill in DATABASE_URL and SESSION_SECRET
npm run dev
```

## Hosting

Hosted on Netlify (`netlify.toml`); every push to `main` deploys. Set the environment variables under Project configuration › Environment variables, then redeploy (Deploys › Trigger deploy). `GET /api/health` reports what is configured and whether the database answers, without showing any values.
