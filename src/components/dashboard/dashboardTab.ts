export type AppTab = "ozet" | "portfoy" | "fire" | "araclar";
export type QuickActionKind = "expense" | "income";
export type WidgetOverlayTarget = "cashflow" | "cashflow_income" | "trade" | "quick_asset";

export interface WidgetNavigationIntent {
  tab: AppTab | null;
  sheet: WidgetOverlayTarget | null;
  openQuickAddDrawer: boolean;
  hasNavigationParams: boolean;
}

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

const QUICK_SHEET_MAP: Readonly<Record<string, WidgetOverlayTarget>> = {
  expense: "cashflow",
  gider: "cashflow",
  add_expense: "cashflow",
  "add-expense": "cashflow",
  cashflow: "cashflow",
  cashflow_expense: "cashflow",
  income: "cashflow_income",
  gelir: "cashflow_income",
  add_income: "cashflow_income",
  "add-income": "cashflow_income",
  cashflow_income: "cashflow_income",
  trade: "trade",
  islem: "trade",
  add_trade: "trade",
  "add-trade": "trade",
  asset: "quick_asset",
  varlik: "quick_asset",
  quick_asset: "quick_asset",
  add_asset: "quick_asset",
  "add-asset": "quick_asset",
};

const QUICK_DRAWER_ACTIONS = new Set(["quick_add", "quick-add", "add", "ekle"]);

/**
 * URL veya localStorage üzerinden gelen eski/yeni sekme anahtarlarını
 * geçerli 4 dahili sekmeye kayıpsız eşler.
 */
export function normalizeAppTab(raw: string | null | undefined): AppTab | null {
  if (!raw) return null;
  const normalized = raw.trim().toLocaleLowerCase("tr-TR");
  return Object.hasOwn(LEGACY_AND_ALIAS_TAB_MAP, normalized)
    ? LEGACY_AND_ALIAS_TAB_MAP[normalized]
    : null;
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

/**
 * Widget ve kısayol URL parametrelerini (?quick=..., ?action=..., ?tab=...)
 * tek bir tutarlı yönlendirme niyetine çevirir.
 * Hızlı gelir/gider veya ekleme eylemlerinde aktif sekme zorunlu olarak "ozet" olur.
 */
export function parseWidgetNavigationIntent(searchOverride?: string): WidgetNavigationIntent {
  const search =
    searchOverride ?? (typeof window !== "undefined" ? window.location.search : "");
  const params = new URLSearchParams(search);
  const hasNavigationParams =
    params.has("tab") || params.has("quick") || params.has("action");

  const rawQuick = (params.get("quick") ?? params.get("action") ?? "")
    .trim()
    .toLocaleLowerCase("tr-TR");

  if (rawQuick) {
    const mappedSheet = Object.hasOwn(QUICK_SHEET_MAP, rawQuick)
      ? QUICK_SHEET_MAP[rawQuick]
      : undefined;
    if (mappedSheet) {
      return {
        tab: "ozet",
        sheet: mappedSheet,
        openQuickAddDrawer: false,
        hasNavigationParams,
      };
    }
    if (QUICK_DRAWER_ACTIONS.has(rawQuick)) {
      return {
        tab: "ozet",
        sheet: null,
        openQuickAddDrawer: true,
        hasNavigationParams,
      };
    }
  }

  const fromUrl = normalizeAppTab(params.get("tab"));
  if (fromUrl) {
    return {
      tab: fromUrl,
      sheet: null,
      openQuickAddDrawer: false,
      hasNavigationParams,
    };
  }

  return {
    tab: null,
    sheet: null,
    openQuickAddDrawer: false,
    hasNavigationParams,
  };
}

export function parseInitialQuickAction(searchOverride?: string): QuickActionKind | null {
  const intent = parseWidgetNavigationIntent(searchOverride);
  if (intent.sheet === "cashflow") return "expense";
  if (intent.sheet === "cashflow_income") return "income";
  return null;
}

export function parseInitialTab(
  searchOverride?: string,
  getItem?: (key: string) => string | null,
): AppTab {
  const intent = parseWidgetNavigationIntent(searchOverride);
  if (intent.tab) return intent.tab;
  const fromStorage = readSavedTab(getItem);
  if (fromStorage) return fromStorage;
  return "ozet";
}

/**
 * Tek seferlik widget/sekme yönlendirme parametrelerini (tab, quick, action)
 * URL hash (#access_token vb.) ve diğer parametrelere dokunmadan temizler.
 */
export function clearNavigationUrlParams(targetTab?: AppTab): boolean {
  if (typeof window === "undefined" || typeof window.history?.replaceState !== "function") {
    return false;
  }
  const params = new URLSearchParams(window.location.search);
  const hasNavParams = params.has("tab") || params.has("quick") || params.has("action");
  const isSettingsPath =
    window.location.pathname === "/ayarlar" || window.location.pathname === "/ayarlar/";
  const shouldCleanSettingsPath = Boolean(targetTab && targetTab !== "araclar" && isSettingsPath);

  if (!hasNavParams && !shouldCleanSettingsPath) {
    return false;
  }
  params.delete("tab");
  params.delete("quick");
  params.delete("action");
  const nextSearch = params.toString();
  const nextPath = shouldCleanSettingsPath ? "/" : window.location.pathname;
  const nextUrl = `${nextPath}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
  return true;
}

/**
 * Kullanıcı /ayarlar URL'sindeyken Özet, Varlıklarım veya Bütçe & Hedef sekmesine geçtiğinde
 * URL'yi temiz "/" konumuna alır (tarayıcı yenilemesinde /ayarlar artığı kalmaz).
 */
export function cleanSettingsUrlForTab(tab: AppTab): boolean {
  if (tab === "araclar") return false;
  if (typeof window === "undefined" || typeof window.history?.replaceState !== "function") {
    return false;
  }
  const pathname = window.location.pathname;
  if (pathname === "/ayarlar" || pathname === "/ayarlar/") {
    window.history.replaceState(window.history.state, "", "/");
    return true;
  }
  return false;
}

/** Kullanıcı sekme değiştirdiğinde kaydırmayı üste alır. Çekmece açılışları bunu çağırmaz. */
export function scrollWindowToTop(): void {
  if (typeof window === "undefined") return;
  window.scrollTo({ top: 0, behavior: "instant" });
}
