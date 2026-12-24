"use client";

import React, { useMemo, useState } from "react";
import type { BesSettings } from "@/components/dashboard/portfolioStoreDefaults";
import type { HoldingRecord } from "@/components/dashboard/recordTypes";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { VERSION_STALE_BLOCK_MESSAGE, evaluateVersionWriteGate } from "@/components/pwa/versionStaleSignal";
import { EmptyStateCard } from "@/components/ui/EmptyStateCard";
import { tr } from "@/content/tr";
import {
  formatBesWageFallbackNote,
  summarizePersonAnnualBesCap,
  type BesContract,
  type BesPendingContribution,
} from "@/core/finance";
import { BesContractCard } from "./BesContractCard";
import { BesContractDetailSheet } from "./BesContractDetailSheet";
import { BesContractModal, type BesModalMode } from "./BesContractModal";
import {
  collectAnnualBesContributions,
  getTodayIso,
  summarizeContractBalances,
  type BesContractsActions,
} from "./besUiHelpers";

export interface BesContractsSectionProps {
  contracts: readonly BesContract[];
  pendingContributions: readonly BesPendingContribution[];
  holdings: readonly HoldingRecord[];
  besSettings?: BesSettings;
  actions: BesContractsActions;
  asOfDate?: string;
}

export function BesContractsSection({
  contracts,
  pendingContributions,
  holdings,
  besSettings,
  actions,
  asOfDate,
}: BesContractsSectionProps) {
  const effectiveDate = asOfDate ?? getTodayIso();
  const currentYear = Number(effectiveDate.slice(0, 4));
  const [modalMode, setModalMode] = useState<BesModalMode | null>(null);
  const [detailContractId, setDetailContractId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const annualCap = useMemo(() => {
    const contributionsInYear = collectAnnualBesContributions(pendingContributions, currentYear);
    return summarizePersonAnnualBesCap({
      contracts,
      contributionsInYear,
      annualGrossMinimumWage: besSettings?.annualGrossMinimumWage,
      year: currentYear,
    });
  }, [besSettings?.annualGrossMinimumWage, contracts, currentYear, pendingContributions]);
  const wageFallbackNote = formatBesWageFallbackNote({
    requestedYear: currentYear,
    resolvedFromYear: annualCap.resolvedWageYear,
    isFallbackToLatest: annualCap.isWageFallback,
  });

  const balancesById = useMemo(() => {
    const map: Record<string, { participantTry: string; stateTry: string; totalTry: string }> = {};
    for (const contract of contracts) {
      map[contract.id] = summarizeContractBalances(contract.id, holdings);
    }
    return map;
  }, [contracts, holdings]);

  const participantBalancesById = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [id, bal] of Object.entries(balancesById)) {
      out[id] = bal.participantTry;
    }
    return out;
  }, [balancesById]);

  const stateBalancesById = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [id, bal] of Object.entries(balancesById)) {
      out[id] = bal.stateTry;
    }
    return out;
  }, [balancesById]);

  const detailContract = detailContractId
    ? contracts.find((item) => item.id === detailContractId) ?? null
    : null;

  const utilizationWidth = Math.min(100, Math.max(0, Number(annualCap.capUtilizationPct) || 0));

  return (
    <section
      aria-label={tr.bes.sectionAria}
      data-testid="bes-contracts-section"
      className="rounded-lg border border-slate-200 bg-white p-4 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {tr.bes.sectionTitle} ({contracts.length})
          </h2>
          <p className="text-xs text-slate-500">{tr.bes.sectionSubtitle}</p>
        </div>
        <button
          type="button"
          data-testid="bes-add-contract-button"
          onClick={() => {
            setFeedback(null);
            setModalMode({ type: "create" });
          }}
          className="kr-btn-primary kr-touch-btn"
        >
          {tr.bes.addContractBtn}
        </button>
      </div>

      <div
        aria-label={tr.bes.capSummaryAria}
        data-testid="bes-annual-cap-summary"
        className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-800">
            {tr.bes.capSummaryTitle} · {currentYear}
          </span>
          <span className="kr-tabular font-semibold text-slate-700" data-testid="bes-cap-utilization">
            {tr.bes.capUtilizationLabel}: %{String(annualCap.capUtilizationPct).replace(".", ",")}
          </span>
        </div>

        <div
          className="h-2 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: "var(--border-subtle)" }}
        >
          <div
            className="h-full rounded-full"
            style={{
              width: `${utilizationWidth}%`,
              backgroundColor: "var(--positive)",
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
          <span className="whitespace-nowrap kr-tabular font-semibold text-slate-900">
            <span className="font-medium text-slate-500">{tr.bes.capTotalContribution}: </span>
            <MaskedAmount amount={annualCap.totalContributionTry} currency="TRY" />
          </span>
          <span data-testid="bes-cap-remaining" className="whitespace-nowrap kr-tabular font-semibold text-slate-900">
            <span className="font-medium text-slate-500">{tr.bes.capRemainingMatch}: </span>
            <MaskedAmount amount={annualCap.remainingStateMatchCapTry} currency="TRY" />
          </span>
        </div>
        {wageFallbackNote ? (
          <p className="text-[11px] text-slate-500" data-testid="bes-cap-wage-fallback-note">
            {wageFallbackNote}
          </p>
        ) : null}
      </div>

      {feedback ? (
        <p className="kr-alert-success" data-testid="bes-section-feedback">
          {feedback}
        </p>
      ) : null}

      {contracts.length === 0 ? (
        <EmptyStateCard
          testId="bes-contracts-empty"
          title={tr.bes.emptyTitle}
          description={tr.bes.emptyHint}
          actionLabel={tr.bes.addContractBtn}
          onAction={() => {
            setFeedback(null);
            setModalMode({ type: "create" });
          }}
          actionTestId="bes-empty-add-btn"
          compact
        />
      ) : (
        <div className="space-y-2.5">
          {contracts.map((contract) => {
            const pendingItems = pendingContributions.filter(
              (item) => item.contractId === contract.id && item.status === "PENDING",
            );
            return (
              <BesContractCard
                key={contract.id}
                contract={contract}
                asOfDate={effectiveDate}
                balances={
                  balancesById[contract.id] ?? {
                    participantTry: "0.00",
                    stateTry: "0.00",
                    totalTry: "0.00",
                  }
                }
                pendingItems={pendingItems}
                onOpenDetail={() => {
                  setFeedback(null);
                  setDetailContractId(contract.id);
                }}
              />
            );
          })}
        </div>
      )}

      {detailContract ? (
        <BesContractDetailSheet
          contract={detailContract}
          asOfDate={effectiveDate}
          balances={
            balancesById[detailContract.id] ?? {
              participantTry: "0.00",
              stateTry: "0.00",
              totalTry: "0.00",
            }
          }
          pendingItems={pendingContributions.filter(
            (item) => item.contractId === detailContract.id && item.status === "PENDING",
          )}
          onClose={() => setDetailContractId(null)}
          onEdit={() => {
            const id = detailContract.id;
            setDetailContractId(null);
            setFeedback(null);
            setModalMode({ type: "edit", contractId: id });
          }}
          onDelete={() => {
            const gate = evaluateVersionWriteGate();
            if (gate.blocked) {
              setFeedback(gate.message ?? VERSION_STALE_BLOCK_MESSAGE);
              return;
            }
            actions.removeBesContract(detailContract.id);
          }}
          onTogglePause={() => {
            const gate = evaluateVersionWriteGate();
            if (gate.blocked) {
              setFeedback(gate.message ?? VERSION_STALE_BLOCK_MESSAGE);
              return;
            }
            actions.toggleBesContractPause(detailContract.id);
          }}
          onOpenOpening={() => {
            const id = detailContract.id;
            setDetailContractId(null);
            setFeedback(null);
            setModalMode({ type: "opening", contractId: id });
          }}
          onOpenStateUpdate={() => {
            const id = detailContract.id;
            setDetailContractId(null);
            setFeedback(null);
            setModalMode({ type: "stateUpdate", contractId: id });
          }}
          onOpenExtra={() => {
            const id = detailContract.id;
            setDetailContractId(null);
            setFeedback(null);
            setModalMode({ type: "extra", contractId: id });
          }}
          onOpenAllocation={() => {
            const id = detailContract.id;
            setDetailContractId(null);
            setFeedback(null);
            setModalMode({ type: "allocation", contractId: id });
          }}
          onSettlePending={(pendingId, unitPricesBySymbol) => {
            const gate = evaluateVersionWriteGate();
            if (gate.blocked) {
              setFeedback(gate.message ?? VERSION_STALE_BLOCK_MESSAGE);
              return;
            }
            actions.settlePendingBesContribution({
              pendingId,
              asOfDate: effectiveDate,
              forceSettle: true,
              unitPricesBySymbol,
            });
            setFeedback(tr.bes.successSettled);
          }}
        />
      ) : null}

      {modalMode ? (
        <BesContractModal
          mode={modalMode}
          contracts={contracts}
          participantBalancesById={participantBalancesById}
          stateBalancesById={stateBalancesById}
          actions={actions}
          onClose={() => setModalMode(null)}
          onNotify={setFeedback}
        />
      ) : null}
    </section>
  );
}
