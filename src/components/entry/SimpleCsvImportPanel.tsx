"use client";

import React, { useMemo, useState } from "react";
import { importedTxToCommitInput, type BulkHoldingCommitInput } from "@/components/dashboard/bulkAssetCommit";
import { EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, getExternalAdoptionSeq, runIfNotAdopted } from "@/components/dashboard/externalAdoptionSignal";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { fetchHistoricalUsdTryRates } from "@/components/dashboard/historicalFxClient";
import { getTodayIsoDate } from "@/components/dashboard/portfolioStoreDefaults";
import { MaskedUnitPrice } from "@/components/privacy/MaskedAmount";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import { useRegisterOpenUi } from "@/components/ui/openUiGuardSignal";
import { useSubmitGuard } from "@/components/ui/useSubmitGuard";
import { tr } from "@/content/tr";
import {
  MAX_CSV_BYTES, SAMPLE_CSV_FILENAME, analyzeCsvImportGrouping, buildSampleSimpleCsv,
  buildVaultImportPlan, extractExistingImportFingerprints, importTransactionsFromCsv,
  resolveFallbackPortfolioId, sanitizeCustomPortfolios,
  type CsvGroupHoldingLike, type CustomPortfolio, type ImportedTransaction,
} from "@/core/finance";
import { ImportIssuePanel } from "./ImportIssuePanel";
import { applyCsvCommitOutcome, createCsvCommitFinalizer, type BulkCommitOptions, type BulkCommitStatus } from "./csvCommitOutcome";

export interface SimpleCsvImportPanelProps {
  deviceId?: string;
  initialCsvText?: string;
  portfolios?: readonly CustomPortfolio[];
  existingHoldings?: readonly CsvGroupHoldingLike[];
  defaultPortfolioId?: string;
  defaultTxDate?: string;
  defaultUsdTryRate?: string;
  marketPricesBySymbol?: Readonly<Record<string, string>>;
  onCommitImportedTransactions?: (
    transactions: readonly ImportedTransaction[],
    commitItems: readonly BulkHoldingCommitInput[],
    options?: BulkCommitOptions,
  ) => BulkCommitStatus | unknown;
}

export function triggerSampleCsvDownload(): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  const csv = buildSampleSimpleCsv();
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = SAMPLE_CSV_FILENAME;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function txSideLabel(txType: ImportedTransaction["txType"]): { label: string; isSell: boolean } {
  if (txType === "SELL") return { label: "SATIM", isSell: true };
  if (txType === "DIVIDEND") return { label: "TEMETTÜ", isSell: false };
  return { label: "ALIM", isSell: false };
}

