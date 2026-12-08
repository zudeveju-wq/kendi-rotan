export type AppTab = "ozet" | "portfoy" | "fire" | "araclar";
export type QuickActionKind = "expense" | "income";

export const TAB_STORAGE_KEY = "kendi_rotan_active_tab";

const LEGACY_AND_ALIAS_TAB_MAP: Readonly<Record<string, AppTab>> = {
  ozet: "ozet",
  overview: "ozet",
  portfoy: "portfoy",
  varliklar: "portfoy",
  varliklarim: "portfoy",
  fire: "fire",
  butce: "fire",
  hedef: "fire",
  "butce-hedef": "fire",
  araclar: "araclar",
  ayarlar: "araclar",
  settings: "araclar",
};

/**
 * URL veya localStorage üzerinden gelen eski/yeni sekme anahtarlarını
 * geçerli 4 dahili sekmeye kayıpsız eşler.
 */
export function normalizeAppTab(raw: string | null | undefined): AppTab | null {
  if (!raw) return null;
  const normalized = raw.trim().toLocaleLowerCase("tr-TR");
  return LEGACY_AND_ALIAS_TAB_MAP[normalized] ?? null;
}

export function readSavedTab(
  getItem?: (key: string) => string | null,
): AppTab | null {
  try {
    const reader =
      getItem ??
      (typeof window !== "undefined" ? (k: string) => window.localStorage.getItem(k) : null);
    if (!reader) return null;
    return normalizeAppTab(reader(TAB_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeSavedTab(
  tab: AppTab,
  setItem?: (key: string, value: string) => void,
): void {
  try {
    const writer =
      setItem ??
      (typeof window !== "undefined"
        ? (k: string, v: string) => window.localStorage.setItem(k, v)
        : null);
    writer?.(TAB_STORAGE_KEY, tab);
  } catch {
    // Depolama kısıtlı gizli sekmelerde sessizce devam et
  }
}

export function parseInitialQuickAction(): QuickActionKind | null {
  if (typeof window === "undefined") return null;
  const param = new URLSearchParams(window.location.search).get("quick");
  if (param === "expense" || param === "income") return param;
  return null;
}

export function parseInitialTab(
  searchOverride?: string,
  getItem?: (key: string) => string | null,
): AppTab {
  const search =
    searchOverride ?? (typeof window !== "undefined" ? window.location.search : "");
  const params = new URLSearchParams(search);
  const fromUrl = normalizeAppTab(params.get("tab"));
  if (fromUrl) return fromUrl;
  const quick = params.get("quick");
  if (quick === "expense" || quick === "income") return "fire";
  const fromStorage = readSavedTab(getItem);
  if (fromStorage) return fromStorage;
  return "ozet";
}

/** Kullanıcı sekme değiştirdiğinde kaydırmayı üste alır. Çekmece açılışları bunu çağırmaz. */
export function scrollWindowToTop(): void {
  if (typeof window === "undefined") return;
  window.scrollTo({ top: 0, behavior: "instant" });
}
