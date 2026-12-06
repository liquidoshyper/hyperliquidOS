import "server-only";
import { Resend } from "resend";

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const e = raw.trim().toLowerCase();
  if (e.length > 254) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null;
}

export async function sendConfirmationEmail(to: string, link: string) {
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { error } = await resend.emails.send({
    from: process.env.EMAIL_FROM!,
    to,
    subject: "Confirm your spot on the HYLQ whitelist",
    text: `Confirm your email to claim your spot on the HYLQ whitelist:\n\n${link}\n\nThe link expires in 24 hours. If you did not request this, ignore this email.\n\nEarly members may be eligible for a future airdrop. Not guaranteed.\n\nHYLQ · hylq.fi`,
    html: `<div style="font-family:Manrope,Arial,sans-serif;background:#06131A;color:#F8FAFC;padding:32px;border-radius:16px;max-width:480px">
<p style="font-size:12px;letter-spacing:.3em;color:#7DFFE6;margin:0 0 16px">HYLQ</p>
<h1 style="font-size:22px;margin:0 0 12px">Confirm your spot</h1>
<p style="color:#A7B4BE;margin:0 0 24px">Click below to confirm your email and claim your spot on the HYLQ whitelist. The link expires in 24 hours.</p>
<a href="${link}" style="display:inline-block;background:#00F5B8;color:#031014;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:12px">Confirm email</a>
<p style="color:#8A9AA5;font-size:12px;margin:24px 0 0">Early members may be eligible for a future airdrop. Not guaranteed.<br>If you did not request this, ignore this email.</p></div>`,
  });
  if (error) throw new Error(`Email send failed: ${error.message}`);
}
