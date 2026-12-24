// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { executeConflictUseDevice, type DriveContinuePrompt } from "@/components/backup/driveContinueExecution";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { resetDriveSyncLockForTests } from "@/components/backup/driveSyncLock";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { clearGoogleDriveToken } from "@/lib/backup/googleDriveAuth";

function makeState(symbol: string, costTry: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "22222222-2222-4222-8222-222222222222",
    holdings: [{
      id: `h-${symbol.toLowerCase()}`, symbol, name: symbol, assetClass: "BIST",
      quantity: "10", costTry, currency: "TRY", marketValueTry: costTry, unitPrice: "10",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-23T10:00:00.000Z", trades: [],
    }],
  };
}

function collectSrcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue;
      out.push(...collectSrcFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("KR-DRIVE-DEVAM-01-EK8 · Bölüm B (Tek çıkış kapısı ve mimari kilit)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearDriveSyncTracking();
    clearGoogleDriveToken();
    lockDriveSessionPassphrase();
    resetDriveSyncLockForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("B1: executeConflictUseDevice, pendingEncryptionRequest açıkken düz metin POST atamaz", async () => {
    const localState = makeState("THYAO", "1000");
    const remoteState = makeState("ASELS", "2000");
    const remoteEnv = await createBackupEnvelope(remoteState, {
      now: new Date("2026-12-23T12:00:00.000Z"),
      driveChain: { fileId: "file_ek8_b1_01", parentFileId: null, parentChecksumSha256: null },
    });
    const remoteBody = serializeBackupEnvelope(remoteEnv);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ pendingEncryptionRequest: true, e2eeEnabled: false });

    let postCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/drive/refresh") return new Response(JSON.stringify({ accessToken: "tok-b1", expiresIn: 3600 }), { status: 200 });
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({
          files: [{ id: "file_ek8_b1_01", name: "kendi-rotan-yedek-v-file_ek8_b1_01.json", modifiedTime: "2026-12-23T12:00:00.000Z" }],
        }), { status: 200 });
      }
      if (url.includes("alt=media")) return new Response(remoteBody, { status: 200 });
      if (url.includes("generateIds")) return new Response(JSON.stringify({ ids: ["file_ek8_b1_02"] }), { status: 200 });
      if (init?.method === "POST" && url.includes("uploadType=multipart")) {
        postCalls += 1;
        return new Response(JSON.stringify({ id: "file_ek8_b1_02", modifiedTime: "2026-12-23T12:05:00.000Z" }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const prompt: DriveContinuePrompt = {
      remoteFileId: "file_ek8_b1_01",
      remoteModifiedTime: "2026-12-23T12:00:00.000Z",
      remoteChecksum: remoteEnv.checksumSha256,
      remoteExportedAt: remoteEnv.exportedAt,
      remoteMode: "standard_plain",
      remoteHasEncryptedHistory: false,
      remoteAncestors: [],
      localUpdatedAt: "2026-12-23T12:01:00.000Z",
      capturedContentFingerprint: null,
      capturedEpoch: readDriveSyncMeta().syncSessionEpoch ?? 0,
      capturedChangeSeq: readDriveSyncMeta().pendingChangeSeq ?? 0,
      capturedAdoptionSeq: 0,
      capturedExpectedRaw: window.localStorage.getItem(STORAGE_KEY),
    };

    const res = await executeConflictUseDevice({ prompt, stateRef: { current: localState } });
    expect(res.status).not.toBe("done");
    expect(postCalls).toBe(0);
  });

  it("B2: Otomatik düz metin paket hazırlanırken pendingEncryptionRequest açılırsa POST öncesi tek çıkış kapısı durdurur", async () => {
    const localState = makeState("THYAO", "1000");
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    writeDriveAutoSyncEnabled(true);

    let postCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("spaces=appDataFolder")) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url.includes("generateIds")) {
        // Hazırlık sürerken kullanıcı başka akışta şifreli yedek ister
        updateDriveSyncMeta({ pendingEncryptionRequest: true, e2eeSyncPaused: true });
        return new Response(JSON.stringify({ ids: ["file_ek8_b2_01"] }), { status: 200 });
      }
      if (init?.method === "POST" && url.includes("uploadType=multipart")) {
        postCalls += 1;
        return new Response(JSON.stringify({ id: "file_ek8_b2_01", modifiedTime: "2026-12-23T12:10:00.000Z" }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });

    const res = await runDriveAutoPush(localState, "tok-b2");
    expect(res.pushed).toBe(false);
    expect(postCalls).toBe(0);
  });

  it("B3 (Mimari kilit): src/ içinde uploadBackupToDrive yalnız 3 yetkili çağırandan çağrılabilir", () => {
    const srcRoot = path.resolve(process.cwd(), "src");
    const allowed = new Set([
      "src/lib/backup/googleDriveBackup.ts",
      "src/components/backup/driveAutoSyncEngine.ts",
      "src/components/backup/driveManualBackupActions.ts",
      "src/components/backup/driveContinueExecution.ts",
    ]);
    const callers: string[] = [];
    for (const file of collectSrcFiles(srcRoot)) {
      const content = fs.readFileSync(file, "utf8");
      if (/\buploadBackupToDrive\s*\(/.test(content)) {
        const rel = path.relative(process.cwd(), file).replace(/\\/g, "/");
        callers.push(rel);
      }
    }
    const unauthorized = callers.filter((f) => !allowed.has(f));
    expect(unauthorized, `Yetkisiz uploadBackupToDrive çağrısı: ${unauthorized.join(", ")}`).toEqual([]);
    expect(callers.filter((f) => f !== "src/lib/backup/googleDriveBackup.ts").sort()).toEqual([
      "src/components/backup/driveAutoSyncEngine.ts",
      "src/components/backup/driveContinueExecution.ts",
      "src/components/backup/driveManualBackupActions.ts",
    ]);
  });

  it("C1 (Tohum 3310 bulgusu · K3): eşitleme kapalıyken kayıt eklenip eşitleme açılınca dirtyAt işaretlenir", () => {
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      dirtyAt: null,
      lastAutoSyncAt: "2026-12-23T12:00:00.000Z",
      lastKnownRemoteModifiedAt: "2026-12-23T12:00:00.000Z",
    });
    writeDriveAutoSyncEnabled(false);
    // Eşitleme kapalıyken kullanıcı kayıt ekler (localUpdatedAt ilerler)
    updateDriveSyncMeta({ localUpdatedAt: "2026-12-23T12:05:00.000Z" });
    expect(readDriveSyncMeta().dirtyAt).toBeNull();
    // Kullanıcı eşitlemeyi yeniden açınca bekleyen kayıt dirtyAt ile işaretlenir
    writeDriveAutoSyncEnabled(true);
    expect(readDriveSyncMeta().dirtyAt).toBe("2026-12-23T12:05:00.000Z");
  });
});
