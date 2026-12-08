// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";
import { MaskedAmount } from "@/components/privacy/MaskedAmount";
import { PrivacyProvider, usePrivacy } from "@/components/privacy/PrivacyProvider";
import { VaultAutoLockBanner, VaultAutoLockSection } from "@/components/privacy/VaultAutoLockControls";
import { useVaultAutoLock } from "@/components/privacy/useVaultAutoLock";
import { writeVaultAutoLockMinutes } from "@/components/privacy/vaultAutoLock";
import {
  readSessionVaultKey,
  writeSessionVaultKey,
} from "@/components/privacy/vaultRecoveryHelpers";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ host: HTMLDivElement; root: Root }> = [];

function mountElement(element: ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push({ host, root });
  act(() => {
    root.render(element);
  });
  return { host, root };
}

function PrivacyAutoLockHarness() {
  const { isPrivacyMasked } = usePrivacy();
  const autoLock = useVaultAutoLock();

  return createElement(
    "div",
    null,
    createElement("span", { "data-testid": "masked-flag" }, String(isPrivacyMasked)),
    createElement("span", { "data-testid": "locked-flag" }, String(autoLock.isVaultLocked)),
    createElement(MaskedAmount, { amount: "125000.50", currency: "TRY" }),
    autoLock.lockBannerVisible
      ? createElement(VaultAutoLockBanner, {
          onDismiss: autoLock.dismissLockBanner,
          onUnlock: autoLock.unlockPrivacyNow,
        })
      : null,
    createElement(VaultAutoLockSection, null),
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  while (mountedRoots.length > 0) {
    const entry = mountedRoots.pop()!;
    act(() => {
      entry.root.unmount();
    });
    entry.host.remove();
  }
  vi.useRealTimers();
});

describe("Oturumu Silmeyen Otomatik Gizlilik Kilidi (****)", () => {
  it("hareketsizlik süresi dolduğunda tutarları **** gizler ancak yerel veri ve oturum anahtarını SİLMEZ", () => {
    vi.useFakeTimers();
    const savedPortfolio = JSON.stringify({ deviceId: "dev-1", holdings: [{ id: "h1", symbol: "THYAO" }] });
    window.localStorage.setItem(STORAGE_KEY, savedPortfolio);
    writeSessionVaultKey("ABCD-EFGH-JKLM-NPQR");
    writeVaultAutoLockMinutes(5);

    const { host } = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(ActionToastProvider, null, createElement(PrivacyAutoLockHarness)),
      ),
    );

    expect(host.querySelector('[data-testid="masked-flag"]')?.textContent).toBe("false");
    expect(host.querySelector('[data-privacy-masked="false"]')?.textContent).toContain("125.000,50");

    // 5 dakika hareketsizlik sonrası otomatik kilit tetiklenir
    act(() => {
      vi.advanceTimersByTime(5 * 60 * 1000 + 100);
    });

    expect(host.querySelector('[data-testid="masked-flag"]')?.textContent).toBe("true");
    expect(host.querySelector('[data-testid="locked-flag"]')?.textContent).toBe("true");
    expect(host.querySelector('[data-privacy-masked="true"]')?.textContent).toBe("****");
    expect(host.querySelector('[data-testid="vault-autolock-banner"]')).not.toBeNull();

    // Yerel veri ve aktif oturum anahtarı ASLA silinmez
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(savedPortfolio);
    expect(readSessionVaultKey()).toBe("ABCD-EFGH-JKLM-NPQR");

    // Tek dokunuşla "Göster" butonu tutarları geri açar
    const showBtn = host.querySelector<HTMLButtonElement>('[data-testid="vault-autolock-show-btn"]');
    expect(showBtn).not.toBeNull();
    act(() => {
      showBtn!.click();
    });

    expect(host.querySelector('[data-testid="masked-flag"]')?.textContent).toBe("false");
    expect(host.querySelector('[data-testid="locked-flag"]')?.textContent).toBe("false");
    expect(host.querySelector('[data-privacy-masked="false"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="vault-autolock-banner"]')).toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(savedPortfolio);
    expect(readSessionVaultKey()).toBe("ABCD-EFGH-JKLM-NPQR");
  });

  it("Şimdi Gizle / Kilitle düğmesi de oturumu silmeden tutarları gizler ve onay bandı gösterir", () => {
    const savedPortfolio = JSON.stringify({ deviceId: "dev-2", holdings: [{ id: "h2", symbol: "AAPL" }] });
    window.localStorage.setItem(STORAGE_KEY, savedPortfolio);
    writeSessionVaultKey("WXYZ-2345-6789-ABCD");

    const { host } = mountElement(
      createElement(
        PrivacyProvider,
        { defaultPrivate: false },
        createElement(ActionToastProvider, null, createElement(PrivacyAutoLockHarness)),
      ),
    );

    const lockNowBtn = host.querySelector<HTMLButtonElement>('[data-testid="vault-lock-now-btn"]');
    expect(lockNowBtn).not.toBeNull();

    act(() => {
      lockNowBtn!.click();
    });

    expect(host.querySelector('[data-privacy-masked="true"]')?.textContent).toBe("****");
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(savedPortfolio);
    expect(readSessionVaultKey()).toBe("WXYZ-2345-6789-ABCD");
    expect(host.querySelector('[data-testid="action-toast-banner"]')).not.toBeNull();
  });
});
