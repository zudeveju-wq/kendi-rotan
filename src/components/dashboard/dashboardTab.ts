export type AppTab = "ozet" | "portfoy" | "fire" | "araclar";
export type QuickActionKind = "expense" | "income";

export function parseInitialQuickAction(): QuickActionKind | null {
  if (typeof window === "undefined") return null;
  const param = new URLSearchParams(window.location.search).get("quick");
  if (param === "expense" || param === "income") return param;
  return null;
}

export function parseInitialTab(): AppTab {
  if (typeof window === "undefined") return "ozet";
  const params = new URLSearchParams(window.location.search);
  const param = params.get("tab");
  if (param === "portfoy" || param === "fire" || param === "araclar") return param;
  if (parseInitialQuickAction() !== null) return "fire";
  return "ozet";
}

/** Kullanıcı sekme değiştirdiğinde kaydırmayı üste alır. Çekmece açılışları bunu çağırmaz. */
export function scrollWindowToTop(): void {
  if (typeof window === "undefined") return;
  window.scrollTo({ top: 0, behavior: "instant" });
}
