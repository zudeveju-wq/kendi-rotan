export interface BesStateFundProviderSuggestion {
  providerKeywords: readonly string[];
  codes: readonly string[];
}

export const BES_STATE_FUND_SUGGESTIONS: readonly BesStateFundProviderSuggestion[] = [
  { providerKeywords: ["garanti"], codes: ["GHI", "GHK"] },
  { providerKeywords: ["agesa", "avivasa"], codes: ["AGK", "AKK"] },
  { providerKeywords: ["türkiye hayat", "turkiye hayat", "ziraat", "vakıf", "vakif", "halk"], codes: ["TGE", "HGH"] },
  { providerKeywords: ["allianz"], codes: ["AMG", "AZD"] },
  { providerKeywords: ["anadolu hayat"], codes: ["AEM", "AHK"] },
  { providerKeywords: ["nn hayat", "nn "], codes: ["HED"] },
  { providerKeywords: ["metlife"], codes: ["MHK"] },
  { providerKeywords: ["katılım emeklilik", "katilim emeklilik"], codes: ["KKE"] },
] as const;

function foldProvider(raw: string): string {
  return raw
    .trim()
    .replace(/[çÇ]/g, "c")
    .replace(/[ğĞ]/g, "g")
    .replace(/[ıİ]/g, "i")
    .replace(/[öÖ]/g, "o")
    .replace(/[şŞ]/g, "s")
    .replace(/[üÜ]/g, "u")
    .toLowerCase();
}

const TEFAS_FREE_FUND_CODES = new Set(["DAV", "DOV", "DRD", "DSD"]);

export function isBlockedTefasFreeFund(code: string): boolean {
  return TEFAS_FREE_FUND_CODES.has(code.trim().toUpperCase());
}

export function getStateFundSuggestionsForProvider(provider: string): string[] {
  const folded = foldProvider(provider);
  if (!folded) return [];
  for (const entry of BES_STATE_FUND_SUGGESTIONS) {
    if (entry.providerKeywords.some((kw) => folded.includes(foldProvider(kw)))) {
      return entry.codes.filter((code) => !isBlockedTefasFreeFund(code));
    }
  }
  return [];
}
