import React from "react";
import { tr } from "@/content/tr";

export function DataFlowTransparencyTable() {
  const copy = tr.transparency;

  return (
    <div
      aria-label={copy.ariaLabel}
      data-testid="data-transparency-box"
      className="space-y-2"
    >
      <h3 className="text-sm font-semibold text-slate-900">{copy.title}</h3>
      <div className="overflow-x-auto rounded-md border border-slate-200">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="kr-surface-subtle">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold text-slate-800">
                {copy.dataColumn}
              </th>
              <th scope="col" className="px-3 py-2 font-semibold text-slate-800">
                {copy.destinationColumn}
              </th>
            </tr>
          </thead>
          <tbody>
            {copy.items.map((item) => (
              <tr
                key={item.id}
                data-testid="transparency-item"
                className="border-t border-slate-200 align-top"
              >
                <th scope="row" className="px-3 py-2 font-semibold text-slate-900">
                  {item.lead}
                </th>
                <td className="px-3 py-2 text-slate-700">{item.body}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
