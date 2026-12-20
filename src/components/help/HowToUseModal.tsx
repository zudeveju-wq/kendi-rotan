"use client";

import React, { useState, type ReactNode } from "react";
import { BottomSheetShell } from "@/components/ui/BottomSheetShell";

const STEPS: ReadonlyArray<{ title: string; body: ReactNode }> = [
  {
    title: "Varlık ve Bütçe Ekle",
    body: (
      <>
        <strong>+ İşlem Ekle</strong> ile varlık, BES veya gelir-gider kaydı girin. Banka şifresi
        istenmez; kayıtlar cihazınızda kalır.
      </>
    ),
  },
  {
    title: "Canlı ve Tarihsel Takip",
    body: (
      <>
        Canlı ve tarihsel fiyatlar kişisel portföyünüz sunucuya gitmeden izlenir. Kalabalıkta{" "}
        <span className="kr-tabular">****</span> Gizlilik Modu tutarları gizler.
      </>
    ),
  },
  {
    title: "Google Drive veya Yerel JSON Yedeği",
    body: (
      <>
        Yedeği kendi Google Drive gizli klasörünüze (<code>drive.appdata</code>) veya yerel JSON
        dosyasına alın. İsterseniz yedek cihazınızda AES-256-GCM ile şifrelenir.
      </>
    ),
  },
];

export function HowToUseModal({ onClose }: { onClose: () => void }) {
  return (
    <BottomSheetShell
      open
      onClose={onClose}
      title="Nasıl Kullanılır?"
      ariaLabel="Nasıl Kullanılır?"
      dataTestId="how-to-use-modal"
      closeOnExternalAdopt={false}
      closeTestId="how-to-use-close"
      dialogId="how-to-use-dialog"
      panelClassName="kr-tabular"
    >
      <ol className="kr-help-steps kr-tabular space-y-3">
        {STEPS.map((step, index) => (
          <li key={step.title} className="kr-help-step" data-testid={`how-to-step-${index + 1}`}>
            <h3 className="text-base font-semibold text-slate-900">
              <span className="kr-tabular">{index + 1}.</span> {step.title}
            </h3>
            <p className="mt-1 text-sm text-slate-600">{step.body}</p>
          </li>
        ))}
      </ol>
    </BottomSheetShell>
  );
}

export function HowToUseLauncher() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="how-to-use-trigger"
        aria-label="Nasıl Kullanılır?"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? "how-to-use-dialog" : undefined}
        className="kr-touch-target kr-help-trigger shrink-0 rounded-md border px-2 text-sm font-semibold sm:px-3"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true">?</span>
        <span className="kr-help-trigger-label">Nasıl Kullanılır?</span>
      </button>
      {open ? <HowToUseModal onClose={() => setOpen(false)} /> : null}
    </>
  );
}
