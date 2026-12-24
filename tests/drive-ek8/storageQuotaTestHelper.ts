import { STORAGE_KEY } from "@/components/dashboard/portfolioStoreDefaults";

export interface StorageQuotaController {
  setActive: (enabled: boolean) => void;
  writeDirect: (key: string, value: string) => void;
  restore: () => void;
}

/**
 * EK10 Madde 2: happy-dom localStorage.setItem'i ornek uzerinde bagladigi icin
 * prototip degil dogrudan window.localStorage nesnesi uzerinde yalniz hedef anahtara
 * kota hatasi uygular ve kurulumda gercekten hata verip ham kaydi bozmadigini dogrular.
 */
export function installStorageQuotaGuard(
  options?: { targetKey?: string; initiallyActive?: boolean },
): StorageQuotaController {
  const targetKey = options?.targetKey ?? STORAGE_KEY;
  const storage = window.localStorage;
  const hadOwn = Object.prototype.hasOwnProperty.call(storage, "setItem");
  const origDesc = hadOwn ? Object.getOwnPropertyDescriptor(storage, "setItem") : undefined;
  const origSetItem = storage.setItem.bind(storage);

  let active = options?.initiallyActive ?? true;
  const patchedSetItem = (key: string, value: string): void => {
    if (active && key === targetKey) {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    }
    origSetItem(key, value);
  };

  Object.defineProperty(storage, "setItem", {
    configurable: true,
    writable: true,
    value: patchedSetItem,
  });

  // Kendini dogrulama: aktifken deneme yazmasi mutlaka hata vermeli ve ham kayit degismemeli
  const prevActive = active;
  active = true;
  const rawBefore = storage.getItem(targetKey);
  let threw = false;
  try {
    storage.setItem(targetKey, "__ek10_quota_self_check__");
  } catch {
    threw = true;
  }
  const rawAfter = storage.getItem(targetKey);
  active = prevActive;

  const restoreSetItem = () => {
    if (origDesc) {
      Object.defineProperty(storage, "setItem", origDesc);
    } else {
      Object.defineProperty(storage, "setItem", {
        configurable: true,
        writable: true,
        value: origSetItem,
      });
    }
  };

  if (!threw || rawAfter !== rawBefore) {
    restoreSetItem();
    throw new Error(
      `Kota testi kendini dogrulayamadi (threw=${String(threw)}, rawChanged=${String(rawAfter !== rawBefore)})`,
    );
  }

  return {
    setActive(enabled: boolean) {
      active = enabled;
    },
    writeDirect(key: string, value: string) {
      origSetItem(key, value);
    },
    restore() {
      active = false;
      restoreSetItem();
    },
  };
}
