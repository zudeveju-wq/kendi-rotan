// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHUNK_RELOAD_FLAG_KEY,
  SW_UPDATE_RELOAD_FLAG_KEY,
  attemptOneTimeChunkReload,
  attemptOneTimeSwUpdateReload,
  registerAndMonitorServiceWorker,
} from "@/components/pwa/swLifecycle";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => Array.from(map.keys())[index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, String(value));
    },
  };
}

describe("SW ve Chunk yenileme bayragi (T-K3, V17, V21)", () => {
  const originalSw = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");

  afterEach(() => {
    if (originalSw) {
      Object.defineProperty(navigator, "serviceWorker", originalSw);
    }
    vi.restoreAllMocks();
  });

  it("T-K3 / V17: SW yenileme bayragi kimlige baglidir; yeni yayinda tekrar yeniler, ayni kimlikte donguyu engeller", () => {
    const storage = createMemoryStorage();
    const reload = vi.fn();

    // Eski K-3 hatasi: bayrak "1" olarak kaldiginda ikinci yayinda yenilemiyordu
    storage.setItem(SW_UPDATE_RELOAD_FLAG_KEY, "1");
    expect(attemptOneTimeSwUpdateReload(storage, reload, "buildA1")).toBe(true);
    expect(storage.getItem(SW_UPDATE_RELOAD_FLAG_KEY)).toBe("buildA1");
    expect(reload).toHaveBeenCalledTimes(1);

    // Ayni kimlikte ikinci yenileme engellenir
    expect(attemptOneTimeSwUpdateReload(storage, reload, "buildA1")).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // Ikinci ardisik yayinda kimlik degisince politika tekrar calisir
    expect(attemptOneTimeSwUpdateReload(storage, reload, "buildB2")).toBe(true);
    expect(storage.getItem(SW_UPDATE_RELOAD_FLAG_KEY)).toBe("buildB2");
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("T-K3: Chunk yenileme bayragi kimlige baglidir; yeni kimlikte gecerli olur, ayni kimlikte engeller", () => {
    const storage = createMemoryStorage();
    const reload = vi.fn();

    storage.setItem(CHUNK_RELOAD_FLAG_KEY, "1");
    expect(attemptOneTimeChunkReload(storage, reload, "buildA1")).toBe(true);
    expect(storage.getItem(CHUNK_RELOAD_FLAG_KEY)).toBe("buildA1");
    expect(reload).toHaveBeenCalledTimes(1);

    expect(attemptOneTimeChunkReload(storage, reload, "buildA1")).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    expect(attemptOneTimeChunkReload(storage, reload, "buildB2")).toBe(true);
    expect(storage.getItem(CHUNK_RELOAD_FLAG_KEY)).toBe("buildB2");
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("V21 / Davranis 9: controllerchange dogrudan yenilemez, yalniz onControllerChange geri cagrisini tetikler", () => {
    const listeners = new Map<string, Set<EventListener>>();
    const mockSw = {
      controller: { scriptURL: "/sw.js?v=buildA1" },
      register: vi.fn(async () => ({
        waiting: null,
        installing: null,
        update: vi.fn(async () => undefined),
        addEventListener: vi.fn(),
      })),
      addEventListener: (type: string, cb: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(cb);
      },
      removeEventListener: (type: string, cb: EventListener) => {
        listeners.get(type)?.delete(cb);
      },
    };
    Object.defineProperty(navigator, "serviceWorker", { value: mockSw, configurable: true });

    const onControllerChange = vi.fn();
    window.sessionStorage.removeItem(SW_UPDATE_RELOAD_FLAG_KEY);
    const cleanup = registerAndMonitorServiceWorker("buildA1", { onControllerChange });

    listeners.get("controllerchange")?.forEach((fn) => fn(new Event("controllerchange")));

    expect(onControllerChange).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(SW_UPDATE_RELOAD_FLAG_KEY)).toBeNull();
    cleanup();
  });
});
