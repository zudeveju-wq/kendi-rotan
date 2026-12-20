"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  buildMaskedDiagnosticSummary,
  clearBlackBoxEvents,
} from "@/core/observability/blackBox";
import type { KrErrorCode } from "@/core/observability/errorCatalog";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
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
    <BottomSheetShell
      open={open}
      onClose={onClose}
      title="Geri Bildirim & Sorun Bildir"
      subtitle={initialErrorCode ? `İlgili kod: ${initialErrorCode}` : undefined}
      ariaLabel="Sorun Bildir ve Geri Bildirim"
      dataTestId="feedback-drawer"
      closeOnExternalAdopt={false}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={mailtoUrl}
            data-testid="feedback-mailto-link"
            className="kr-btn-primary flex min-h-[48px] flex-1 items-center justify-center px-4 text-xs font-semibold"
          >
            E-posta ile Gönder
          </a>
          <button
            type="button"
            data-testid="feedback-copy-btn"
            onClick={() => void handleCopySummary()}
            className="kr-btn-secondary min-h-[48px] flex-1 px-4 text-xs"
          >
            Özeti Kopyala
          </button>
        </div>
      }
    >
      <div className="space-y-4">
          <div
            data-testid="feedback-privacy-strip"
            className="kr-surface-subtle flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-xs font-medium"
          >
            <span className="kr-status-dot" data-tone="positive" aria-hidden="true" />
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
                    className={`kr-filter-chip w-full justify-start text-left ${selected ? "is-selected" : ""}`}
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
              className="input-field mt-1 w-full"
            />
            <p className="text-xs text-slate-600">
              Bu metin sunucuya gönderilmez; yalnızca e-posta uygulamanıza veya panoya kopyalanır.
            </p>
          </div>

          <div className="kr-surface-subtle space-y-2 rounded-lg border border-slate-200 p-3">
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
                  className="kr-surface max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-slate-200 p-2.5 font-mono text-xs text-slate-700"
                >
                  {diagnosticSummary}
                </pre>
                <button
                  type="button"
                  data-testid="feedback-clear-blackbox"
                  onClick={handleClearBlackBox}
                  className="kr-btn-secondary min-h-[48px] px-3 text-xs"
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
              className="kr-surface-subtle rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800"
            >
              {statusMessage}
            </p>
          ) : null}
          {initialErrorCode ? (
            <p className="text-xs text-slate-600" data-testid="feedback-error-code">
              İlgili kod: <span className="font-mono font-semibold">{initialErrorCode}</span>
            </p>
          ) : null}
      </div>
    </BottomSheetShell>
  );
}
