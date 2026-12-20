import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";

const manrope = Manrope({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL || process.env.URL || "http://localhost:3000"),
  title: "HYLQ — The Liquidity Engine of Elysium",
  description: "HYLQ is live on Elysium. Every Uniswap v4 pool, read straight from the chain.",
  openGraph: { title: "HYLQ — Live on Elysium", description: "The Liquidity Engine of Elysium. Open the Terminal.", siteName: "HYLQ", type: "website" },
  twitter: { card: "summary_large_image", site: "@hylqfi", title: "HYLQ — Live on Elysium", description: "The Liquidity Engine of Elysium. Open the Terminal." },
};

export const viewport: Viewport = { themeColor: "#000000", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={manrope.className}>
      <body>{children}</body>
    </html>
  );
}
