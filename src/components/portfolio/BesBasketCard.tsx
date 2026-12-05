"use client";

import React, { useMemo, useState } from "react";
import { canonicalLocaleDecimal } from "@/components/dashboard/recordSanitizers";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import {
  buildBesContributionBuys,
  calculateBesRebalance,
  calculateMonthlyBesContribution,
  summarizeBesWeights,
  type BesAllocationFundInput,
  type BesExistingFundPosition,
  type BesMonthlyContributionPlan,
  type BesRebalancePlan,
  type BesSuggestedTrade,
} from "@/core/finance/besAllocationBasket";

type BesAction = "contribution" | "rebalance";

interface FundRow {
  key: string;
  symbol: string;
  weightPercent: string;
  unitPrice: string;
}

export interface BesBasketCardProps {
  initialFunds?: ReadonlyArray<Pick<FundRow, "symbol" | "weightPercent" | "unitPrice">>;
  initialKatkiTL?: string;
  initialBalanceTL?: string;
  initialAction?: BesAction;
  initialIncludeState?: boolean;
  initialStateSymbol?: string;
  initialStatePrice?: string;
  initialDate?: string;
  existingPositions?: ReadonlyArray<BesExistingFundPosition>;
  onApplyContribution?: (plan: BesMonthlyContributionPlan, trades: BesSuggestedTrade[]) => void;
  onApplyRebalance?: (plan: BesRebalancePlan) => void;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function seedRows(initial: BesBasketCardProps["initialFunds"]): FundRow[] {
  if (!initial || initial.length === 0) {
    return [{ key: "bes-fund-1", symbol: "", weightPercent: "", unitPrice: "" }];
  }
  return initial.map((row, index) => ({
    key: `bes-fund-${index + 1}`,
    symbol: row.symbol,
    weightPercent: row.weightPercent,
    unitPrice: row.unitPrice,
  }));
}

function collectFunds(rows: ReadonlyArray<FundRow>, priceDate: string): BesAllocationFundInput[] | null {
  const active = rows.filter((row) => row.symbol.trim() || row.weightPercent.trim() || row.unitPrice.trim());
  if (active.length === 0) {
    return [];
  }
  if (active.some((row) => !row.symbol.trim() || !row.weightPercent.trim() || !row.unitPrice.trim())) {
    return null;
  }
  return active.map((row) => ({
    symbol: row.symbol,
    weightPercent: canonicalLocaleDecimal(row.weightPercent),
    unitPrice: canonicalLocaleDecimal(row.unitPrice),
    ...(priceDate ? { priceDate } : {}),
  }));
}

function caughtMessage(err: unknown): string {
  return err instanceof Error ? err.message : "BES planı hesaplanamadı.";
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
  onApplyContribution,
  onApplyRebalance,
}: BesBasketCardProps) {
  const [funds, setFunds] = useState<FundRow[]>(() => seedRows(initialFunds));
  const [keySeed, setKeySeed] = useState(() => seedRows(initialFunds).length + 1);
  const [action, setAction] = useState<BesAction>(initialAction);
  const [tradeDate, setTradeDate] = useState(initialDate ?? todayIso);
  const [katkiTL, setKatkiTL] = useState(initialKatkiTL);
  const [balanceTL, setBalanceTL] = useState(initialBalanceTL);
  const [includeState, setIncludeState] = useState(initialIncludeState);
  const [stateSymbol, setStateSymbol] = useState(initialStateSymbol);
  const [statePrice, setStatePrice] = useState(initialStatePrice);
  const [status, setStatus] = useState<string | null>(null);

  const weightInfo = useMemo(() => {
    const active = funds.filter((row) => row.symbol.trim() || row.weightPercent.trim() || row.unitPrice.trim());
    const weights = active
      .map((row) => row.weightPercent.trim())
      .filter((value) => value.length > 0)
      .map((value) => canonicalLocaleDecimal(value));
    const complete =
      active.length > 0 &&
      active.every((row) => row.symbol.trim() && row.weightPercent.trim() && row.unitPrice.trim());
    if (weights.length === 0) {
      return { totalPercent: "0.00", isHundred: false, error: null as string | null };
    }
    try {
      const summary = summarizeBesWeights(weights);
      return { ...summary, isHundred: summary.isHundred && complete, error: null as string | null };
    } catch (err) {
      return {
        totalPercent: "0.00",
        isHundred: false,
        error: err instanceof Error ? err.message : "Yüzde okunamadı.",
      };
    }
  }, [funds]);

  const preview = useMemo(() => {
    const rows = collectFunds(funds, tradeDate);
    if (rows === null) {
      return { error: "Her fon için sembol, yüzde ve BEFAS birim fiyatı girin.", contribution: null, rebalance: null };
    }
    if (rows.length === 0 || !weightInfo.isHundred) {
      return { error: null as string | null, contribution: null, rebalance: null };
    }
    let contribution: BesMonthlyContributionPlan | null = null;
    let rebalance: BesRebalancePlan | null = null;
    let contributionError: string | null = null;
    let rebalanceError: string | null = null;
    if (katkiTL.trim()) {
      try {
        contribution = calculateMonthlyBesContribution({
          contributionDate: tradeDate,
          katkiTL: canonicalLocaleDecimal(katkiTL),
          funds: rows,
          includeStateContribution: includeState,
          ...(includeState
            ? { stateContribution: { symbol: stateSymbol, unitPrice: canonicalLocaleDecimal(statePrice), priceDate: tradeDate, name: "Devlet Katkısı" } }
            : {}),
        });
      } catch (err) {
        contributionError = caughtMessage(err);
      }
    }
    if (balanceTL.trim()) {
      try {
        rebalance = calculateBesRebalance({
          tradeDate,
          toplamMevcutBirikimTL: canonicalLocaleDecimal(balanceTL),
          funds: rows,
          existingPositions,
        });
      } catch (err) {
        rebalanceError = caughtMessage(err);
      }
    }
    return { error: action === "rebalance" ? rebalanceError : contributionError, contribution, rebalance };
  }, [action, balanceTL, existingPositions, funds, includeState, katkiTL, statePrice, stateSymbol, tradeDate, weightInfo.isHundred]);

  const patchFund = (key: string, field: keyof Omit<FundRow, "key">, value: string) => {
    setStatus(null);
    setFunds((prev) => prev.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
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
        <p className="kr-tabular text-sm font-semibold" data-testid="bes-weight-total" data-balanced={weightInfo.isHundred ? "true" : "false"} style={{ color: weightInfo.isHundred ? "var(--positive)" : "var(--negative)" }}>
          Toplam %{weightInfo.totalPercent}
        </p>
      </div>

      <ul className="mt-3 space-y-2">
        {funds.map((row, index) => (
          <li key={row.key} className="grid gap-2 sm:grid-cols-[1fr_5.5rem_1fr_auto]">
            <input aria-label={`${index + 1}. fon sembolü`} value={row.symbol} placeholder="Fon kodu" data-testid={`bes-fund-symbol-${index}`} onChange={(event) => patchFund(row.key, "symbol", event.target.value)} className="input-field min-h-[48px]" />
            <input aria-label={`${index + 1}. fon yüzdesi`} inputMode="decimal" value={row.weightPercent} placeholder="%" data-testid={`bes-fund-weight-${index}`} onChange={(event) => patchFund(row.key, "weightPercent", event.target.value)} className="input-field kr-tabular min-h-[48px]" />
            <input aria-label={`${index + 1}. fon birim fiyatı`} inputMode="decimal" value={row.unitPrice} placeholder="BEFAS fiyat" data-testid={`bes-fund-price-${index}`} onChange={(event) => patchFund(row.key, "unitPrice", event.target.value)} className="input-field kr-tabular min-h-[48px]" />
            <button type="button" aria-label={`${index + 1}. fonu çıkar`} data-testid={`bes-fund-remove-${index}`} className="kr-touch-btn rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-700" onClick={() => { setStatus(null); setFunds((prev) => { const next = prev.filter((item) => item.key !== row.key); return next.length > 0 ? next : [{ key: "bes-fund-1", symbol: "", weightPercent: "", unitPrice: "" }]; }); }}>Çıkar</button>
          </li>
        ))}
      </ul>
      <button type="button" data-testid="bes-add-fund" className="kr-touch-btn mt-2 rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-800" onClick={() => { setStatus(null); const key = `bes-fund-${keySeed}`; setKeySeed((value) => value + 1); setFunds((prev) => [...prev, { key, symbol: "", weightPercent: "", unitPrice: "" }]); }}>Fon Ekle</button>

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
              onChange={(event) => setIncludeState(event.target.checked)}
              data-testid="bes-include-state"
              className="h-5 w-5 shrink-0"
            />
            %30 Devlet Katkısı kaydı üret
          </label>
          {includeState ? (
            <>
              <label className="text-xs text-slate-600">
                Devlet Katkısı Fonu
                <input
                  value={stateSymbol}
                  onChange={(event) => setStateSymbol(event.target.value)}
                  data-testid="bes-state-symbol"
                  className="input-field mt-1 min-h-[48px]"
                />
              </label>
              <label className="text-xs text-slate-600">
                Devlet Katkısı BEFAS Fiyatı
                <input
                  inputMode="decimal"
                  value={statePrice}
                  onChange={(event) => setStatePrice(event.target.value)}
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
        <p className="mt-2 text-xs" style={{ color: "var(--negative)" }}>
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
