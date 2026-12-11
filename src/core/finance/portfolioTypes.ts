export const PORTFOLIO_TYPES = [
  "genel",
  "uzun_vade",
  "temettu",
  "kripto",
  "hedef",
] as const;

export type PortfolioType = (typeof PORTFOLIO_TYPES)[number];

export const DEFAULT_PORTFOLIO_TYPE: PortfolioType = "genel";

export function resolvePortfolioType(raw: unknown): PortfolioType {
  if (typeof raw === "string") {
    const normalized = raw.trim() as PortfolioType;
    if ((PORTFOLIO_TYPES as readonly string[]).includes(normalized)) {
      return normalized;
    }
  }
  return DEFAULT_PORTFOLIO_TYPE;
}
