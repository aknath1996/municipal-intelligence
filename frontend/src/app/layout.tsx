import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Municipal Intelligence | Commercial Permit & Zoning Alerts",
  description:
    "Real-time AI-powered municipal permit and zoning intelligence for commercial brokers and developers",
  keywords: ["permits", "zoning", "commercial", "development", "alerts"],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
