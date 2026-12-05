"use client";

import React, { useMemo, useRef, useState } from "react";
import type { BesBasketTemplate } from "@/components/dashboard/portfolioStoreDefaults";
import { getBesBasketTemplate } from "@/components/dashboard/besBasketTemplateBridge";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import {
  buildBesContributionBuys,
  type BesExistingFundPosition,
  type BesMonthlyContributionPlan,
  type BesRebalancePlan,
  type BesSuggestedTrade,
} from "@/core/finance/besAllocationBasket";
import { useBesBasketMemory } from "./besBasketMemory";
import { buildBesBasketPreview, seedBesFundDrafts, summarizeBesDraftWeights, type BesFundDraft } from "./besBasketDraft";
import { quoteUnitPrice, useBesFundPriceAutofill } from "./besFundPrice";
import { SymbolAutocomplete } from "./SymbolAutocomplete";

type BesAction = "contribution" | "rebalance";

export interface BesBasketCardProps {
  initialFunds?: ReadonlyArray<Pick<BesFundDraft, "symbol" | "weightPercent" | "unitPrice">>;
  initialKatkiTL?: string;
  initialBalanceTL?: string;
  initialAction?: BesAction;
  initialIncludeState?: boolean;
  initialStateSymbol?: string;
  initialStatePrice?: string;
  initialDate?: string;
  savedTemplate?: BesBasketTemplate | null;
  onSaveTemplate?: (template: BesBasketTemplate) => void;
  existingPositions?: ReadonlyArray<BesExistingFundPosition>;
  onApplyContribution?: (plan: BesMonthlyContributionPlan, trades: BesSuggestedTrade[]) => void;
  onApplyRebalance?: (plan: BesRebalancePlan) => void;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function openedTemplate(props: BesBasketCardProps): BesBasketTemplate | null {
  if (props.initialFunds && props.initialFunds.length > 0) return null;
  if (props.savedTemplate !== undefined) return props.savedTemplate;
  return getBesBasketTemplate();
}

function actionStyle(active: boolean): React.CSSProperties {
  return {
    borderColor: active ? "var(--accent-primary)" : "var(--border-subtle)",
    backgroundColor: active ? "var(--accent-primary)" : "var(--bg-surface-1)",
    color: active ? "var(--on-accent)" : "var(--text-secondary)",
  };
}

export function BesBasketCard({
  initialFunds,
  initialKatkiTL = "",
  initialBalanceTL = "",
  initialAction = "contribution",
  initialIncludeState = true,
  initialStateSymbol = "AGK",
  initialStatePrice = "",
  initialDate,
  existingPositions = [],
  savedTemplate,
  onSaveTemplate,
  onApplyContribution,
  onApplyRebalance,
}: BesBasketCardProps) {
  const remembered = openedTemplate({ initialFunds, savedTemplate });
  const [funds, setFunds] = useState<BesFundDraft[]>(() =>
    seedBesFundDrafts(
      initialFunds && initialFunds.length > 0
        ? initialFunds
        : remembered?.funds.map((row) => ({ symbol: row.symbol, weightPercent: row.weightPercent })),
    ),
  );
  const [keySeed, setKeySeed] = useState(() => (initialFunds?.length || remembered?.funds.length || 1) + 1);
  const [action, setAction] = useState<BesAction>(initialAction);
  const [tradeDate, setTradeDate] = useState(initialDate ?? todayIso);
  const [katkiTL, setKatkiTL] = useState(initialKatkiTL);
  const [balanceTL, setBalanceTL] = useState(initialBalanceTL);
  const [includeState, setIncludeState] = useState(remembered?.includeStateContribution ?? initialIncludeState);
  const [stateSymbol, setStateSymbol] = useState(remembered?.stateSymbol || initialStateSymbol);
  const [statePrice, setStatePrice] = useState(initialStatePrice);
  const [status, setStatus] = useState<string | null>(null);
  const userEditedRef = useRef(false);
  useBesBasketMemory({
    initialFundCount: initialFunds?.length ?? 0,
    savedTemplate,
    onSaveTemplate,
    userEditedRef,
    funds,
    setFunds,
    setKeySeed,
    includeState,
    setIncludeState,
    stateSymbol,
    setStateSymbol,
    setStatePrice,
  });
  useBesFundPriceAutofill({ funds, setFunds, includeState, stateSymbol, statePrice, setStatePrice });

  const weightInfo = useMemo(() => summarizeBesDraftWeights(funds), [funds]);
  const preview = useMemo(
    () =>
      buildBesBasketPreview({
        funds,
        tradeDate,
        katkiTL,
        balanceTL,
        includeState,
        stateSymbol,
        statePrice,
        action,
        isHundred: weightInfo.isHundred,
        existingPositions,
      }),
    [action, balanceTL, existingPositions, funds, includeState, katkiTL, statePrice, stateSymbol, tradeDate, weightInfo.isHundred],
  );

  const patchFund = (key: string, field: keyof Omit<BesFundDraft, "key">, value: string) => {
    userEditedRef.current = true;
    setStatus(null);
    setFunds((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        if (field === "symbol" && row.symbol !== value) return { ...row, symbol: value, unitPrice: "" };
        return { ...row, [field]: value };
      }),
    );
  };

