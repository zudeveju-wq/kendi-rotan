"use client";

import React, { useEffect, useState } from "react";
import { installChunkLoadRecovery, registerAndMonitorServiceWorker } from "./swLifecycle";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * Service Worker kaydini yonetir ve Android/Chrome uzerinde tek dokunusla PWA kurulumu sunar.
 */
export function PwaInstallBar() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) {
      setIsInstalled(true);
    }

    const cleanupChunkGuard = installChunkLoadRecovery();
    const cleanupSw =
      process.env.NODE_ENV === "production"
        ? registerAndMonitorServiceWorker()
        : () => undefined;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      cleanupChunkGuard();
      cleanupSw();
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  if (isInstalled || !deferredPrompt) {
    return null;
  }

  const handleInstall = async () => {
    const installFn = deferredPrompt["prompt"].bind(deferredPrompt);
    await installFn();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setIsInstalled(true);
    }
    setDeferredPrompt(null);
  };

  return (
    <div className="flex w-full justify-end px-3 pt-2">
      <button
        type="button"
        onClick={handleInstall}
        data-testid="pwa-install-button"
        className="kr-touch-target kr-btn-positive rounded-lg px-3 py-2 text-xs font-semibold"
      >
        Telefona Kur
      </button>
    </div>
  );
}
