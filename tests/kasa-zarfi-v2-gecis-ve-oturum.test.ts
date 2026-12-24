// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveAndFileBackupCard } from "@/components/backup/DriveAndFileBackupCard";
import { VaultRecoverySetupPreview } from "@/components/backup/VaultRecoverySetupPreview";
import { DRIVE_LAST_BACKUP_STORAGE_KEY } from "@/components/backup/backupUiHelpers";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { buildDriveBackupPayload } from "@/components/backup/driveBackupFlowHelpers";
import {
  getUnlockedDriveSessionPassphrase,
  isDriveSessionUnlocked,
  lockDriveSessionPassphrase,
  setDriveSessionInactivityTimeoutForTests,
  unlockDriveSessionPassphrase,
} from "@/components/backup/driveSessionMemory";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { ActionToastProvider } from "@/components/ui/ActionToastProvider";
import {
  DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS,
  RamVaultSession,
  createVaultV2,
  exportEncryptedVaultBackup,
  importEncryptedVaultBackup,
  unlockVaultV2WithRecoveryCode,
  type Argon2idParams,
} from "@/core/crypto";
import { createAnonymousSession, type EntropySource } from "@/core/finance";
import { BLACK_BOX_STORAGE_KEY } from "@/core/observability/blackBox";
import { makePayload } from "@/lib/backup/__tests__/backupFixtures";
import { BackupError, createBackupEnvelope, serializeBackupEnvelope, stripLegacyVaultFields } from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup, decryptEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";
import {
  DRIVE_BACKUP_FILE_NAME,
  clearGoogleDriveToken,
  downloadBackupFromDrive,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import {
  assertVaultV2TargetIsolated,
  migrateEncryptedDriveV1ToVaultV2,
  migrateLegacyPlainBackupToVaultV2,
  migrateRecoveryV1ToVaultV2,
} from "@/lib/backup/vaultV2Migration";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };
const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const mounted: Array<{ host: HTMLDivElement; root: Root }> = [];

function deterministicEntropy(seedStart = 29): EntropySource {
  let cursor = seedStart;
  return {
    nextBytes(length: number): Uint8Array {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) {
        cursor = (cursor * 37 + 11) & 0xff;
        out[i] = cursor;
      }
      return out;
    },
  };
}

function makeRealState(overrides: Partial<StoredAppState> = {}): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "55555555-5555-4555-8555-555555555555",
    usdTryRate: "39.80",
    holdings: [
      {
        id: "h-e2ee-1",
        symbol: "THYAO.IS",
        name: "Türk Hava Yolları",
        assetClass: "BIST",
        currency: "TRY",
        quantity: "120",
        marketValueTry: "42000.00",
        costTry: "31000.00",
        updatedAt: "2026-12-13T10:00:00.000Z",
      },
    ],
    cashflows: [],
    ...overrides,
  };
}

function mountEl(element: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => { root.render(element); });
  return { host, root };
}

beforeEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  setDriveSessionInactivityTimeoutForTests(DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS);
  window.localStorage.clear();
  window.sessionStorage.clear();
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
});

