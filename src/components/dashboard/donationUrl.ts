const PLACEHOLDER_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\.0\.0\.1$/,
  /^0\.0\.0\.0$/,
  /(^|\.)example\.(com|org|net|edu)$/i,
  /(^|\.)placeholder\.(com|org|net)$/i,
  /(^|\.)your-?domain\.(com|org|net)$/i,
];

const PLACEHOLDER_TEXT_PATTERN = /(placeholder|change-?me|your-?donation)/i;

/**
 * Gonullu destek baglantisini dogrular.
 * Yalnizca gecerli ve gercek https:// URL'lerini kabul eder;
 * bos, #, http://, javascript: veya placeholder degerlerde null doner.
 */
export function validateDonationUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === "#" || trimmed.startsWith("#")) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes(".")) {
    return null;
  }
  if (PLACEHOLDER_HOST_PATTERNS.some((pattern) => pattern.test(host))) {
    return null;
  }
  if (PLACEHOLDER_TEXT_PATTERN.test(host) || PLACEHOLDER_TEXT_PATTERN.test(parsed.pathname)) {
    return null;
  }

  return parsed.toString();
}