  const chooseFund = (key: string, symbol: string, lastPrice: unknown) => {
    userEditedRef.current = true;
    setStatus(null);
    const price = quoteUnitPrice(lastPrice) ?? "";
    setFunds((prev) => prev.map((row) => (row.key === key ? { ...row, symbol, unitPrice: price } : row)));
  };

  const applyContribution = () => {
    if (!preview.contribution) {
      return;
    }
    const trades = buildBesContributionBuys(preview.contribution);
    onApplyContribution?.(preview.contribution, trades);
    setStatus(onApplyContribution ? "Aylık katkı portföye işlendi." : "Aylık katkı planı hazır.");
  };

  const applyRebalance = () => {
    if (!preview.rebalance) {
      return;
    }
    onApplyRebalance?.(preview.rebalance);
    setStatus(onApplyRebalance ? "BES fonları yeni dağılımla yeniden oluşturuldu." : "Rebalance planı hazır.");
  };

  const contributionPlan = preview.contribution;
  const rebalancePlan = preview.rebalance;
  const slices = action === "contribution" && contributionPlan
    ? [...contributionPlan.lines, ...(contributionPlan.stateContributionLine ? [contributionPlan.stateContributionLine] : [])]
    : action === "rebalance" && rebalancePlan
      ? rebalancePlan.targets
      : [];

