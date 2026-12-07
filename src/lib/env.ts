import "server-only";

export const WHITELIST_CAP = 1000;

export function siteUrl(): string {
  // URL is set by Netlify to the site's main address.
  return (process.env.SITE_URL || process.env.URL || "http://localhost:3000").replace(/\/$/, "");
}

export function sessionSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (at least 32 characters)");
  return s;
}

/** Which sign-up methods are fully configured. A method without credentials is hidden, never faked. */
export function enabledMethods() {
  return {
    email: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
    wallet: true,
    x: true,
  };
}