afterEach(() => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    act(() => { entry.root.unmount(); });
    entry.host.remove();
  }
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  setDriveSessionInactivityTimeoutForTests(DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS);
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("Paket 3.2.1-1 — Eski Yedek Uyumu, Gecis ve Izolasyon (12, 13, 14, 21)", () => {
  it("12: eski recovery/v1 okunur ve yalitilmis v2 gecisinde eski kopya korunur", async () => {
    const legacySession = createAnonymousSession(deterministicEntropy(51));
    const financialData = makePayload();

    const { json: recoveryV1Json } = await exportEncryptedVaultBackup({
      deviceId: legacySession.deviceId,
      recoveryCode: legacySession.recoveryCode,
      passphrase: "EskiEkParola10!",
      payload: financialData,
      kdfParams: FAST_KDF,
    });
    const importedV1 = await importEncryptedVaultBackup<typeof financialData>(
      recoveryV1Json,
      legacySession.recoveryCode,
      { passphrase: "EskiEkParola10!" },
    );
    expect(importedV1.payload).toEqual(financialData);

    const migratedFromRecovery = await migrateRecoveryV1ToVaultV2<typeof financialData>(recoveryV1Json, {
      legacyRecoveryCode: legacySession.recoveryCode,
      legacyPassphrase: "EskiEkParola10!",
      newPassphrase: "YeniKasaParola2026!",
      kdfParams: FAST_KDF,
    });
    expect(migratedFromRecovery.preservedLegacySource).toBe(recoveryV1Json);
    const unlockedRec = await unlockVaultV2WithRecoveryCode<typeof financialData>(
      migratedFromRecovery.envelopeV2,
      migratedFromRecovery.recoveryCode,
    );
    expect(unlockedRec.payload).toEqual(financialData);

    await expect(
      migrateRecoveryV1ToVaultV2(recoveryV1Json, {
        legacyRecoveryCode: legacySession.recoveryCode,
        legacyPassphrase: "EskiEkParola10!",
        newPassphrase: "kisa",
        kdfParams: FAST_KDF,
      }),
    ).rejects.toMatchObject({ code: "INVALID_PASSPHRASE" });
  }, 15_000);

  it("13, 14: backup-e2ee/v1 ve eski duz yedek okunur, basarisiz geciste eski veri korunur", async () => {
    const financialData = makePayload();

    const driveV1Pkg = await createEncryptedDriveBackup(financialData, "DriveV1Parola10!", {
      kdfParams: FAST_KDF,
    });
    const driveV1Json = JSON.stringify(driveV1Pkg);
    const decryptedV1 = await decryptEncryptedDriveBackup(driveV1Json, "DriveV1Parola10!");
    expect(decryptedV1.payload).toEqual(stripLegacyVaultFields(financialData));

    const migratedFromDriveV1 = await migrateEncryptedDriveV1ToVaultV2(driveV1Json, {
      legacyPassphrase: "DriveV1Parola10!",
      newPassphrase: "YeniDriveV2Parola!",
      kdfParams: FAST_KDF,
    });
    expect(migratedFromDriveV1.preservedLegacySource).toBe(driveV1Json);

    const legacyPlainEnv = await createBackupEnvelope(financialData);
    const legacyPlainJson = serializeBackupEnvelope(legacyPlainEnv);
    const migratedFromPlain = await migrateLegacyPlainBackupToVaultV2(legacyPlainJson, {
      newPassphrase: "DuzdenSifreli2026!",
      kdfParams: FAST_KDF,
    });
    expect(migratedFromPlain.preservedLegacySource).toBe(legacyPlainJson);

    await expect(
      migrateEncryptedDriveV1ToVaultV2(driveV1Json, {
        legacyPassphrase: "YanlisParola10!",
        kdfParams: FAST_KDF,
      }),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });
    expect((await decryptEncryptedDriveBackup(driveV1Json, "DriveV1Parola10!")).payload).toEqual(
      stripLegacyVaultFields(financialData),
    );
  }, 15_000);

  it("21: v2 icerigi eski ortak Drive dosyasina veya ortak yerel depoya yazilamaz", async () => {
    const v2 = await createVaultV2({
      payload: makePayload(),
      passphrase: "IzolasyonParola2026!",
      kdfParams: FAST_KDF,
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(uploadBackupToDrive("ya29.tok", v2.envelope, { writeGate: { startedEpoch: 0, intent: "manual_encrypted" } })).rejects.toMatchObject({
      code: "UNSUPPORTED_VERSION",
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    expect(() => assertVaultV2TargetIsolated(DRIVE_BACKUP_FILE_NAME)).toThrow(BackupError);
    expect(() => assertVaultV2TargetIsolated("kendi_rotan_state_v1")).toThrow(BackupError);
    expect(() => assertVaultV2TargetIsolated("kr-v2-isolated-synthetic-target")).not.toThrow();
  });
});

describe("Paket 3.2.1-1 — Iki Modlu Drive Korumasi (B Secenegi) ve Hata Korumasi (15, 16, 22)", () => {
  it("15, 16: E2EE aktifken manuel/otomatik sifresiz yukleme sifir ag istegiyle engellenir; bos Standart hedefte parolasiz yedekleme calisir", async () => {
    const state = makeRealState();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // Kisa parola veya requireEncrypted bayragi reddedilir; Standart modda duz zarf uretilir
    await expect(buildDriveBackupPayload(state, "", { requireEncrypted: true })).rejects.toMatchObject({
      code: "PASSPHRASE_REQUIRED",
    });
    await expect(buildDriveBackupPayload(state, "123456789")).rejects.toMatchObject({ code: "INVALID_PASSPHRASE" });
    const stdPkg = await buildDriveBackupPayload(state, "");
    expect("format" in stdPkg && stdPkg.format).toBe("kendi-rotan/backup/v2");

    // 15: E2EE aktifken UI manuel tiklamada parolasiz yukleme engellenir, parola alani acilir, alert gosterilir
    updateDriveSyncMeta({ e2eeEnabled: true, e2eeSyncPaused: false });
    const { host } = mountEl(
      createElement(ActionToastProvider, null, createElement(DriveAndFileBackupCard, { state, onRestoreState: vi.fn() })),
    );
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="drive-backup-btn"]')!.click();
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="drive-e2ee-passphrase-input"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="backup-error-banner"]')?.textContent).toContain("kasa parolanızı girin");

    // 16: E2EE aktifken otomatik Drive senkronu sifresiz yazmaz, duraklatir ve dirtyAt'i korur
    writeDriveAutoSyncEnabled(true);
    const autoRes = await runDriveAutoPush(state, "ya29.auto");
    expect(autoRes).toEqual({ pushed: false, savedAt: null, pausedReason: "e2ee_passphrase_required" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(readDriveSyncMeta().e2eeEnabled).toBe(true);
    expect(readDriveSyncMeta().e2eeSyncPaused).toBe(true);
    expect(readDriveSyncMeta().dirtyAt).not.toBeNull();
  });

  it("22: basarisiz yedeklemede gecerli uzak yedek ve yerel veriler korunur", async () => {
    const state = makeRealState();
    window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(state));
    window.localStorage.setItem(DRIVE_LAST_BACKUP_STORAGE_KEY, "2026-12-12T10:00:00.000Z");

    const remoteBefore = JSON.stringify(
      await createEncryptedDriveBackup(makePayload(), "UzakYedekParola10!", { kdfParams: FAST_KDF }),
    );
    let remoteStored = remoteBefore;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/upload/drive/v3/files") && (init?.method === "POST" || init?.method === "PATCH")) {
        return new Response("upstream failure", { status: 500 });
      }
      if (url.includes("spaces=appDataFolder")) {
        return new Response(
          JSON.stringify({ files: [{ id: "drive_keep_1", modifiedTime: "2026-12-12T10:00:00.000Z" }] }),
          { status: 200 },
        );
      }
      if (url.includes("alt=media")) {
        return new Response(remoteStored, { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const pkg = await createEncryptedDriveBackup(state, "UzakYedekParola10!", { kdfParams: FAST_KDF });
    // Mevcut uzak yedek varken tek dosya uzerine PATCH durdurulur; mevcut uzak yedek ve yerel veri korunur
    await expect(uploadBackupToDrive("ya29.tok", pkg, { writeGate: { startedEpoch: 0, intent: "manual_encrypted" } })).rejects.toMatchObject({ code: "REMOTE_OVERWRITE_BLOCKED" });

    // Yerel durum, son yedek tarihi ve uzak yedek degismeden korunur
    expect(window.localStorage.getItem("kendi_rotan_state_v1")).toBe(JSON.stringify(state));
    expect(window.localStorage.getItem(DRIVE_LAST_BACKUP_STORAGE_KEY)).toBe("2026-12-12T10:00:00.000Z");
    const restoredRemote = await downloadBackupFromDrive("ya29.tok", { passphrase: "UzakYedekParola10!" });
    expect(restoredRemote.payload).toEqual(stripLegacyVaultFields(makePayload()));
    remoteStored = "";
    expect(remoteStored).toBe("");
  });
});

describe("Paket 3.2.1-1 — Oturum Kilidi, Sifir Kalici Sir ve Kurtarma Deneyimi (17, 18, 19, 24, 25)", () => {
  it("17, 18, 19: kilitsiz RAM oturumunda tekrar parola istenmez, kilit/zaman asiminda erisim kapanir, sirlar depoya/gunluge yazilmaz", async () => {
    const passphrase = "OturumGizliParola#2026";
    const created = await createVaultV2({
      payload: { rev: 1, total: "100000.00" },
      passphrase,
      kdfParams: FAST_KDF,
    });
    const session = new RamVaultSession({ inactivityTimeoutMs: 5_000 });
    session.unlock(created.sessionKey, 1_000);
    expect(session.isUnlocked(2_000)).toBe(true);

    // 17: Kilitsiz oturumda tekrar parola olmadan yeni revizyon sifreleme ve cozme
    const rev2 = await session.sealRevision({ rev: 2, total: "125000.00" }, { nowMs: 3_000 });
    expect(rev2.parentRevisionId).toBe(created.envelope.revisionId);
    const decryptedRev2 = await session.decryptEnvelope<{ rev: number; total: string }>(rev2, 4_000);
    expect(decryptedRev2.payload).toEqual({ rev: 2, total: "125000.00" });

    // 18: Hareketsizlik zaman asimi oturumu kapatir
    expect(session.isUnlocked(9_500)).toBe(false);
    await expect(session.sealRevision({ rev: 3 }, { nowMs: 9_600 })).rejects.toMatchObject({
      code: "SESSION_LOCKED",
    });

    // Manuel kilitleme de erisimi kapatir (hem RamVaultSession hem Drive RAM oturumu)
    session.unlock(created.sessionKey, 10_000);
    session.lock();
    expect(session.isUnlocked(10_001)).toBe(false);

    unlockDriveSessionPassphrase(passphrase, 10_000);
    expect(isDriveSessionUnlocked(10_500)).toBe(true);
    expect(getUnlockedDriveSessionPassphrase(10_500)).toBe(passphrase);
    lockDriveSessionPassphrase();
    expect(isDriveSessionUnlocked(10_600)).toBe(false);

    // 19: Acik DEK, parola ve kurtarma kodu localStorage, sessionStorage veya blackBox gunlugune yazilmaz
    const allPersisted = JSON.stringify({
      local: { ...window.localStorage },
      session: { ...window.sessionStorage },
      blackBox: window.localStorage.getItem(BLACK_BOX_STORAGE_KEY),
    });
    expect(allPersisted).not.toContain(passphrase);
    expect(allPersisted).not.toContain(created.recoveryCode);
    expect(created.sessionKey.dekKey.extractable).toBe(false);
  });

  it("24, 25: yalitilmis kurtarma kodu kurulumu sade Turkce ile calisir ve ortak depoya/Drive'a dokunmaz", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onConfirmSaved = vi.fn();
    const { host } = mountEl(createElement(VaultRecoverySetupPreview, { onConfirmSaved }));

    expect(host.textContent).toContain("Google hesabıyla bulunur");
    expect(host.textContent).toContain("kasa parolanızla veya bu kurtarma koduyla açabilirsiniz");
    expect(host.textContent).toContain("kaybolursa verileriniz kurtarılamaz");
    expect(host.textContent).not.toMatch(/Argon2id|HKDF|AAD|DEK/);

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="vault-recovery-generate-btn"]')!.click();
    });
    const codeText = host.querySelector('[data-testid="vault-recovery-code-value"]')?.textContent ?? "";
    expect(codeText).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);

    const continueBtn = host.querySelector<HTMLButtonElement>('[data-testid="vault-recovery-continue-btn"]')!;
    expect(continueBtn.disabled).toBe(true);

    await act(async () => {
      host.querySelector<HTMLInputElement>('[data-testid="vault-recovery-confirm-checkbox"]')!.click();
    });
    expect(continueBtn.disabled).toBe(false);

    await act(async () => {
      continueBtn.click();
    });
    expect(onConfirmSaved).toHaveBeenCalledWith(codeText);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
