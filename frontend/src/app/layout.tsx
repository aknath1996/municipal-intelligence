import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { isClerkConfigured } from "@/lib/auth";
import { Analytics } from "@vercel/analytics/react";
import { Providers } from "./providers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: "MinLane | Texas commercial trade leads",
  description:
    "Texas commercial jobs where no HVAC, electrical or plumbing permit is filed yet, ranked and linked to the public record.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const app = (
    <html lang="en" className={inter.variable}>
      <body>
        <Providers>{children}</Providers>
        <Analytics />
      </body>
    </html>
  );
  return isClerkConfigured ? <ClerkProvider>{app}</ClerkProvider> : app;
}