export function SimpleCsvImportPanel({
  deviceId = "local-device",
  initialCsvText = "",
  portfolios,
  existingHoldings,
  defaultPortfolioId,
  defaultTxDate = getTodayIsoDate(),
  defaultUsdTryRate,
  marketPricesBySymbol,
  onCommitImportedTransactions,
}: SimpleCsvImportPanelProps) {
  const safePortfolios = useMemo(() => sanitizeCustomPortfolios(portfolios), [portfolios]);
  const initialPortfolio =
    defaultPortfolioId && safePortfolios.some((p) => p.id === defaultPortfolioId)
      ? defaultPortfolioId
      : resolveFallbackPortfolioId(safePortfolios);

  const [csvText, setCsvText] = useState(initialCsvText);
  useRegisterOpenUi(csvText.trim().length > 0);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string>(initialPortfolio);
  const [committedFingerprints, setCommittedFingerprints] = useState<string[]>([]);
  const [committedFiles, setCommittedFiles] = useState<string[]>([]);
  const [fetchingFx, setFetchingFx] = useState(false);
  const [vaultStatus, setVaultStatus] = useState<string | null>(null);
  const { showToast } = useActionToast();
  const { isSubmitting, runGuarded } = useSubmitGuard();

  const knownFingerprints = useMemo(() => {
    const storeFps = extractExistingImportFingerprints(existingHoldings);
    return Array.from(new Set([...committedFingerprints, ...storeFps]));
  }, [committedFingerprints, existingHoldings]);

  const csvPreview = useMemo(
    () =>
      importTransactionsFromCsv(csvText, {
        existingFingerprints: knownFingerprints,
        existingFileFingerprints: committedFiles,
        defaultTxDate,
        defaultFxRateUsdTry: defaultUsdTryRate,
        portfolios: safePortfolios,
        defaultPortfolioId: selectedPortfolioId,
        marketPricesBySymbol,
      }),
    [
      csvText,
      knownFingerprints,
      committedFiles,
      defaultTxDate,
      defaultUsdTryRate,
      safePortfolios,
      selectedPortfolioId,
      marketPricesBySymbol,
    ],
  );

  const groupingAnalysis = useMemo(
    () =>
      analyzeCsvImportGrouping(csvPreview.imported, {
        existingHoldings,
        portfolios: safePortfolios,
        defaultPortfolioId: selectedPortfolioId,
      }),
    [csvPreview.imported, existingHoldings, safePortfolios, selectedPortfolioId],
  );

  const warningCount = useMemo(
    () =>
      csvPreview.imported.reduce((acc, tx) => acc + tx.warnings.length, 0) +
      groupingAnalysis.shortfallWarnings.length,
    [csvPreview, groupingAnalysis.shortfallWarnings.length],
  );

  const handleCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) {
      const limitMessage = "CSV dosyası en fazla 2 MB olabilir. Lütfen dosyayı bölüp tekrar deneyin.";
      setVaultStatus(limitMessage);
      showToast(limitMessage, "warning");
      e.target.value = "";
      return;
    }
    const text = await file.text();
    setCsvText(text);
    setVaultStatus(null);
  };

  const handleCommitCsv = () => {
    void runGuarded(async () => {
      const startSeq = getExternalAdoptionSeq();
      const plan = buildVaultImportPlan(csvPreview);
      if (plan.acceptedCount === 0) {
        return;
      }

      const datesToFetch = Array.from(
        new Set(plan.transactions.filter((tx) => !tx.fxRateFromCsv).map((tx) => tx.txDate)),
      );
      let enrichedTransactions = plan.transactions;
      let failedFxDateCount = 0;

      if (datesToFetch.length > 0) {
        setFetchingFx(true);
        try {
          const fxBatch = await fetchHistoricalUsdTryRates(datesToFetch);
          failedFxDateCount = fxBatch.failedDates.length;
          if (fxBatch.ratesByDate.size > 0) {
            enrichedTransactions = plan.transactions.map((tx) => {
              if (tx.fxRateFromCsv) return tx;
              const historicalRate = fxBatch.ratesByDate.get(tx.txDate);
              if (!historicalRate) return tx;
              return { ...tx, fxRateUsdTry: historicalRate, fxRateExplicit: true };
            });
          }
        } finally {
          setFetchingFx(false);
        }
      }

      const postFxGate = evaluateVersionWriteGate();
      if (postFxGate.blocked) {
        const msg = postFxGate.message ?? VERSION_STALE_BLOCK_MESSAGE;
        setVaultStatus(msg); showToast(msg, "info"); return;
      }
      const enrichedPlan = { ...plan, transactions: enrichedTransactions };
      const commitItems = enrichedTransactions.map(importedTxToCommitInput);
      const finalizeOnce = createCsvCommitFinalizer({
        enrichedPlan, deviceId, acceptedCount: plan.acceptedCount, skippedCount: plan.skippedCount,
        uniqueAssetCount: groupingAnalysis.uniqueAssetCount, failedFxDateCount,
        nextFingerprints: enrichedTransactions.map((tx) => tx.fingerprint), fileFingerprint: plan.fileFingerprint,
        showToast, setCommittedFingerprints, setCommittedFiles, setVaultStatus,
      });
      let commitStatus: unknown = undefined;
      if (!runIfNotAdopted(startSeq, () => {
        commitStatus = onCommitImportedTransactions?.(enrichedTransactions, commitItems, { onCommitted: finalizeOnce, silentSuccess: true });
      })) {
        setVaultStatus(EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE); showToast(EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE, "info"); return;
      }
      applyCsvCommitOutcome(commitStatus, { finalizeOnce, setVaultStatus });
    });
  };

  return (
    <div className="space-y-3" data-testid="simple-csv-import-panel">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label className="min-w-[180px] flex-1 text-xs text-slate-600">
          {tr.simpleCsv.targetPortfolioLabel}
          <select
            value={selectedPortfolioId}
            onChange={(e) => setSelectedPortfolioId(e.target.value)}
            data-testid="csv-target-portfolio-select"
            className="input-field mt-1 w-full"
          >
            {safePortfolios.map((pf) => (
              <option key={pf.id} value={pf.id}>
                {pf.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={triggerSampleCsvDownload}
          data-testid="csv-download-sample"
          className="kr-touch-target rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50"
        >
          {tr.simpleCsv.downloadSampleBtn}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          type="file"
          accept=".csv,.txt"
          onChange={handleCsvFileChange}
          data-testid="csv-file-input"
          className="text-xs text-slate-600"
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCommitCsv}
            disabled={isSubmitting || fetchingFx || csvPreview.summary.importedCount === 0}
            aria-busy={fetchingFx}
            data-testid="csv-commit-button"
            className="kr-touch-target rounded-md border border-slate-900 bg-slate-900 px-3 text-xs font-medium text-white disabled:opacity-50"
          >
            {fetchingFx
              ? "Tarihsel kurlar alınıyor..."
              : `${tr.simpleCsv.confirmCommitPrefix} (${csvPreview.summary.importedCount} yeni)`}
          </button>
          <button
            type="button"
            onClick={() => {
              setCommittedFingerprints([]);
              setCommittedFiles([]);
            }}
            className="kr-touch-target rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            {tr.simpleCsv.resetMemoryBtn} ({committedFingerprints.length})
          </button>
        </div>
      </div>

      <textarea
        rows={5}
        value={csvText}
        onChange={(e) => setCsvText(e.target.value)}
        placeholder="Sembol;Adet;Birim Fiyat;Tarih;Portföy"
        data-testid="csv-textarea"
        className="input-field w-full font-mono text-xs"
      />

      <div className="kr-tabular flex flex-wrap gap-4 text-xs text-slate-700" data-testid="csv-summary-strip">
        <span>Toplam Satır: <strong>{csvPreview.summary.totalRows}</strong></span>
        <span>Geçerli (Yeni): <strong>{csvPreview.summary.importedCount}</strong></span>
        <span>Tekrar (Atlanan): <strong>{csvPreview.summary.duplicateCount}</strong></span>
        <span>Hatalı Satır: <strong>{csvPreview.summary.invalidCount}</strong></span>
        {warningCount > 0 ? (
          <span>Uyarılı: <strong>{warningCount}</strong></span>
        ) : null}
      </div>

      {csvPreview.imported.length > 0 ? (
        <div
          className="space-y-2 rounded-md border border-slate-200 bg-slate-50/60 p-3"
          data-testid="csv-live-preview"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-800">{tr.simpleCsv.previewTitle}</p>
            <span
              className="kr-tabular rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-900"
              data-testid="csv-merge-summary"
            >
              {groupingAnalysis.totalTransactions} işlem → {groupingAnalysis.uniqueAssetCount} varlık altında birleştirilecek
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table text-xs">
              <thead>
                <tr>
                  <th>Sembol</th>
                  <th>İşlem</th>
                  <th>Adet</th>
                  <th>Birim Fiyat</th>
                  <th>Tarih</th>
                  <th>Hedef Portföy</th>
                </tr>
              </thead>
              <tbody>
                {csvPreview.imported.map((tx) => {
                  const sideMeta = txSideLabel(tx.txType);
                  return (
                    <tr key={tx.fingerprint}>
                      <td className="font-semibold">{tx.symbol}</td>
                      <td>
                        <span
                          data-testid={`csv-row-side-${tx.fileRowNumber}`}
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            sideMeta.isSell ? "kr-tone-negative" : "kr-tone-positive"
                          }`}
                        >
                          {sideMeta.label}
                        </span>
                      </td>
                      <td className="kr-tabular">{tx.quantity.replace(/\.?0+$/, "")}</td>
                      <td className="kr-tabular">
                        {tx.unitPrice ? (
                          <MaskedUnitPrice
                            amount={tx.unitPrice}
                            currency={tx.currency}
                            className="kr-tabular"
                          />
                        ) : (
                          <span className="text-amber-800">{tr.simpleCsv.pricePendingBadge}</span>
                        )}
                      </td>
                      <td className="kr-tabular">{tx.txDate}</td>
                      <td>
                        <span>{tx.portfolioName}</span>
                        {tx.willCreatePortfolio ? (
                          <span
                            className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-900"
                            data-testid={`csv-new-portfolio-${tx.portfolioName}`}
                          >
                            {tr.simpleCsv.newPortfolioBadge}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {vaultStatus ? (
        <p className="text-xs text-slate-600" data-testid="csv-vault-status">
          {vaultStatus}
        </p>
      ) : null}

      <ImportIssuePanel result={csvPreview} issues={groupingAnalysis.shortfallWarnings} />
    </div>
  );
}
