"use client";

import React from "react";
import type { ImportBatchResult, ProvenanceIssue } from "@/core/finance";

export interface ImportIssuePanelProps {
  result?: ImportBatchResult;
  issues?: readonly ProvenanceIssue[];
  testId?: string;
}

export function ImportIssuePanel({
  result,
  issues,
  testId = "import-issue-panel",
}: ImportIssuePanelProps) {
  const errorIssues: ProvenanceIssue[] = [
    ...(result ? result.invalidRows.flatMap((bad) => bad.issues) : []),
    ...(issues ? issues.filter((item) => item.severity === "error") : []),
  ];
  const warningIssues: ProvenanceIssue[] = [
    ...(result ? result.imported.flatMap((tx) => tx.warnings) : []),
    ...(issues ? issues.filter((item) => item.severity === "warning") : []),
  ];

  if (errorIssues.length === 0 && warningIssues.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2" data-testid={testId}>
      {errorIssues.length > 0 ? (
        <ul
          className="space-y-1.5 rounded-md border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900"
          data-testid="import-error-list"
        >
          {errorIssues.map((issue, idx) => (
            <li
              key={`${issue.rowNumber}-${issue.columnIndex}-${issue.code}-${idx}`}
              className="kr-tabular flex flex-wrap items-baseline gap-1.5"
            >
              <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-900">
                {issue.coordinate}
              </span>
              <span>{issue.message}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {warningIssues.length > 0 ? (
        <ul
          className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900"
          data-testid="import-warning-list"
        >
          {warningIssues.map((issue, idx) => (
            <li
              key={`${issue.rowNumber}-${issue.columnIndex}-${issue.code}-warn-${idx}`}
              className="kr-tabular flex flex-wrap items-baseline gap-1.5"
            >
              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                {issue.coordinate}
              </span>
              <span>{issue.message}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
