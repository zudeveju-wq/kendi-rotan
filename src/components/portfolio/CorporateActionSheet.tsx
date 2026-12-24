"use client";

import React, { useMemo, useState } from "react";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { isVersionWriteBlocked } from "@/components/pwa/versionStaleSignal";
import { MaskedAmount, MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";
import { SheetModeTabs, type SheetModeTab } from "@/components/ui/SheetModeTabs";
import {
  PRIVACY_MASK,
  previewCorporateAction,
  type CorporateActionInput,
  type CorporateActionKind,
  type CorporateActionPreview,
} from "@/core/finance";
import { formatTrQuantity } from "./portfolioPresentation";

const MODE_TABS: readonly SheetModeTab[] = [
  { id: "bonus", label: "Bedelsiz (%)", testId: "ca-tab-bonus" },
  { id: "split", label: "Bölünme", testId: "ca-tab-split" },
  { id: "rights", label: "Bedelli (%)", testId: "ca-tab-rights" },
];

const BONUS_CHIPS = ["50", "100", "200", "300"] as const;
const SPLIT_CHIPS = [
  { label: "2:1", num: "2", den: "1" },
  { label: "4:1", num: "4", den: "1" },
  { label: "10:1", num: "10", den: "1" },
  { label: "1:5 Ters", num: "1", den: "5" },
] as const;

export interface CorporateActionSheetProps {
  holding: HoldingRecord;
  usdTryRate: string;
  onClose: () => void;
  onApply: (input: CorporateActionInput) => void;
}

export function defaultIsoToday(): string {
  return getTodayIsoDate();
}

/**
 * Hisse bölünmesi, bedelsiz ve bedelli sermaye artırımı formu (BottomSheetShell tabanlı).
 */
export function CorporateActionSheet({
  holding,
  usdTryRate,
  onClose,
  onApply,
}: CorporateActionSheetProps) {
  const { isPrivacyMode } = usePrivacy();
  const [kind, setKind] = useState<CorporateActionKind>("bonus");
  const [effectiveDate, setEffectiveDate] = useState(defaultIsoToday);
  const [ratePct, setRatePct] = useState("100");
  const [ratioNum, setRatioNum] = useState("2");
  const [ratioDen, setRatioDen] = useState("1");
  const [subscriptionPrice, setSubscriptionPrice] = useState("1.00");
  const [commission, setCommission] = useState("0");
  const [note, setNote] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);

  const candidateInput: CorporateActionInput = useMemo(
    () =>
      kind === "split"
        ? {
            kind,
            effectiveDate,
            ratioNumerator: ratioNum,
            ratioDenominator: ratioDen,
            note: note.trim() || undefined,
          }
        : kind === "rights"
          ? {
              kind,
              effectiveDate,
              ratePct,
              subscriptionPrice: subscriptionPrice.trim() || "1.00",
              commission: commission.trim() || "0",
              usdTryRate: usdTryRate || undefined,
              note: note.trim() || undefined,
            }
          : {
              kind,
              effectiveDate,
              ratePct,
              note: note.trim() || undefined,
            },
    [commission, effectiveDate, kind, note, ratePct, ratioDen, ratioNum, subscriptionPrice, usdTryRate],
  );

  const previewState = useMemo((): {
    preview: CorporateActionPreview | null;
    error: string | null;
  } => {
    try {
      return {
        preview: previewCorporateAction(holding, candidateInput, usdTryRate),
        error: null,
      };
    } catch (err) {
      return {
        preview: null,
        error: err instanceof Error ? err.message : "Geçersiz oran veya tarih.",
      };
    }
  }, [candidateInput, holding, usdTryRate]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    if (!previewState.preview) {
      setSubmitError(previewState.error ?? "Lütfen geçerli değerler girin.");
      return;
    }
    try {
      onApply(candidateInput);
      if (!isVersionWriteBlocked()) onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Kurumsal işlem uygulanamadı.");
    }
  };

  return (
    <BottomSheetShell
      open
      onClose={onClose}
      title="Bölünme / Sermaye Artırımı"
      subtitle={`${holding.symbol} · ${holding.name}`}
      dataTestId="corporate-action-sheet"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="kr-btn-secondary kr-touch-btn min-h-[48px] px-4 text-xs font-semibold"
          >
            Vazgeç
          </button>
          <button
            type="submit"
            form="corporate-action-form"
            data-testid="ca-submit-btn"
            disabled={!previewState.preview}
            className="kr-btn-primary kr-touch-btn min-h-[48px] px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            Uygula
          </button>
        </div>
      }
    >
      <form id="corporate-action-form" onSubmit={handleSubmit} className="space-y-4">
        <SheetModeTabs
          ariaLabel="Kurumsal işlem türü"
          tabs={MODE_TABS}
          value={kind}
          onChange={(next) => {
            setKind(next as CorporateActionKind);
            setSubmitError(null);
          }}
        />

        {kind === "bonus" ? (
          <div className="space-y-2">
            <label htmlFor="ca-bonus-rate" className="block text-xs font-semibold text-slate-700">
              Bedelsiz Oranı (%)
            </label>
            <input
              id="ca-bonus-rate"
              data-testid="ca-rate-input"
              type="text"
              inputMode="decimal"
              value={ratePct}
              onChange={(e) => setRatePct(e.target.value)}
              placeholder="100"
              className="kr-input kr-tabular w-full"
            />
            <div className="flex flex-wrap gap-1.5">
              {BONUS_CHIPS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  data-testid={`ca-chip-bonus-${pct}`}
                  onClick={() => setRatePct(pct)}
                  className={`kr-filter-chip min-h-[40px] text-xs ${ratePct === pct ? "is-selected" : ""}`}
                >
                  %{pct}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {kind === "split" ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="ca-split-num" className="mb-1 block text-xs font-semibold text-slate-700">
                  Yeni Adet
                </label>
                <input
                  id="ca-split-num"
                  data-testid="ca-split-num-input"
                  type="text"
                  inputMode="decimal"
                  value={ratioNum}
                  onChange={(e) => setRatioNum(e.target.value)}
                  className="kr-input kr-tabular w-full"
                />
              </div>
              <div>
                <label htmlFor="ca-split-den" className="mb-1 block text-xs font-semibold text-slate-700">
                  Eski Adet
                </label>
                <input
                  id="ca-split-den"
                  data-testid="ca-split-den-input"
                  type="text"
                  inputMode="decimal"
                  value={ratioDen}
                  onChange={(e) => setRatioDen(e.target.value)}
                  className="kr-input kr-tabular w-full"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SPLIT_CHIPS.map((chip) => {
                const selected = ratioNum === chip.num && ratioDen === chip.den;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    data-testid={`ca-chip-split-${chip.num}-${chip.den}`}
                    onClick={() => {
                      setRatioNum(chip.num);
                      setRatioDen(chip.den);
                    }}
                    className={`kr-filter-chip min-h-[40px] text-xs ${selected ? "is-selected" : ""}`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {kind === "rights" ? (
          <div className="space-y-2.5">
            <div>
              <label htmlFor="ca-rights-rate" className="mb-1 block text-xs font-semibold text-slate-700">
                Bedelli Oranı (%)
              </label>
              <input
                id="ca-rights-rate"
                data-testid="ca-rate-input"
                type="text"
                inputMode="decimal"
                value={ratePct}
                onChange={(e) => setRatePct(e.target.value)}
                className="kr-input kr-tabular w-full"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="ca-sub-price" className="mb-1 block text-xs font-semibold text-slate-700">
                  Rüçhan Fiyatı ({holding.currency})
                </label>
                <input
                  id="ca-sub-price"
                  data-testid="ca-sub-price-input"
                  type="text"
                  inputMode="decimal"
                  value={subscriptionPrice}
                  onChange={(e) => setSubscriptionPrice(e.target.value)}
                  className="kr-input kr-tabular w-full"
                />
              </div>
              <div>
                <label htmlFor="ca-commission" className="mb-1 block text-xs font-semibold text-slate-700">
                  Komisyon (opsiyonel)
                </label>
                <input
                  id="ca-commission"
                  data-testid="ca-commission-input"
                  type="text"
                  inputMode="decimal"
                  value={commission}
                  onChange={(e) => setCommission(e.target.value)}
                  className="kr-input kr-tabular w-full"
                />
              </div>
            </div>
          </div>
        ) : null}

        <div>
          <label htmlFor="ca-date" className="mb-1 block text-xs font-semibold text-slate-700">
            Bölünme Tarihi
          </label>
          <input
            id="ca-date"
            data-testid="ca-date-input"
            type="date"
            value={effectiveDate}
            onChange={(e) => setEffectiveDate(e.target.value)}
            className="kr-input kr-tabular w-full"
          />
        </div>

        <div>
          <label htmlFor="ca-note" className="mb-1 block text-xs font-semibold text-slate-700">
            Not (opsiyonel)
          </label>
          <input
            id="ca-note"
            type="text"
            maxLength={120}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Örn. KAP kararı"
            className="kr-input w-full"
          />
        </div>

        {previewState.preview?.isDuplicateWarning ? (
          <div
            role="alert"
            data-testid="ca-duplicate-warning"
            className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          >
            Bu tarih ve oran için aynı türde bir işlem daha önce uygulanmış. Çift kayıt olmadığından emin olun.
          </div>
        ) : null}

        {previewState.error || submitError ? (
          <p role="alert" data-testid="ca-error" className="kr-alert-error text-xs">
            {submitError ?? previewState.error}
          </p>
        ) : null}

        {previewState.preview ? (
          <div
            data-testid="ca-preview-card"
            className="space-y-2 rounded-lg border border-slate-200 kr-surface-subtle p-3 text-xs"
          >
            <p className="font-semibold text-slate-800">Önce → Sonra Önizleme</p>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">Adet</span>
              <span className="kr-tabular font-semibold text-slate-900" data-testid="ca-preview-qty">
                {isPrivacyMode
                  ? `${PRIVACY_MASK} → ${PRIVACY_MASK}`
                  : `${formatTrQuantity(previewState.preview.preQuantity)} → ${formatTrQuantity(previewState.preview.postQuantity)}`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">Ort. Maliyet</span>
              <span className="kr-tabular font-semibold text-slate-900" data-testid="ca-preview-avg">
                <MaskedUnitPrice amount={previewState.preview.preAverageCost} currency={holding.currency} />{" "}
                →{" "}
                <MaskedUnitPrice amount={previewState.preview.postAverageCost} currency={holding.currency} />
              </span>
            </div>
            <div className="border-t border-slate-200 pt-2 text-[11px] text-slate-600" data-testid="ca-preview-cost-note">
              {kind === "rights" ? (
                <>
                  +<MaskedAmount amount={previewState.preview.addedCostNative} currency={holding.currency} /> ek katılım maliyeti
                </>
              ) : (
                "Toplam maliyetiniz değişmez."
              )}
            </div>
          </div>
        ) : null}
      </form>
    </BottomSheetShell>
  );
}