  return (
    <section
      data-testid="bes-basket-card"
      aria-label="BES Fon Dağılımı ve Rebalance"
      className="rounded-lg border border-slate-200 bg-slate-50 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">BES Fon Dağılımı &amp; Rebalance</h3>
        <p className="kr-tabular text-sm font-semibold" data-testid="bes-weight-total" data-balanced={weightInfo.isHundred ? "true" : "false"} style={{ color: weightInfo.isHundred ? "var(--positive-text)" : "var(--negative-text)" }}>
          Toplam %{weightInfo.totalPercent}
        </p>
      </div>

      <ul className="mt-3 space-y-2">
        {funds.map((row, index) => (
          <li key={row.key} className="grid gap-2 sm:grid-cols-[1fr_5.5rem_1fr_auto]">
            <SymbolAutocomplete ariaLabel={`${index + 1}. fon sembolü`} value={row.symbol} placeholder="Fon kodu" inputTestId={`bes-fund-symbol-${index}`} assetClass="FUND" inputClassName="input-field min-h-[48px] w-full" wrapperClassName="relative" onChange={(value) => patchFund(row.key, "symbol", value)} onSelect={(item) => chooseFund(row.key, item.symbol, item.lastPrice)} />
            <input aria-label={`${index + 1}. fon yüzdesi`} inputMode="decimal" value={row.weightPercent} placeholder="%" data-testid={`bes-fund-weight-${index}`} onChange={(event) => patchFund(row.key, "weightPercent", event.target.value)} className="input-field kr-tabular min-h-[48px]" />
            <input aria-label={`${index + 1}. fon birim fiyatı`} inputMode="decimal" value={row.unitPrice} placeholder="BEFAS fiyat" data-testid={`bes-fund-price-${index}`} onChange={(event) => patchFund(row.key, "unitPrice", event.target.value)} className="input-field kr-tabular min-h-[48px]" />
            <button type="button" aria-label={`${index + 1}. fonu çıkar`} data-testid={`bes-fund-remove-${index}`} className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-700" onClick={() => { userEditedRef.current = true; setStatus(null); setFunds((prev) => { const next = prev.filter((item) => item.key !== row.key); return next.length > 0 ? next : [{ key: "bes-fund-1", symbol: "", weightPercent: "", unitPrice: "" }]; }); }}>Çıkar</button>
          </li>
        ))}
      </ul>
      <button type="button" data-testid="bes-add-fund" className="kr-touch-btn mt-2 rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-800" onClick={() => { userEditedRef.current = true; setStatus(null); const key = `bes-fund-${keySeed}`; setKeySeed((value) => value + 1); setFunds((prev) => [...prev, { key, symbol: "", weightPercent: "", unitPrice: "" }]); }}>Fon Ekle</button>

      <div role="tablist" aria-label="BES aksiyonu" className="mt-3 grid gap-2 sm:grid-cols-2">
        <button type="button" role="tab" aria-selected={action === "contribution"} data-testid="bes-action-contribution" onClick={() => setAction("contribution")} className="kr-touch-btn rounded-md border px-3 text-sm font-semibold" style={actionStyle(action === "contribution")}>Aylık Katkı Ekle</button>
        <button type="button" role="tab" aria-selected={action === "rebalance"} data-testid="bes-action-rebalance" onClick={() => setAction("rebalance")} className="kr-touch-btn rounded-md border px-3 text-sm font-semibold" style={actionStyle(action === "rebalance")}>Fon Dağılımını Güncelle (Rebalance)</button>
      </div>

      {action === "contribution" ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-slate-600">
            Katkı Tutarı (TL)
            <input
              inputMode="decimal"
              value={katkiTL}
              onChange={(event) => {
                setStatus(null);
                setKatkiTL(event.target.value);
              }}
              data-testid="bes-contribution-amount"
              className="input-field kr-tabular mt-1 min-h-[48px]"
            />
          </label>
          <label className="text-xs text-slate-600">
            Tarih
            <input
              type="date"
              value={tradeDate}
              onChange={(event) => setTradeDate(event.target.value)}
              data-testid="bes-contribution-date"
              className="input-field kr-tabular mt-1 min-h-[48px]"
            />
          </label>
          <label className="flex min-h-[48px] cursor-pointer items-center gap-2 text-xs text-slate-700 sm:col-span-2">
            <input
              type="checkbox"
              checked={includeState}
              onChange={(event) => {
                userEditedRef.current = true;
                setIncludeState(event.target.checked);
              }}
              data-testid="bes-include-state"
              className="h-5 w-5 shrink-0"
            />
            %30 Devlet Katkısı kaydı üret
          </label>
          {includeState ? (
            <>
              <label className="text-xs text-slate-600">
                Devlet Katkısı Fonu
                <SymbolAutocomplete
                  ariaLabel="Devlet katkısı fonu"
                  value={stateSymbol}
                  placeholder="AGK"
                  inputTestId="bes-state-symbol"
                  assetClass="FUND"
                  inputClassName="input-field min-h-[48px]"
                  onChange={(value) => {
                    userEditedRef.current = true;
                    if (value !== stateSymbol) setStatePrice("");
                    setStateSymbol(value);
                  }}
                  onSelect={(item) => {
                    userEditedRef.current = true;
                    setStateSymbol(item.symbol);
                    setStatePrice(quoteUnitPrice(item.lastPrice) ?? "");
                  }}
                />
              </label>
              <label className="text-xs text-slate-600">
                Devlet Katkısı BEFAS Fiyatı
                <input
                  inputMode="decimal"
                  value={statePrice}
                  onChange={(event) => {
                    userEditedRef.current = true;
                    setStatePrice(event.target.value);
                  }}
                  data-testid="bes-state-price"
                  className="input-field kr-tabular mt-1 min-h-[48px]"
                />
              </label>
            </>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-slate-600">
            Toplam BES Bakiyesi (TL)
            <input
              inputMode="decimal"
              value={balanceTL}
              onChange={(event) => {
                setStatus(null);
                setBalanceTL(event.target.value);
              }}
              data-testid="bes-rebalance-balance"
              placeholder="AgeSA toplam bakiye"
              className="input-field kr-tabular mt-1 min-h-[48px]"
            />
          </label>
          <label className="text-xs text-slate-600">
            Tarih
            <input
              type="date"
              value={tradeDate}
              onChange={(event) => setTradeDate(event.target.value)}
              data-testid="bes-rebalance-date"
              className="input-field kr-tabular mt-1 min-h-[48px]"
            />
          </label>
          <p className="text-xs text-slate-500 sm:col-span-2">
            AgeSA bakiyesi yeni yüzdelere bölünür. Eski fon kapanır, adet güncel fiyattan hesaplanır.
          </p>
        </div>
      )}

      {preview.error ? <p className="mt-2 text-sm text-rose-800">{preview.error}</p> : null}
      {!weightInfo.isHundred && weightInfo.totalPercent !== "0.00" ? (
        <p className="mt-2 text-xs" style={{ color: "var(--negative-text)" }}>
          Dağılım toplamı %100 olmalıdır.
        </p>
      ) : null}

      {slices.length > 0 ? (
        <ul data-testid="bes-preview" className="mt-3 space-y-1">
          {slices.map((line) => (
            <li key={`${line.symbol}-${line.isStateContribution ? "dk" : "fon"}`} className="flex items-center justify-between gap-2 text-sm">
              <span className="kr-tabular">
                {line.symbol}
                {line.isStateContribution ? " · Devlet Katkısı" : ""} ·{" "}
                <MaskedMetric value={line.shareQuantity} className="kr-tabular" /> pay
              </span>
              <MaskedAmount amount={line.amountTry} currency="TRY" className="kr-tabular" />
            </li>
          ))}
          {action === "rebalance"
            ? preview.rebalance?.closes.map((close) => (
                <li key={close.id} className="kr-tabular text-xs text-slate-600">
                  {close.symbol} kapanır · kalan{" "}
                  <MaskedMetric value={close.remainingQuantity} className="kr-tabular" />
                </li>
              ))
            : null}
        </ul>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {status ? (
          <p className="text-xs text-slate-600" data-testid="bes-apply-status">
            {status}
          </p>
        ) : (
          <span className="text-xs text-slate-500">Pay adedi 6 ondalık hesaplanır.</span>
        )}
        {action === "contribution" ? (
          <button
            type="button"
            data-testid="bes-apply-contribution"
            disabled={!preview.contribution}
            onClick={applyContribution}
            className="kr-touch-btn rounded-md border border-slate-900 bg-slate-900 px-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            Portföye İşle
          </button>
        ) : (
          <button
            type="button"
            data-testid="bes-apply-rebalance"
            disabled={!preview.rebalance}
            onClick={applyRebalance}
            className="kr-touch-btn rounded-md border border-slate-900 bg-slate-900 px-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            Fonları Yeniden Oluştur
          </button>
        )}
      </div>
    </section>
  );
}
