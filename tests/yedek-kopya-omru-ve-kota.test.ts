// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRIVE_CONFLICT_COPY_STORAGE_KEY } from "@/components/backup/driveAutoSyncState";
import {
  MAX_DRIVE_CONFLICT_COPIES,
  markDriveConflictCopiesResolved,
  readDriveConflictCopies,
  recordDriveConflictLoadedState,
  saveDriveConflictCopy,
} from "@/components/backup/driveConflictCopy";
import { buildRestoreSemanticSignature } from "@/components/backup/driveRestoreGuards";
import { isStorageQuotaExceededError } from "@/components/backup/storageQuotaHelper";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import { writeStoredAppState } from "@/components/dashboard/portfolioStoreStorage";
import { usePortfolioStore } from "@/components/dashboard/usePortfolioStore";
import { markVersionStale, resetVersionSignalForTests } from "@/components/pwa/versionStaleSignal";

function makeStateWithExpense(id: string, amount: string, note: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    cashflows: [
      {
        id,
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount,
        currency: "TRY",
        flowDate: "2026-12-20",
        isRecurring: false,
        note,
      },
    ],
  };
}

function makeQuotaError(): Error {
  const err = new Error("QuotaExceededError: storage full");
  err.name = "QuotaExceededError";
  return err;
}

