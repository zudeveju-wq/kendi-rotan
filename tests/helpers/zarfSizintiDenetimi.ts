import { expect } from "vitest";
import { base64ToBytes, type UnifiedVaultEnvelopeV2 } from "@/core/crypto";

export interface ZarfSizintiDenetimSecenekleri {
  passphrase: string;
  recoveryCode: string;
  symbol?: string;
  longName?: string;
  marketValue?: string;
}

/**
 * Sifreli kasa zarfinda duz metin, parola ve kurtarma kodu sizintisi olmadigini dogrular.
 * Kisa sembol ("VOO" gibi) base64 alfabesiyle rastgele eslesmesin diye yalniz base64
 * karakteriyle sinirli olmayan konumlarda aranir; uzun isaretci ham zarfta ve
 * cozulmus ciphertext UTF-8 baytlarinda aranir.
 */
export function assertEnvelopeNoPlaintextLeak(
  envelope: UnifiedVaultEnvelopeV2,
  options: ZarfSizintiDenetimSecenekleri,
): string {
  const symbol = options.symbol ?? "VOO";
  const longName = options.longName ?? "Vanguard S&P 500 ETF";
  const marketValue = options.marketValue ?? "240123.4567";
  const serialized = JSON.stringify(envelope);
  const symbolBoundaryRegex = new RegExp(`(?<![A-Za-z0-9+/=])${symbol}(?![A-Za-z0-9+/=])`);

  expect(serialized).not.toMatch(symbolBoundaryRegex);
  expect(serialized).not.toContain(longName);
  expect(new TextDecoder().decode(base64ToBytes(envelope.ciphertext))).not.toContain(longName);
  expect(serialized).not.toContain(marketValue);
  expect(serialized).not.toContain(options.passphrase);
  expect(serialized).not.toContain(options.recoveryCode);

  return serialized;
}
