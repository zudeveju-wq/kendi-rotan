import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kendi Rotan — Portföy ve FIRE",
  description:
    "Anonim, sıfır takipçili ve $0/ay maliyetli portföy, gelir-gider ve FIRE takip uygulaması.",
  applicationName: "Kendi Rotan",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Kendi Rotan",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f172a",
};

const ZERO_FOUC_PRIVACY_SCRIPT = `(function(){try{if(localStorage.getItem("kendi_rotan_privacy")==="1"){document.documentElement.setAttribute("data-privacy","1");}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: ZERO_FOUC_PRIVACY_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
