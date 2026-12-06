"use client";

import React, { type ReactNode } from "react";

export interface EmptyStateCardProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionTestId?: string;
  icon?: ReactNode;
  testId?: string;
  compact?: boolean;
}

/**
 * Tema duyarlı, tek aksiyonlu sade boş durum kartı.
 */
export function EmptyStateCard({
  title,
  description,
  actionLabel,
  onAction,
  actionTestId,
  icon,
  testId,
  compact = false,
}: EmptyStateCardProps) {
  return (
    <div
      data-testid={testId}
      className={`kr-empty-state ${compact ? "kr-empty-state-compact" : ""}`}
    >
      {icon ? (
        <div className="kr-empty-state-icon" aria-hidden="true">
          {icon}
        </div>
      ) : null}
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      {description ? (
        <p className="mx-auto max-w-md text-xs text-slate-500">{description}</p>
      ) : null}
      {actionLabel && onAction ? (
        <div className="pt-1">
          <button
            type="button"
            data-testid={actionTestId}
            onClick={onAction}
            className="kr-btn-primary kr-touch-btn"
          >
            {actionLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}
