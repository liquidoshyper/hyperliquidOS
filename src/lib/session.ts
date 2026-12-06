import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { sessionSecret } from "./env";

const MEMBER_COOKIE = "hylq_member";

function sign(value: string): string {
  const mac = createHmac("sha256", sessionSecret()).update(value).digest("base64url");
  return `${value}.${mac}`;
}

export function unsign(signed: string | undefined): string | null {
  if (!signed) return null;
  const i = signed.lastIndexOf(".");
  if (i < 1) return null;
  const value = signed.slice(0, i);
  const a = Buffer.from(signed);
  const b = Buffer.from(sign(value));
  return a.length === b.length && timingSafeEqual(a, b) ? value : null;
}

export function signValue(value: string): string {
  return sign(value);
}

const secure = process.env.NODE_ENV === "production";

/** Remembers on this browser which whitelist entry it made, so the page can show the real spot. */
export async function setMemberCookie(memberId: number) {
  (await cookies()).set(MEMBER_COOKIE, sign(String(memberId)), {
    httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
}

export async function readMemberId(): Promise<number | null> {
  const v = unsign((await cookies()).get(MEMBER_COOKIE)?.value);
  return v && /^\d+$/.test(v) ? Number(v) : null;
}
