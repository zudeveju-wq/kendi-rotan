"use client";

import React from "react";
import type { ImportBatchResult } from "@/core/finance";

export function ImportIssuePanel({ result }: { result: ImportBatchResult }) {
  const warnings = result.imported.flatMap((tx) => tx.warnings);
  if (result.invalidRows.length === 0 && warnings.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2" data-testid="import-issue-panel">
      {result.invalidRows.length > 0 ? (
        <ul className="space-y-1 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-rose-800">
          {result.invalidRows.flatMap((bad) =>
            bad.issues.map((issue) => (
              <li key={`${issue.rowNumber}-${issue.columnIndex}-${issue.code}`} className="kr-tabular">
                {issue.message}
              </li>
            )),
          )}
        </ul>
      ) : null}
      {warnings.length > 0 ? (
        <ul className="space-y-1 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-amber-800">
          {warnings.map((issue) => (
            <li key={`${issue.rowNumber}-${issue.columnIndex}-warn`} className="kr-tabular">
              {issue.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
