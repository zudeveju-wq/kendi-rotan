"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  buildMaskedDiagnosticSummary,
  clearBlackBoxEvents,
} from "@/core/observability/blackBox";
import type { KrErrorCode } from "@/core/observability/errorCatalog";
import {
  FEEDBACK_TOPICS,
  MAX_FEEDBACK_NOTE_LENGTH,
  buildFeedbackText,
  buildSafeMailtoUrl,
  type FeedbackTopicId,
} from "./feedbackHelpers";

export interface FeedbackDrawerProps {
  open: boolean;
  onClose: () => void;
  initialErrorCode?: KrErrorCode;
  initialTopic?: FeedbackTopicId;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback'e düş
    }
  }
  if (typeof document === "undefined") {
    return false;
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function FeedbackDrawer({
  open,
  onClose,
  initialErrorCode,
  initialTopic,
}: FeedbackDrawerProps) {
  const [topic, setTopic] = useState<FeedbackTopicId>(initialTopic ?? "bug");
  const [note, setNote] = useState("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [summaryRefreshKey, setSummaryRefreshKey] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTopic(initialTopic ?? "bug");
    setStatusMessage(null);
    setSummaryRefreshKey((prev) => prev + 1);
  }, [open, initialTopic, initialErrorCode]);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const diagnosticSummary = useMemo(() => {
    void summaryRefreshKey;
    return buildMaskedDiagnosticSummary(15);
  }, [summaryRefreshKey]);

  const mailtoUrl = useMemo(
    () =>
      buildSafeMailtoUrl({
        topic,
        note,
        includeDiagnostics,
        initialErrorCode,
        diagnosticSummary,
      }),
    [topic, note, includeDiagnostics, initialErrorCode, diagnosticSummary],
  );

  if (!open) {
    return null;
  }

  const handleCopySummary = async () => {
    const fullText = buildFeedbackText({
      topic,
      note,
      includeDiagnostics,
      initialErrorCode,
      diagnosticSummary,
    });
    const ok = await copyTextToClipboard(fullText);
    setStatusMessage(
      ok
        ? "Geri bildirim özeti panoya kopyalandı. İstediğiniz kanaldan paylaşabilirsiniz."
        : "Özet panoya kopyalanamadı. Önizleme metnini elle seçip kopyalayabilirsiniz.",
    );
  };

  const handleClearBlackBox = () => {
    clearBlackBoxEvents();
    setSummaryRefreshKey((prev) => prev + 1);
    setStatusMessage("Cihaz içi Kara Kutu teknik kayıtları temizlendi.");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sorun Bildir ve Geri Bildirim"
      data-testid="feedback-drawer-backdrop"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        data-testid="feedback-drawer"
        className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sabit Üst Başlık */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">
              Geri Bildirim &amp; Sorun Bildir
            </h2>
            {initialErrorCode ? (
              <p className="text-xs text-slate-600" data-testid="feedback-error-code">
                İlgili kod: <span className="font-mono font-semibold">{initialErrorCode}</span>
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="feedback-drawer-close"
            className="min-h-[48px] min-w-[48px] shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            Kapat
          </button>
        </div>

        {/* Kaydırılabilir İçerik */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div
            data-testid="feedback-privacy-strip"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-900"
          >
            Portföy tutarların, varlıkların, notların ve yedek şifren bu özete asla eklenmez.
          </div>

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-slate-800">Konu</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {FEEDBACK_TOPICS.map((item) => {
                const selected = topic === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`feedback-topic-${item.id}`}
                    aria-pressed={selected}
                    onClick={() => setTopic(item.id)}
                    className={`min-h-[48px] rounded-lg border px-3 text-left text-xs font-semibold transition-colors ${
                      selected
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="space-y-1.5">
            <label
              htmlFor="feedback-note-input"
              className="block text-xs font-semibold text-slate-800"
            >
              Kısa açıklama (isteğe bağlı)
            </label>
            <textarea
              id="feedback-note-input"
              data-testid="feedback-note-input"
              rows={3}
              maxLength={MAX_FEEDBACK_NOTE_LENGTH}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Karşılaştığınız durumu veya önerinizi kısaca yazabilirsiniz..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
            />
            <p className="text-[11px] text-slate-600">
              Bu metin sunucuya gönderilmez; yalnızca e-posta uygulamanıza veya panoya kopyalanır.
            </p>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <label
              htmlFor="feedback-include-diagnostics"
              className="flex min-h-[48px] cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-900"
            >
              <input
                id="feedback-include-diagnostics"
                data-testid="feedback-include-diagnostics"
                type="checkbox"
                checked={includeDiagnostics}
                onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                className="h-5 w-5 shrink-0 rounded border-slate-300"
              />
              <span>Anonim teknik tanı özetini ekle</span>
            </label>

            {includeDiagnostics ? (
              <>
                <pre
                  data-testid="feedback-diagnostic-preview"
                  className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-700"
                >
                  {diagnosticSummary}
                </pre>
                <button
                  type="button"
                  data-testid="feedback-clear-blackbox"
                  onClick={handleClearBlackBox}
                  className="min-h-[48px] rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Kara Kutu Kayıtlarını Temizle
                </button>
              </>
            ) : null}
          </div>

          {statusMessage ? (
            <p
              role="status"
              data-testid="feedback-status-message"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800"
            >
              {statusMessage}
            </p>
          ) : null}
        </div>

        {/* Sabit Alt Aksiyon Çubuğu */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-4 py-3">
          <a
            href={mailtoUrl}
            data-testid="feedback-mailto-link"
            className="flex min-h-[48px] flex-1 items-center justify-center rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
          >
            E-posta ile Gönder
          </a>
          <button
            type="button"
            data-testid="feedback-copy-btn"
            onClick={() => void handleCopySummary()}
            className="min-h-[48px] flex-1 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
          >
            Özeti Kopyala
          </button>
        </div>
      </div>
    </div>
  );
}
