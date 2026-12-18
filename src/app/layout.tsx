import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { THEME_BOOT_SCRIPT, THEME_TOKENS } from "@/components/theme/themeTokens";
import { AppErrorBoundary } from "@/components/ui/AppErrorBoundary";
import "./globals.css";
import "./kr03-theme.css";
import "./kr03-primitives.css";
import "./kr03-overview.css";
import "./kr03-overview-cards.css";

export const metadata: Metadata = {
  title: "Kendi Rotan — Portföy Takibi & Nakit Akışı",
  description:
    "Anonim, $0/ay maliyetli portföy, gelir-gider ve FIRE takip uygulaması.",
  applicationName: "Kendi Rotan",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Kendi Rotan",
  },
  icons: {
    icon: [
      { url: "/favicon.ico?v=2", sizes: "any" },
      { url: "/icons/favicon-32.png?v=2", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png?v=2", sizes: "512x512", type: "image/png" },
    ],
    shortcut: [{ url: "/favicon.ico?v=2" }],
    apple: [{ url: "/apple-touch-icon.png?v=2", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: THEME_TOKENS.dark.bgCanvas,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const headerStore = await headers();
  const nonce = headerStore.get("x-nonce") ?? undefined;

  return (
    <html
      lang="tr"
      data-theme="dark"
      data-theme-preference="dark"
      suppressHydrationWarning
      className="bg-black text-slate-100"
      style={{
        backgroundColor: THEME_TOKENS.dark.bgCanvas,
        color: THEME_TOKENS.dark.textPrimary,
        colorScheme: "dark",
      }}
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>
        <AppErrorBoundary>{children}</AppErrorBoundary>
      </body>
    </html>
  );
}
