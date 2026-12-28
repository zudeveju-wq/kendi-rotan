"use client";

import React, { useEffect, useState } from "react";
import {
  LOCAL_BACKUP_STATE_EVENT,
  readOnboardingDismissed,
  writeOnboardingDismissed,
} from "@/components/backup/localBackupState";
import { HowToUseModal } from "@/components/help/HowToUseModal";
import { tr } from "@/content/tr";

const TRUST_PROMISES = [
  "Verileriniz önce kendi cihazınızda kalır (hesap açma ve banka şifresi yok)",
  "Tamamen ücretsiz ve reklamsız",
  "İstediğiniz an kendi Google Drive'ınıza veya dosyaya yedekleyin",
] as const;

export interface OnboardingGuideCardProps {
  hasHoldings: boolean;
  hasCashflows: boolean;
  hasBackup?: boolean;
  onOpenTradeSheet?: () => void;
  onOpenCashflowSheet?: () => void;
  onOpenBackupSettings?: () => void;
  onOpenPortfolioTab: () => void;
  onOpenFireTab: () => void;
}

/**
 * İlk açılışta kullanıcıyı 3 temel adımda yönlendiren, kapatılabilir başlangıç rehberi.
 * Üç adım tamamlandığında veya kullanıcı gizlediğinde görünmez.
 */
export function OnboardingGuideCard({
  hasHoldings,
  hasCashflows,
  hasBackup = false,
  onOpenTradeSheet,
  onOpenCashflowSheet,
  onOpenBackupSettings,
  onOpenPortfolioTab,
  onOpenFireTab,
}: OnboardingGuideCardProps) {
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    const syncDismissed = () => setDismissed(readOnboardingDismissed());
    syncDismissed();
    setReady(true);
    window.addEventListener(LOCAL_BACKUP_STATE_EVENT, syncDismissed);
    window.addEventListener("storage", syncDismissed);
    return () => {
      window.removeEventListener(LOCAL_BACKUP_STATE_EVENT, syncDismissed);
      window.removeEventListener("storage", syncDismissed);
    };
  }, []);

  const allCompleted = hasHoldings && hasCashflows && hasBackup;
  if (!ready || dismissed || allCompleted) return null;

  const steps = [
    {
      id: "asset",
      title: tr.onboarding.stepAddAssetTitle,
      description: tr.onboarding.stepAddAssetDesc,
      actionLabel: tr.onboarding.stepAddAssetAction,
      completed: hasHoldings,
      onClick: onOpenTradeSheet ?? onOpenPortfolioTab,
      testId: "onboarding-step-asset",
    },
    {
      id: "cashflow",
      title: tr.onboarding.stepCashflowTitle,
      description: tr.onboarding.stepCashflowDesc,
      actionLabel: tr.onboarding.stepCashflowAction,
      completed: hasCashflows,
      onClick: onOpenCashflowSheet ?? onOpenFireTab,
      testId: "onboarding-step-cashflow",
    },
    {
      id: "guide",
      title: tr.onboarding.stepGuideTitle,
      description: tr.onboarding.stepGuideDesc,
      actionLabel: tr.onboarding.stepGuideAction,
      completed: hasBackup,
      onClick: () => {
        if (onOpenBackupSettings) {
          onOpenBackupSettings();
        } else {
          setModalOpen(true);
        }
      },
      testId: "onboarding-step-guide",
    },
  ] as const;

  const completedCount = steps.filter((step) => step.completed).length;
  const firstIncompleteId = steps.find((step) => !step.completed)?.id ?? null;

  return (
    <>
      <section
        aria-label={tr.onboarding.title}
        data-testid="onboarding-guide-card"
        className="kr-onboarding-card space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/kendi-rotan-mark.svg"
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              className="h-9 w-9 shrink-0 rounded-lg border border-slate-200"
            />
            <div className="min-w-0 space-y-1">
              <p className="kr-eyebrow">{tr.overview.onboardingEyebrow}</p>
              <h2 className="kr-card-serif-title">{tr.onboarding.title}</h2>
              <p className="text-xs text-slate-600">{tr.onboarding.subtitle}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="kr-tabular text-xs font-semibold text-slate-700" data-testid="onboarding-progress">
              {completedCount}/{steps.length} {tr.onboarding.progressSuffix}
            </span>
            <button
              type="button"
              data-testid="onboarding-dismiss-btn"
              onClick={() => {
                setDismissed(true);
                writeOnboardingDismissed();
              }}
              className="kr-filter-chip kr-touch-target px-3.5 text-xs font-semibold"
            >
              {tr.onboarding.dismiss}
            </button>
          </div>
        </div>

        <ul
          aria-label="Güven vaadi"
          data-testid="onboarding-trust-promises"
          className="grid gap-1.5 rounded-lg border border-slate-200 kr-surface px-3 py-2.5 sm:grid-cols-3"
        >
          {TRUST_PROMISES.map((promise) => (
            <li key={promise} className="flex items-start gap-2 text-xs text-slate-700">
              <span
                aria-hidden="true"
                className="kr-tone-positive mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold"
              >
                ✓
              </span>
              <span>{promise}</span>
            </li>
          ))}
        </ul>

        <div className="grid gap-2.5 sm:grid-cols-3">
          {steps.map((step) => (
            <div
              key={step.id}
              data-testid={step.testId}
              data-completed={step.completed ? "true" : "false"}
              data-active={step.id === firstIncompleteId ? "true" : "false"}
              className="kr-onboarding-step"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{step.title}</p>
                  {step.completed ? (
                    <span className="kr-tone-positive rounded border px-1.5 py-0.5 text-[11px] font-semibold">
                      {tr.onboarding.completedLabel}
                    </span>
                  ) : null}
                </div>
                <p className="kr-onboarding-step-desc text-xs text-slate-600">
                  {step.description}
                </p>
              </div>
              <button
                type="button"
                data-testid={`${step.testId}-action`}
                onClick={step.onClick}
                className={`${step.completed ? "kr-btn-secondary" : "kr-btn-primary"} kr-onboarding-step-action kr-touch-btn w-full text-xs`}
              >
                {step.actionLabel}
              </button>
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            data-testid="onboarding-open-guide-link"
            onClick={() => setModalOpen(true)}
            className="kr-text-link-btn inline-flex min-h-[48px] items-center px-1 text-xs"
          >
            {tr.onboarding.openFullGuide}
          </button>
        </div>
      </section>

      {modalOpen ? <HowToUseModal onClose={() => setModalOpen(false)} /> : null}
    </>
  );
}
