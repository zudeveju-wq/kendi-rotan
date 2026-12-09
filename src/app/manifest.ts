import type { MetadataRoute } from "next";
import { THEME_TOKENS } from "@/components/theme/themeTokens";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Kendi Rotan — Portföy ve FIRE",
    short_name: "Kendi Rotan",
    description:
      "Anonim, sıfır takipçili ve $0/ay maliyetli portföy, gelir-gider ve FIRE takip uygulaması.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: THEME_TOKENS.dark.bgCanvas,
    theme_color: THEME_TOKENS.dark.bgCanvas,
    lang: "tr",
    dir: "ltr",
    prefer_related_applications: false,
    categories: ["finance"],
    icons: [
      {
        src: "/icons/icon-192.png?v=2",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png?v=2",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png?v=2",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Portföy & İşlem Ekle",
        short_name: "Portföy",
        url: "/?tab=portfoy",
        icons: [{ src: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "FIRE & Nakit Akışı",
        short_name: "FIRE",
        url: "/?tab=fire",
        icons: [{ src: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Hızlı Gider Ekle",
        short_name: "Gider Ekle",
        url: "/?quick=expense",
        icons: [{ src: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Hızlı Gelir Ekle",
        short_name: "Gelir Ekle",
        url: "/?quick=income",
        icons: [{ src: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
