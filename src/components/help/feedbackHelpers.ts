import { buildMaskedDiagnosticSummary } from "@/core/observability/blackBox";
import { isKrErrorCode, type KrErrorCode } from "@/core/observability/errorCatalog";

export const FEEDBACK_TOPICS = [
  { id: "bug", label: "Hata Bildirimi" },
  { id: "market", label: "Fiyat / Veri Sorunu" },
  { id: "backup", label: "Yedekleme / Google Drive" },
  { id: "suggestion", label: "Öneri / İyileştirme" },
] as const;

export type FeedbackTopicId = (typeof FEEDBACK_TOPICS)[number]["id"];

export const DEFAULT_SUPPORT_EMAIL = "destek@kendirotan.app";
export const MAX_MAILTO_LENGTH = 1800;
export const MAX_FEEDBACK_NOTE_LENGTH = 500;

const SAFE_EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export function resolveSupportEmail(override?: string): string {
  const candidate = (override ?? process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "").trim();
  if (candidate && SAFE_EMAIL_PATTERN.test(candidate)) {
    return candidate;
  }
  return DEFAULT_SUPPORT_EMAIL;
}

export function sanitizeUserNote(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, "\n");
  let out = "";
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code === 0x0a || (code >= 0x20 && code !== 0x7f)) {
      out += normalized[i];
    }
  }
  return out.trim().slice(0, MAX_FEEDBACK_NOTE_LENGTH);
}

export interface FeedbackBodyOptions {
  topic: FeedbackTopicId;
  note: string;
  includeDiagnostics: boolean;
  initialErrorCode?: KrErrorCode;
  diagnosticSummary?: string;
}

export function getFeedbackTopicLabel(topic: FeedbackTopicId): string {
  return FEEDBACK_TOPICS.find((t) => t.id === topic)?.label ?? "Hata Bildirimi";
}

export function buildFeedbackSubject(
  topic: FeedbackTopicId,
  initialErrorCode?: KrErrorCode,
): string {
  const label = getFeedbackTopicLabel(topic);
  const safeCode = initialErrorCode && isKrErrorCode(initialErrorCode) ? initialErrorCode : null;
  return safeCode ? `[Kendi Rotan] ${label} (${safeCode})` : `[Kendi Rotan] ${label}`;
}

export function buildFeedbackText(options: FeedbackBodyOptions): string {
  const parts: string[] = [];
  const topicLabel = getFeedbackTopicLabel(options.topic);
  parts.push(`Konu: ${topicLabel}`);

  if (options.initialErrorCode && isKrErrorCode(options.initialErrorCode)) {
    parts.push(`İlgili Kod: ${options.initialErrorCode}`);
  }

  const cleanNote = sanitizeUserNote(options.note);
  if (cleanNote.length > 0) {
    parts.push("");
    parts.push("Açıklama:");
    parts.push(cleanNote);
  }

  if (options.includeDiagnostics) {
    const summary = options.diagnosticSummary ?? buildMaskedDiagnosticSummary(15);
    parts.push("");
    parts.push(summary);
  }

  return parts.join("\n");
}

/**
 * Güvenli mailto: bağlantısı üretir ve toplam URL uzunluğunu ~1800 karakter ile sınırlar.
 */
export function buildSafeMailtoUrl(
  options: FeedbackBodyOptions & { supportEmail?: string },
): string {
  const email = resolveSupportEmail(options.supportEmail);
  const subject = buildFeedbackSubject(options.topic, options.initialErrorCode);
  const fullBody = buildFeedbackText(options);

  const encodedSubject = encodeURIComponent(subject);
  const prefix = `mailto:${email}?subject=${encodedSubject}&body=`;
  const maxBodyEncodedLength = Math.max(0, MAX_MAILTO_LENGTH - prefix.length);

  let encodedBody = encodeURIComponent(fullBody);
  if (encodedBody.length > maxBodyEncodedLength) {
    const suffix = "\n...(özet uzunluk sınırı nedeniyle kısaltıldı)";
    const encodedSuffix = encodeURIComponent(suffix);
    const budget = Math.max(0, maxBodyEncodedLength - encodedSuffix.length);
    let truncated = fullBody;
    while (truncated.length > 0 && encodeURIComponent(truncated).length > budget) {
      truncated = truncated.slice(0, Math.max(0, truncated.length - 12));
    }
    encodedBody = `${encodeURIComponent(truncated.trimEnd())}${encodedSuffix}`;
  }

  return `${prefix}${encodedBody}`.slice(0, MAX_MAILTO_LENGTH);
}
