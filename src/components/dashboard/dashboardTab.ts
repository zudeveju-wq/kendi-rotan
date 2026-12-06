export type AppTab = "ozet" | "portfoy" | "fire" | "araclar";

export function parseInitialTab(): AppTab {
  if (typeof window === "undefined") return "ozet";
  const param = new URLSearchParams(window.location.search).get("tab");
  if (param === "portfoy" || param === "fire" || param === "araclar") return param;
  return "ozet";
}

/** Kullanıcı sekme değiştirdiğinde kaydırmayı üste alır. Çekmece açılışları bunu çağırmaz. */
export function scrollWindowToTop(): void {
  if (typeof window === "undefined") return;
  window.scrollTo({ top: 0, behavior: "instant" });
}
