"use client";

import React, { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const STEPS: ReadonlyArray<{ title: string; body: ReactNode }> = [
  {
    title: "Banka Şifresi Yok, Tam Kontrol",
    body: (
      <>
        <strong>+ İşlem Ekle</strong> ile BIST, ABD/Dünya ETF, TEFAS/BES, Altın/Döviz, Kripto ve
        Gelir/Gider kayıtlarını saniyeler içinde girin veya CSV/Excel ekstrenizi içe aktarın.
      </>
    ),
  },
  {
    title: "Sıfır Bilgi (Zero-Knowledge) Güvenlik & Kurtarma Anahtarı",
    body: (
      <>
        Verileriniz cihazınızdan çıkmadan şifrelenir; şifrenizi veya verilerinizi biz dahil kimse
        göremez. Cihaz değişiminde erişim için <strong>Kurtarma Anahtarınızı</strong> mutlaka
        güvenli bir yerde saklayın.
      </>
    ),
  },
  {
    title: "Canlı Akış, Piyasa Durumları ve Gizlilik Modu",
    body: (
      <>
        Kripto 7/24 <strong>Canlı</strong> akar; borsalar kapandığında son fiyatlar{" "}
        <strong>Piyasa Kapalı</strong> / <strong>Önbellek</strong> olarak korunur. Kalabalık
        ortamlarda tek dokunuşla <span className="kr-tabular">****</span>{" "}
        <strong>Gizlilik Modunu</strong> açabilirsiniz.
      </>
    ),
  },
  {
    title: "Gerçek Maliyet Mührü ve FIRE Yolculuğu",
    body: (
      <>
        Her alımda o günkü <span className="kr-tabular">USD/TRY</span> kuru otomatik mühürlenir;
        enflasyon (TÜFE) arındırılmış reel getiriyi ve Finansal Özgürlük (FIRE) hedefinize kalan
        süreyi tek ekranda izleyin.
      </>
    ),
  },
  {
    title: "Telefona Uygulama Gibi Kurun (PWA)",
    body: (
      <>
        Tarayıcı menüsünden <strong>Ana Ekrana Ekle</strong> seçeneğiyle Kendi Rotan&apos;ı
        reklamsız, aboneliksiz tam ekran mobil uygulama olarak kullanın.
      </>
    ),
  },
];

function lockBackgroundScroll() {
  const root = document.documentElement;
  const main = document.querySelector("main");
  const previous = {
    body: document.body.style.overflow,
    root: root.style.overflow,
    main: main instanceof HTMLElement ? main.style.overflow : "",
  };
  document.body.style.overflow = "hidden";
  root.style.overflow = "hidden";
  if (main instanceof HTMLElement) main.style.overflow = "hidden";
  return () => {
    document.body.style.overflow = previous.body;
    root.style.overflow = previous.root;
    if (main instanceof HTMLElement) main.style.overflow = previous.main;
  };
}

export function HowToUseModal({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const [mounted, setMounted] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const backdropPressedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unlock = lockBackgroundScroll();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const items = panelRef.current.querySelectorAll<HTMLElement>("button, [href], input, select, textarea");
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      unlock();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    closeRef.current?.focus({ preventScroll: true });
  }, [mounted]);

  const dialog = (
    <div
      className="kr-sheet-backdrop"
      role="presentation"
      onPointerDown={(event) => {
        backdropPressedRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (backdropPressedRef.current && event.target === event.currentTarget) onCloseRef.current();
        backdropPressedRef.current = false;
      }}
    >
      <div
        ref={panelRef}
        id="how-to-use-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="how-to-use-modal"
        className="kr-sheet-panel kr-tabular"
      >
        <div className="kr-sheet-handle" aria-hidden="true" />
        <div className="flex items-center justify-between gap-2 border-b pb-2.5">
          <h2 id={titleId} className="min-w-0 text-base font-semibold text-slate-900">
            Nasıl Kullanılır?
          </h2>
          <button
            ref={closeRef}
            type="button"
            data-testid="how-to-use-close"
            className="kr-touch-target shrink-0 rounded-md border px-3 text-sm font-semibold text-slate-900"
            onClick={() => onCloseRef.current()}
          >
            Kapat
          </button>
        </div>
        <ol className="kr-help-steps kr-tabular">
          {STEPS.map((step, index) => (
            <li key={step.title} className="kr-help-step" data-testid={`how-to-step-${index + 1}`}>
              <h3 className="text-base font-semibold text-slate-900">
                <span className="kr-tabular">{index + 1}.</span> {step.title}
              </h3>
              <p className="mt-1 text-sm text-slate-600">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );

  if (mounted) return createPortal(dialog, document.body);
  return dialog;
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