describe("KR-DRIVE-FARK-01 — Son 3 Kopya, Kota Yer Açma ve İki Sekme (L7–L11, L14)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetVersionSignalForTests();
  });

  afterEach(() => {
    resetVersionSignalForTests();
    vi.restoreAllMocks();
  });

  it("L7: çakışma 1 kapanır, 2–4'te kopyalar alınır → 2, 3, sonra yine 3 kopya; en eski kapanmış gider", () => {
    expect(saveDriveConflictCopy(makeStateWithExpense("cf-1", "11.00", "C1")).saved).toBe(true);
    markDriveConflictCopiesResolved();
    expect(readDriveConflictCopies()).toHaveLength(1);

    expect(saveDriveConflictCopy(makeStateWithExpense("cf-2", "22.00", "C2")).saved).toBe(true);
    markDriveConflictCopiesResolved();
    expect(readDriveConflictCopies()).toHaveLength(2);

    expect(saveDriveConflictCopy(makeStateWithExpense("cf-3", "33.00", "C3")).saved).toBe(true);
    markDriveConflictCopiesResolved();
    expect(readDriveConflictCopies()).toHaveLength(3);

    expect(saveDriveConflictCopy(makeStateWithExpense("cf-4", "44.00", "C4")).saved).toBe(true);
    const copies = readDriveConflictCopies();
    expect(copies).toHaveLength(MAX_DRIVE_CONFLICT_COPIES);
    expect(copies.map((c) => c.state.cashflows[0]?.amount)).toEqual(["22.00", "33.00", "44.00"]);
  });

  it("L8: süren çakışmanın 3 kopyası varken yeni yükleme reddedilir; üç kopya aynen kalır", () => {
    expect(saveDriveConflictCopy(makeStateWithExpense("cf-1", "10.00", "A1")).saved).toBe(true);
    expect(saveDriveConflictCopy(makeStateWithExpense("cf-2", "20.00", "A2")).saved).toBe(true);
    expect(saveDriveConflictCopy(makeStateWithExpense("cf-3", "30.00", "A3")).saved).toBe(true);

    const fourth = saveDriveConflictCopy(makeStateWithExpense("cf-4", "40.00", "A4"));
    expect(fourth).toEqual({ saved: false, savedAt: null, reason: "limit_reached" });
    expect(readDriveConflictCopies().map((c) => c.state.cashflows[0]?.amount)).toEqual([
      "10.00",
      "20.00",
      "30.00",
    ]);
  });

  it("L9 + sonraki adım: 1 süren + 2 kapanmış kopyada kota hatası → (a) yeni gider, (b) yeni kopya yazılır; süren kopya durur", () => {
    // 2 kapanmis + 1 suren kopya kur
    saveDriveConflictCopy(makeStateWithExpense("cf-r1", "11.00", "Kapanmis-1"));
    saveDriveConflictCopy(makeStateWithExpense("cf-r2", "22.00", "Kapanmis-2"));
    markDriveConflictCopiesResolved();
    saveDriveConflictCopy(makeStateWithExpense("cf-a1", "33.00", "Suren-1"));
    expect(readDriveConflictCopies()).toHaveLength(3);

    // (a) Yeni gider yazarken ilk STORAGE_KEY setItem kota hatasi verir; 1 kapanmis kopya silinip yeniden denenir
    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    let mainQuotaThrows = 1;
    const spyA = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === STORAGE_KEY && mainQuotaThrows > 0) {
        mainQuotaThrows -= 1;
        throw makeQuotaError();
      }
      return origSetItem(k, v);
    });
    const writeRes = writeStoredAppState(makeStateWithExpense("cf-new", "99.00", "Yeni-Gider"));
    spyA.mockRestore();

    expect(writeRes.written).toBe(true);
    const afterA = readDriveConflictCopies();
    expect(afterA.map((c) => c.state.cashflows[0]?.amount)).toEqual(["22.00", "33.00"]);

    // (b) Yeni koruma kopyasi yazarken ilk DRIVE_CONFLICT_COPY_STORAGE_KEY setItem kota hatasi verir
    let copyQuotaThrows = 1;
    const spyB = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === DRIVE_CONFLICT_COPY_STORAGE_KEY && copyQuotaThrows > 0) {
        copyQuotaThrows -= 1;
        throw makeQuotaError();
      }
      return origSetItem(k, v);
    });
    const copyRes = saveDriveConflictCopy(makeStateWithExpense("cf-a2", "44.00", "Suren-2"));
    spyB.mockRestore();

    expect(copyRes.saved).toBe(true);
    expect(readDriveConflictCopies().map((c) => c.state.cashflows[0]?.amount)).toEqual(["33.00", "44.00"]);

    // Kapanmis kopya kalmadi; tekrar kota hatasinda gider yazilamaz ama suren kopyalar durur
    const spyFull = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === STORAGE_KEY) throw makeQuotaError();
      return origSetItem(k, v);
    });
    const blockedRes = writeStoredAppState(makeStateWithExpense("cf-fail", "55.00", "Sigmayan"));
    spyFull.mockRestore();
    expect(blockedRes.written).toBe(false);
    expect(readDriveConflictCopies().map((c) => c.state.cashflows[0]?.amount)).toEqual(["33.00", "44.00"]);
  });

  it("L10: kota dışı retlerde (başka sekme, eski sürüm, okunamayan kayıt) kopya silinmez; kota yeniden denemesi arası başka sekme ezilmez", () => {
    saveDriveConflictCopy(makeStateWithExpense("cf-r1", "11.00", "Kapanmis-1"));
    saveDriveConflictCopy(makeStateWithExpense("cf-r2", "22.00", "Kapanmis-2"));
    markDriveConflictCopiesResolved();

    // 1) Baska sekme yazmis (expectedRaw uyusmazligi)
    const initialWrite = writeStoredAppState(makeStateWithExpense("cf-tab1", "100.00", "Sekme1"));
    expect(initialWrite.written).toBe(true);
    const concurrentRes = writeStoredAppState(makeStateWithExpense("cf-tab2", "200.00", "Sekme2"), {
      expectedRaw: "eski-raw",
    });
    expect(concurrentRes.written).toBe(false);
    expect(concurrentRes.blockedConcurrentChange).toBe(true);
    expect(readDriveConflictCopies()).toHaveLength(2);

    // 2) Eski surum engeli
    markVersionStale("build-yeni-999");
    const staleRes = writeStoredAppState(makeStateWithExpense("cf-s", "300.00", "EskiSurum"));
    resetVersionSignalForTests();
    expect(staleRes.written).toBe(false);
    expect(staleRes.blockedStaleVersion).toBe(true);
    expect(readDriveConflictCopies()).toHaveLength(2);

    // 3) Okunamayan kayit engeli
    window.localStorage.setItem(STORAGE_KEY, "{bozuk-json");
    const corruptRes = writeStoredAppState(makeStateWithExpense("cf-c", "400.00", "BozukUstu"));
    expect(corruptRes.written).toBe(false);
    expect(corruptRes.blockedCorruptOverwrite).toBe(true);
    expect(readDriveConflictCopies()).toHaveLength(2);

    // 3b) setItem kota disi bir hata verirse (kasa veya koruma kopyasi) hicbir kopya silinmez
    window.localStorage.removeItem(STORAGE_KEY);
    const realSetItem = window.localStorage.setItem.bind(window.localStorage);
    for (const failingKey of [STORAGE_KEY, DRIVE_CONFLICT_COPY_STORAGE_KEY]) {
      let failures = 1;
      const deniedSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
        if (k === failingKey && failures > 0) {
          failures -= 1;
          throw new DOMException("Erisim reddedildi", "SecurityError");
        }
        return realSetItem(k, v);
      });
      const denied = makeStateWithExpense("cf-d", "500.00", "Reddedilen");
      const ok = failingKey === STORAGE_KEY ? writeStoredAppState(denied).written : saveDriveConflictCopy(denied).saved;
      deniedSpy.mockRestore();
      expect(ok, failingKey).toBe(false);
      expect(readDriveConflictCopies().map((c) => c.state.cashflows[0]?.amount), failingKey).toEqual(["11.00", "22.00"]);
    }

    // 4) Kota yeniden denemesi arasinda baska sekme yazarsa baska sekmenin kaydi ezilmez
    window.localStorage.removeItem(STORAGE_KEY);
    const baseWrite = writeStoredAppState(makeStateWithExpense("cf-base", "50.00", "Taban"));
    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    const otherTabRaw = JSON.stringify(makeStateWithExpense("cf-other", "777.00", "DigerSekme"));
    let firstQuota = true;
    const raceSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === STORAGE_KEY && firstQuota) {
        firstQuota = false;
        origSetItem(STORAGE_KEY, otherTabRaw);
        throw makeQuotaError();
      }
      return origSetItem(k, v);
    });
    const raceRes = writeStoredAppState(makeStateWithExpense("cf-mine", "888.00", "Benim"), {
      expectedRaw: baseWrite.serialized,
    });
    raceSpy.mockRestore();
    expect(raceRes.written).toBe(false);
    expect(raceRes.blockedConcurrentChange).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(otherTabRaw);
    expect(readDriveConflictCopies()).toHaveLength(2);

    // 5) C1: expectedRaw VERILMEDEN de kota ile yeniden deneme arasinda baska sekme yazarsa
    // kopya silinmeden once yakalanir; baska sekmenin kaydi da kopyalar da aynen kalir
    window.localStorage.removeItem(STORAGE_KEY);
    writeStoredAppState(makeStateWithExpense("cf-base-noexp", "51.00", "Taban2"));
    const otherTabRaw2 = JSON.stringify(makeStateWithExpense("cf-other-2", "778.00", "DigerSekme2"));
    let firstQuotaNoExp = true;
    const raceSpy2 = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === STORAGE_KEY && firstQuotaNoExp) {
        firstQuotaNoExp = false;
        origSetItem(STORAGE_KEY, otherTabRaw2);
        throw makeQuotaError();
      }
      return origSetItem(k, v);
    });
    const raceRes2 = writeStoredAppState(makeStateWithExpense("cf-mine-2", "889.00", "Benim2"));
    raceSpy2.mockRestore();
    expect(raceRes2.written).toBe(false);
    expect(raceRes2.blockedConcurrentChange).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(otherTabRaw2);
    expect(readDriveConflictCopies().map((c) => c.state.cashflows[0]?.amount)).toEqual(["11.00", "22.00"]);

    // 6) C8: mesajda "quota" gecse bile hata adi/kodu kota degilse kota sayilmaz, kopya silinmez
    expect(isStorageQuotaExceededError(new Error("Custom quota text without name or code"))).toBe(false);
    expect(isStorageQuotaExceededError(makeQuotaError())).toBe(true);
    expect(isStorageQuotaExceededError({ code: 22 })).toBe(true);
    let msgQuotaOnce = true;
    const msgSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === STORAGE_KEY && msgQuotaOnce) {
        msgQuotaOnce = false;
        throw new Error("fake quota message");
      }
      return origSetItem(k, v);
    });
    const msgRes = writeStoredAppState(makeStateWithExpense("cf-msg", "91.00", "Mesaj"));
    msgSpy.mockRestore();
    expect(msgRes.written).toBe(false);
    expect(readDriveConflictCopies().map((c) => c.state.cashflows[0]?.amount)).toEqual(["11.00", "22.00"]);
  });

  it("C1 (genel kasa yolu) + C3: genel yazmada kota yarışı başka sekmenin kaydını benimser; C3 varlık alanlarını imzaya katar", () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    saveDriveConflictCopy(makeStateWithExpense("cf-r1", "11.00", "Kapanmis-1"));
    markDriveConflictCopiesResolved();
    const initial = makeStateWithExpense("cf-init", "40.00", "Ilk");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));

    let storeRef!: ReturnType<typeof usePortfolioStore>;
    function Probe() {
      storeRef = usePortfolioStore();
      return null;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => { root.render(createElement(Probe)); });

    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    const otherTabState = makeStateWithExpense("cf-other-tab", "999.00", "BaskaSekme");
    const otherTabRaw = JSON.stringify(otherTabState);
    let injected = false;
    const spy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === STORAGE_KEY && !injected) {
        injected = true;
        origSetItem(STORAGE_KEY, otherTabRaw);
        throw makeQuotaError();
      }
      return origSetItem(k, v);
    });
    act(() => {
      storeRef.addCashflow({
        flowType: "VARIABLE_EXPENSE",
        category: "FOOD",
        amount: "55.00",
        currency: "TRY",
        flowDate: "2026-12-20",
        isRecurring: false,
        note: "GenelYol",
      });
    });
    spy.mockRestore();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(otherTabRaw);
    expect(storeRef.state.cashflows.map((c) => c.id)).toEqual(["cf-other-tab"]);
    expect(readDriveConflictCopies()).toHaveLength(1);
    act(() => { root.unmount(); });
    host.remove();

    // C3: varlik adi, sinifi, para birimi degisince imza degisir; fiyat/kaynak degisince degismez
    const hBase: StoredAppState = {
      ...createDefaultState(),
      holdings: [{
        id: "h-c3", symbol: "THYAO.IS", name: "THY Eski", assetClass: "BIST", currency: "TRY",
        quantity: "10", marketValueTry: "1000.00", costTry: "800.00", updatedAt: "2026-12-01T10:00:00.000Z",
      }],
    };
    const sigBase = buildRestoreSemanticSignature(hBase);
    expect(buildRestoreSemanticSignature({
      ...hBase, holdings: [{ ...hBase.holdings[0]!, name: "THY Yeni" }],
    })).not.toBe(sigBase);
    expect(buildRestoreSemanticSignature({
      ...hBase, holdings: [{ ...hBase.holdings[0]!, assetClass: "US_EQUITY" }],
    })).not.toBe(sigBase);
    expect(buildRestoreSemanticSignature({
      ...hBase, holdings: [{ ...hBase.holdings[0]!, currency: "USD" }],
    })).not.toBe(sigBase);
    expect(buildRestoreSemanticSignature({
      ...hBase, holdings: [{ ...hBase.holdings[0]!, marketValueTry: "1500.00", priceSource: "yahoo", priceAsOf: "2026-12-21T00:00:00.000Z" }],
    })).toBe(sigBase);
  });

  it("L11: eski tekli biçim, v2 kapanmış ve v2 süren açılır; kapanmış kopyayla aynı içerik süren olur ve yer açmada silinmez", () => {
    // En eski tekli bicim
    window.localStorage.setItem(
      DRIVE_CONFLICT_COPY_STORAGE_KEY,
      JSON.stringify({
        savedAt: "2026-12-10T10:00:00.000Z",
        reason: "conflict_remote_load",
        state: makeStateWithExpense("cf-leg", "66.00", "Tekli"),
      }),
    );
    const legacyCopies = readDriveConflictCopies();
    expect(legacyCopies).toHaveLength(1);
    expect(legacyCopies[0]?.resolved).toBe(false);

    // v2 alan-siz kapanmis kopya (conflictActive: false)
    const stateSame = makeStateWithExpense("cf-same", "77.00", "AyniIcerik");
    window.localStorage.setItem(
      DRIVE_CONFLICT_COPY_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        conflictActive: false,
        lastLoadedSignature: null,
        copies: [
          { id: "old-1", savedAt: "2026-12-11T10:00:00.000Z", reason: "conflict_remote_load", state: stateSame },
        ],
      }),
    );
    expect(readDriveConflictCopies()[0]?.resolved).toBe(true);

    // Ayni icerik suren cakismada gelince yeni kopya yazilmaz, o kopya suren olur
    const promoteRes = saveDriveConflictCopy(stateSame);
    expect(promoteRes.saved).toBe(true);
    expect(promoteRes).toMatchObject({ saved: true, skipped: true });
    const afterPromote = readDriveConflictCopies();
    expect(afterPromote).toHaveLength(1);
    expect(afterPromote[0]?.resolved).toBe(false);

    // Yer acmada (kota) silinmez cunku artik suren
    const origSetItem = window.localStorage.setItem.bind(window.localStorage);
    const fullSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation((k: string, v: string) => {
      if (k === STORAGE_KEY) throw makeQuotaError();
      return origSetItem(k, v);
    });
    const res = writeStoredAppState(makeStateWithExpense("cf-x", "10.00", "X"));
    fullSpy.mockRestore();
    expect(res.written).toBe(false);
    expect(readDriveConflictCopies()).toHaveLength(1);
  });

  it("L14: iki sekme — sekme 1 kopya ekler, sekme 2 imza yazar/kapatır/ekler; sekme 1'in kopyası durur", () => {
    // Sekme 2 onceden acilmisti (bos depoyu okudu)
    expect(readDriveConflictCopies()).toHaveLength(0);

    // Sekme 1 kopya ekler
    saveDriveConflictCopy(makeStateWithExpense("cf-tab1", "111.00", "Sekme1"));

    // Sekme 2 taze okuyarak imza yazar, kapatir ve yeni kopya ekler
    recordDriveConflictLoadedState(makeStateWithExpense("cf-remote", "222.00", "Uzak"));
    expect(readDriveConflictCopies().some((c) => c.state.cashflows[0]?.amount === "111.00")).toBe(true);

    markDriveConflictCopiesResolved();
    expect(readDriveConflictCopies().some((c) => c.state.cashflows[0]?.amount === "111.00")).toBe(true);

    saveDriveConflictCopy(makeStateWithExpense("cf-tab2", "333.00", "Sekme2"));
    const finalCopies = readDriveConflictCopies();
    expect(finalCopies.map((c) => c.state.cashflows[0]?.amount)).toEqual(["111.00", "333.00"]);
  });
});
