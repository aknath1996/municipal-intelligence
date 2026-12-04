import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { isClerkConfigured } from "@/lib/auth";
import { Providers } from "./providers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: "MinLane | Commercial permit and zoning alerts",
  description:
    "Know which commercial projects are coming before your competitors do. Ranked for your trade, with the exact source text.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const app = (
    <html lang="en" className={inter.variable}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
  return isClerkConfigured ? <ClerkProvider>{app}</ClerkProvider> : app;
}
