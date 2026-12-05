"use client";

import React, { useMemo, useState } from "react";
import { MaskedAmount, MaskedMetric } from "@/components/privacy/MaskedAmount";
import { BesBasketCard, type BesBasketCardProps } from "./BesBasketCard";
import { ImportIssuePanel } from "@/components/entry/ImportIssuePanel";
import { sealVaultImportPlan } from "@/components/entry/localImportVault";
import {
  buildVaultImportPlan,
  calculateBesContribution,
  calculateIpoCeilingScenarios,
  calculateRealPortfolioReturn,
  getBesVestingRate,
  importTransactionsFromCsv,
} from "@/core/finance";

type CalcTab = "IPO" | "BES" | "CPI" | "CSV";

const SAMPLE_CSV = [
  "Tarih;Sembol;Piyasa;Islem Tipi;Adet;Birim Fiyat;Komisyon;Para Birimi;Kur",
  "2026-03-01;THYAO;BIST;ALIS;100;250,50;25,05;TRY;35,50",
  "2026-03-01;THYAO;BIST;ALIS;100;250.50;25.05;TRY;35.50",
  "2026-03-02;ASELS;BIST;ALIS;-5;80,00;0;TRY;35,50",
].join("\n");

export function TrCalculatorsPanel({
  initialTab = "IPO",
  deviceId = "local-device",
  existingBesPositions = [],
  onApplyBesContribution,
  onApplyBesRebalance,
}: {
  initialTab?: CalcTab;
  deviceId?: string;
  existingBesPositions?: BesBasketCardProps["existingPositions"];
  onApplyBesContribution?: BesBasketCardProps["onApplyContribution"];
  onApplyBesRebalance?: BesBasketCardProps["onApplyRebalance"];
}) {
  const [tab, setTab] = useState<CalcTab>(initialTab);

  // Halka Arz state
  const [ipoLot, setIpoLot] = useState("10");
  const [ipoPrice, setIpoPrice] = useState("50.00");
  const [ipoDays, setIpoDays] = useState("5");
  const [ipoComm, setIpoComm] = useState("0.001");

  // BES %30 state
  const [besAmount, setBesAmount] = useState("60000");
  const [besMinWage, setBesMinWage] = useState("240030");
  const [besPrior, setBesPrior] = useState("0");
  const [besYears, setBesYears] = useState("4");
  const [besRetired, setBesRetired] = useState(false);

  // TUFE Reel Getiri state
  const [cpiInitial, setCpiInitial] = useState("100000");
  const [cpiEnding, setCpiEnding] = useState("155000");
  const [cpiInflation, setCpiInflation] = useState("44.00");

  // CSV Idempotent Import state
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [committedFingerprints, setCommittedFingerprints] = useState<string[]>([]);
  const [committedFiles, setCommittedFiles] = useState<string[]>([]);
  const [vaultStatus, setVaultStatus] = useState<string | null>(null);

  const ipoState = useMemo(() => {
    try {
      const daysNum = Number(ipoDays);
      return {
        ok: true as const,
        data: calculateIpoCeilingScenarios({
          lotCount: ipoLot,
          ipoPrice,
          ceilingDays: daysNum,
          commissionRate: ipoComm,
        }),
      };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message };
    }
  }, [ipoLot, ipoPrice, ipoDays, ipoComm]);

  const besState = useMemo(() => {
    try {
      const calc = calculateBesContribution({
        contributionAmount: besAmount,
        annualGrossMinimumWage: besMinWage,
        priorYearContributions: besPrior,
      });
      const vestingRate = getBesVestingRate(besYears, besRetired);
      return { ok: true as const, calc, vestingRate };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message };
    }
  }, [besAmount, besMinWage, besPrior, besYears, besRetired]);

  const cpiState = useMemo(() => {
    try {
      return {
        ok: true as const,
        data: calculateRealPortfolioReturn({
          initialValueTry: cpiInitial,
          endingNominalValueTry: cpiEnding,
          inflationPct: cpiInflation,
        }),
      };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message };
    }
  }, [cpiInitial, cpiEnding, cpiInflation]);

  const csvPreview = useMemo(
    () =>
      importTransactionsFromCsv(csvText, {
        existingFingerprints: committedFingerprints,
        existingFileFingerprints: committedFiles,
      }),
    [csvText, committedFingerprints, committedFiles],
  );

  const handleCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
  };

  const handleCommitCsv = () => {
    const plan = buildVaultImportPlan(csvPreview);
    if (plan.acceptedCount === 0) {
      return;
    }
    void sealVaultImportPlan(plan, deviceId)
      .then(() => {
        const next = plan.transactions.map((tx) => tx.fingerprint);
        setCommittedFingerprints((prev) => Array.from(new Set([...prev, ...next])));
        if (plan.fileFingerprint) {
          setCommittedFiles((prev) => Array.from(new Set([...prev, plan.fileFingerprint as string])));
        }
        setVaultStatus(
          `${plan.acceptedCount} geçerli satır şifreli kasaya alındı. ${plan.skippedCount} satır atlandı.`,
        );
      })
      .catch(() => {
        setVaultStatus("Geçerli satırlar kasaya yazılamadı. Geçersiz satırlar aktarılmadı.");
      });
  };

  const tabButton = (id: CalcTab, label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setTab(id)}
      className={
        tab === id
          ? "kr-touch-btn rounded-md border border-slate-900 bg-slate-900 px-3 py-1.5 text-sm font-medium text-white"
          : "kr-touch-btn rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100"
      }
    >
      {label}
    </button>
  );

  return (
    <section
      aria-label="Etkileşimli Türkiye Piyasa Araçları"
      className="rounded-lg border border-slate-200 bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <h2 className="text-base font-semibold text-slate-900">
          Etkileşimli Piyasa Hesaplayıcıları &amp; CSV Aktarım
        </h2>
        <div className="flex flex-wrap gap-2">
          {tabButton("IPO", "Halka Arz Tavan")}
          {tabButton("BES", "BES %30")}
          {tabButton("CPI", "TÜFE Reel Getiri")}
          {tabButton("CSV", "CSV / Excel Aktar")}
        </div>
      </div>

      {tab === "IPO" && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs text-slate-600">
              Lot Adedi
              <input
                className="input-field mt-1"
                value={ipoLot}
                onChange={(e) => setIpoLot(e.target.value)}
              />
            </label>
            <label className="text-xs text-slate-600">
              Arz Fiyatı (TL)
              <input
                className="input-field mt-1"
                value={ipoPrice}
                onChange={(e) => setIpoPrice(e.target.value)}
              />
            </label>
            <label className="text-xs text-slate-600">
              Tavan Gün Sayısı (1-30)
              <input
                className="input-field mt-1"
                value={ipoDays}
                onChange={(e) => setIpoDays(e.target.value)}
              />
            </label>
            <label className="text-xs text-slate-600">
              Komisyon Oranı
              <input
                className="input-field mt-1"
                value={ipoComm}
                onChange={(e) => setIpoComm(e.target.value)}
              />
            </label>
          </div>
          {!ipoState.ok ? (
            <p className="text-sm text-rose-800">{ipoState.error}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>GÜN</th>
                    <th>TAVAN FİYAT</th>
                    <th>PORTFÖY DEĞERİ</th>
                    <th>NET KÂR</th>
                    <th>GETİRİ</th>
                  </tr>
                </thead>
                <tbody>
                  {ipoState.data.scenarios.map((row) => (
                    <tr key={row.day}>
                      <td>{row.label}</td>
                      <td><MaskedAmount amount={row.ceilingPrice} currency="TRY" /></td>
                      <td><MaskedAmount amount={row.positionValueTry} currency="TRY" /></td>
                      <td><MaskedAmount amount={row.netProfitTry} currency="TRY" /></td>
                      <td><MaskedMetric value={row.netReturnPct} isPercentage maskWhenPrivate={false} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "BES" && (
        <div className="mt-4 space-y-4">
          <BesBasketCard
            existingPositions={existingBesPositions}
            onApplyContribution={onApplyBesContribution}
            onApplyRebalance={onApplyBesRebalance}
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs text-slate-600">
              Katkı Tutarı (TL)
              <input className="input-field mt-1" value={besAmount} onChange={(e) => setBesAmount(e.target.value)} />
            </label>
            <label className="text-xs text-slate-600">
              Yıllık Brüt Asgari Ücret
              <input className="input-field mt-1" value={besMinWage} onChange={(e) => setBesMinWage(e.target.value)} />
            </label>
            <label className="text-xs text-slate-600">
              Yıl İçi Önceki Katkı
              <input className="input-field mt-1" value={besPrior} onChange={(e) => setBesPrior(e.target.value)} />
            </label>
            <label className="text-xs text-slate-600">
              Sistemde Kalış (Yıl)
              <input className="input-field mt-1" value={besYears} onChange={(e) => setBesYears(e.target.value)} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={besRetired} onChange={(e) => setBesRetired(e.target.checked)} />
            Emeklilik koşulu sağlandı (%100 hak ediş)
          </label>
          {!besState.ok ? (
            <p className="text-sm text-rose-800">{besState.error}</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Hak Edilen %30 Katkı</p>
                <p className="mt-1 text-base font-semibold text-slate-900">
                  <MaskedAmount amount={besState.calc.eligibleStateMatch} currency="TRY" />
                </p>
              </div>
              <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Kalan Yıllık Tavan</p>
                <p className="mt-1 text-base font-semibold text-slate-900">
                  <MaskedAmount amount={besState.calc.remainingStateMatchCap} currency="TRY" />
                </p>
              </div>
              <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Hak Ediş Oranı</p>
                <p className="mt-1 text-base font-semibold text-slate-900">
                  %{(Number(besState.vestingRate) * 100).toFixed(0)}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "CPI" && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-slate-600">
              Başlangıç Değeri (TL)
              <input className="input-field mt-1" value={cpiInitial} onChange={(e) => setCpiInitial(e.target.value)} />
            </label>
            <label className="text-xs text-slate-600">
              Dönem Sonu Nominal (TL)
              <input className="input-field mt-1" value={cpiEnding} onChange={(e) => setCpiEnding(e.target.value)} />
            </label>
            <label className="text-xs text-slate-600">
              Dönem TÜFE Enflasyonu (%)
              <input className="input-field mt-1" value={cpiInflation} onChange={(e) => setCpiInflation(e.target.value)} />
            </label>
          </div>
          {!cpiState.ok ? (
            <p className="text-sm text-rose-800">{cpiState.error}</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Reel Getiri Oranı</p>
                <p className="mt-1 text-base font-semibold text-slate-900">
                  <MaskedMetric value={cpiState.data.realReturnPct} isPercentage maskWhenPrivate={false} />
                </p>
              </div>
              <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Reel Portföy Değeri</p>
                <p className="mt-1 text-base font-semibold text-slate-900">
                  <MaskedAmount amount={cpiState.data.realEndingValueTry} currency="TRY" />
                </p>
              </div>
              <div className="rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Enflasyon Erozyonu</p>
                <p className="mt-1 text-base font-semibold text-slate-900">
                  <MaskedAmount amount={cpiState.data.purchasingPowerErosionTry} currency="TRY" />
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "CSV" && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input type="file" accept=".csv,.txt" onChange={handleCsvFileChange} className="text-xs text-slate-600" />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCommitCsv}
                disabled={csvPreview.summary.importedCount === 0}
                data-testid="csv-commit-button"
                className="kr-touch-target rounded-md border border-slate-900 bg-slate-900 px-3 text-xs font-medium text-white disabled:opacity-50"
              >
                Aktarımı Onayla ({csvPreview.summary.importedCount} yeni)
              </button>
              <button
                type="button"
                onClick={() => setCommittedFingerprints([])}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Belleği Sıfırla ({committedFingerprints.length})
              </button>
            </div>
          </div>
          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="input-field font-mono text-xs"
          />
          <div className="kr-tabular flex flex-wrap gap-4 text-xs text-slate-700">
            <span>Toplam Satır: <strong>{csvPreview.summary.totalRows}</strong></span>
            <span>Yeni Aktarılacak: <strong>{csvPreview.summary.importedCount}</strong></span>
            <span>Tekrar (Atlanan): <strong>{csvPreview.summary.duplicateCount}</strong></span>
            <span>Geçersiz Satır: <strong>{csvPreview.summary.invalidCount}</strong></span>
          </div>
          {vaultStatus ? (
            <p className="text-xs text-slate-600" data-testid="csv-vault-status">
              {vaultStatus}
            </p>
          ) : null}
          <ImportIssuePanel result={csvPreview} />
        </div>
      )}
    </section>
  );
}
