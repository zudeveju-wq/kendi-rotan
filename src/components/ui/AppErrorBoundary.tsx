"use client";

import React, { Component, type ReactNode } from "react";
import { FeedbackDrawer } from "@/components/help/FeedbackDrawer";
import { reportAnonymousErrorCode } from "@/core/observability/anonymousErrorReporter";
import { recordBlackBoxEvent } from "@/core/observability/blackBox";
import { getKrErrorEntry } from "@/core/observability/errorCatalog";

export interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  feedbackOpen: boolean;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  public state: AppErrorBoundaryState = {
    hasError: false,
    feedbackOpen: false,
  };

  public static getDerivedStateFromError(): Partial<AppErrorBoundaryState> {
    return { hasError: true };
  }

  public componentDidCatch(): void {
    // CWE-209: Ham hata mesajı veya component stack asla kullanıcıya gösterilmez / saklanmaz.
    recordBlackBoxEvent({ code: "KR-UI-01", module: "ui", severity: "error" });
    void reportAnonymousErrorCode("KR-UI-01");
  }

  private handleReload = (): void => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  private handleOpenFeedback = (): void => {
    this.setState({ feedbackOpen: true });
  };

  private handleCloseFeedback = (): void => {
    this.setState({ feedbackOpen: false });
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const entry = getKrErrorEntry("KR-UI-01");

    return (
      <main
        role="alert"
        data-testid="app-error-boundary-fallback"
        className="flex min-h-[70dvh] items-center justify-center px-4 py-10"
      >
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="space-y-1.5">
            <p className="font-mono text-xs font-semibold text-slate-500">Kod: {entry.code}</p>
            <h1 className="text-lg font-semibold text-slate-900">{entry.title}</h1>
            <p className="text-sm text-slate-600">{entry.description}</p>
            <p className="text-xs text-slate-500">{entry.action}</p>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              data-testid="error-boundary-reload-btn"
              onClick={this.handleReload}
              className="min-h-[48px] flex-1 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Sayfayı Yenile
            </button>
            <button
              type="button"
              data-testid="error-boundary-report-btn"
              onClick={this.handleOpenFeedback}
              className="min-h-[48px] flex-1 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
            >
              Sorun Bildir
            </button>
          </div>
        </div>

        <FeedbackDrawer
          open={this.state.feedbackOpen}
          onClose={this.handleCloseFeedback}
          initialErrorCode="KR-UI-01"
          initialTopic="bug"
        />
      </main>
    );
  }
}
