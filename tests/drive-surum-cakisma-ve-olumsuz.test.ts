// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush, runDriveSmartPullCheck } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  markLocalDataUpdatedAt,
  readDriveSyncMeta,
  resetDriveAccountSessionMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import {
  prepareManualDriveBackupUpload,
  resolveDriveRestoreOutcome,
} from "@/components/backup/driveBackupFlowHelpers";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";
import {
  clearGoogleDriveToken,
  downloadBackupFromDrive,
  inspectRemoteDriveBackupState,
  uploadBackupToDrive,
} from "@/lib/backup/googleDriveBackup";
import { resolveDriveVersionGraph, type ParsedDriveVersionNode } from "@/lib/backup/driveVersionChain";
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";
import type { Argon2idParams } from "@/core/crypto";

const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const FAST_KDF: Argon2idParams = { memoryKiB: 16_384, iterations: 2, parallelism: 1, hashLength: 32 };

interface StoredFile {
  id: string;
  name: string;
  modifiedTime: string;
  body: string;
}

function makeState(usdTryRate: string, deviceId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"): StoredAppState {
  return {
    ...createDefaultState(),
    deviceId,
    usdTryRate,
    holdings: [
      {
        id: "h-neg-1", symbol: "THYAO.IS", name: "THY", assetClass: "BIST", currency: "TRY",
        quantity: "20", marketValueTry: "2000.00", costTry: "1800.00", updatedAt: "2026-12-14T08:00:00.000Z",
      },
    ],
    cashflows: [],
  };
}

function setupDriveMock(opts: {
  initial?: StoredFile[];
  pageSize?: number;
  incompleteSearch?: boolean;
  dropNextPostAfterSave?: boolean;
  force409Body?: string;
  force403Quota?: boolean;
} = {}) {
  const files = new Map<string, StoredFile>();
  for (const f of opts.initial ?? []) files.set(f.id, f);
  let idSeq = 0;
  let postCount = 0;
  let dropOnce = opts.dropNextPostAfterSave ?? false;
  let clockMs = Date.parse("2026-12-14T11:00:00.000Z");

  const parseMeta = (raw: string): { id?: string; name?: string } => {
    const part = raw.split("\r\n\r\n")[1] ?? "";
    try {
      return JSON.parse(part.split("\r\n--")[0] ?? "{}") as { id?: string; name?: string };
    } catch {
      return {};
    }
  };

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://localhost");

    if (url.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.tok", expiresIn: 3600 });
    }

    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      idSeq += 1;
      return Response.json({ ids: [`gen_neg_id_${String(idSeq).padStart(4, "0")}`] });
    }

    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      postCount += 1;
      if (opts.force403Quota) {
        return Response.json({ error: { code: 403, message: "storageQuotaExceeded" } }, { status: 403 });
      }
      const meta = parseMeta(String(init.body ?? ""));
      const media = uploadedMedia(init);
      const id = meta.id ?? `srv_neg_id_${String(postCount).padStart(4, "0")}`;
      if (opts.force409Body !== undefined) {
        files.set(id, {
          id,
          name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`,
          modifiedTime: "2026-12-14T11:05:00.000Z",
          body: opts.force409Body === "__SAME__" ? media : opts.force409Body,
        });
        return Response.json({ error: { code: 409 } }, { status: 409 });
      }
      if (files.has(id)) return Response.json({ error: { code: 409 } }, { status: 409 });
      clockMs += 1000;
      const stored: StoredFile = {
        id,
        name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`,
        modifiedTime: new Date(clockMs).toISOString(),
        body: media,
      };
      files.set(id, stored);
      if (dropOnce) {
        dropOnce = false;
        throw new TypeError("Simulated lost POST response");
      }
      return Response.json({ id: stored.id, modifiedTime: stored.modifiedTime });
    }

    if (url.pathname === "/drive/v3/files" && url.searchParams.get("spaces") === "appDataFolder") {
      const all = Array.from(files.values());
      const ps = opts.pageSize ?? 100;
      const start = Number(url.searchParams.get("pageToken") ?? "0");
      const slice = all.slice(start, start + ps);
      const nextPageToken = start + ps < all.length ? String(start + ps) : undefined;
      return Response.json({
        incompleteSearch: opts.incompleteSearch === true,
        ...(nextPageToken ? { nextPageToken } : {}),
        files: slice.map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
      });
    }

    const m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (m) {
      const f = files.get(decodeURIComponent(m[1]));
      if (!f) return Response.json({ error: { code: 404 } }, { status: 404 });
      if (url.searchParams.get("alt") === "media") {
        return new Response(f.body, { status: 200 });
      }
      return Response.json({ id: f.id, name: f.name, modifiedTime: f.modifiedTime });
    }
    return Response.json({ error: { code: 404 } }, { status: 404 });
  });

  return { files, getPostCount: () => postCount };
}

beforeEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  window.localStorage.clear();
  window.sessionStorage.clear();
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
});

afterEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("KR-DRIVE-02 — İki cihaz çatışması, eski kök geçişi ve geri dönüş", () => {
  it("iki cihaz aynı tabanı okuyup eşzamanlı yazarsa iki dal korunur; saat farkı, erteleme ve yenilemede kayıp olmaz; önceden gören ikinci cihaz yazamaz", async () => {
    const f0Env = await createBackupEnvelope(makeState("40.00"), { now: new Date("2026-12-14T09:00:00.000Z") });
    const f0Json = serializeBackupEnvelope(f0Env);
    const drive = setupDriveMock({
      initial: [{ id: "legacy_root_0", name: "kendi-rotan-yedek.json", modifiedTime: "2026-12-14T09:00:00.000Z", body: f0Json }],
    });

    // Cihaz A ve Cihaz B once ayni F0 tabanini okur
    const baseline = {
      lastKnownRemoteFileId: "legacy_root_0",
      lastKnownRemoteModifiedAt: "2026-12-14T09:00:00.000Z",
      lastSyncedRemoteChecksum: f0Env.checksumSha256,
    };

    // Eszamanli hazirlik (ikisi de F0 gorurken hazirlar)
    updateDriveSyncMeta(baseline);
    const prepA = await prepareManualDriveBackupUpload({ accessToken: "ya29.a", state: makeState("41.10", "dev-a") });
    const prepB = await prepareManualDriveBackupUpload({ accessToken: "ya29.b", state: makeState("42.20", "dev-b") });

    await uploadBackupToDrive("ya29.a", prepA.pkg, {
      writeGate: { startedEpoch: readDriveSyncMeta().syncSessionEpoch ?? 0, intent: "manual_standard" },
      pregeneratedFileId: prepA.pregeneratedFileId,
      parentFileId: prepA.parentFileId,
      parentChecksumSha256: prepA.parentChecksumSha256,
      fileName: prepA.fileName,
    });
    await uploadBackupToDrive("ya29.b", prepB.pkg, {
      writeGate: { startedEpoch: readDriveSyncMeta().syncSessionEpoch ?? 0, intent: "manual_standard" },
      pregeneratedFileId: prepB.pregeneratedFileId,
      parentFileId: prepB.parentFileId,
      parentChecksumSha256: prepB.parentChecksumSha256,
      fileName: prepB.fileName,
    });

    // Yenileme/yeniden taramada iki dal gorunur, tek kazanan secilmez, eski kok korunur
    window.localStorage.clear();
    const inspected = await inspectRemoteDriveBackupState("ya29.c");
    expect(inspected.kind).toBe("conflict_branches");
    if (inspected.kind === "conflict_branches") {
      expect(inspected.heads).toHaveLength(2);
      const rates = await Promise.all(
        inspected.heads.map(async (h) => (await downloadBackupFromDrive("ya29.c", { fileId: h.id })).payload.usdTryRate),
      );
      expect(rates.sort()).toEqual(["41.10", "42.20"]);
    }
    expect(drive.files.get("legacy_root_0")?.body).toBe(f0Json);

    // Iki dal varken "Onizle ve Sec" onayi: yalniz cihaza yuklenir, yenileme+yeni kayit sonrasi Drive yazimi engelli kalir
    const branchPick = await resolveDriveRestoreOutcome("ya29.c", makeState("40.00"), undefined, {
      fileId: prepA.pregeneratedFileId,
      fromConflict: true,
    });
    expect(branchPick.kind).toBe("preview");
    if (branchPick.kind === "preview") {
      expect(branchPick.preview.keepConflictFlag).toBe(true);
      expect(branchPick.preview.envelope.payload.usdTryRate).toBe("41.10");
    }
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ hasRemoteConflict: true, dirtyAt: "2026-12-14T12:00:00.000Z" });
    const postCountBefore = drive.getPostCount();
    const blockedPush = await runDriveAutoPush(makeState("44.00", "dev-c"), "ya29.c");
    expect(blockedPush.pushed).toBe(false);
    expect(blockedPush.pausedReason).toBe("remote_conflict_branches");
    expect(drive.getPostCount()).toBe(postCountBefore);
    expect(readDriveSyncMeta().hasRemoteConflict).toBe(true);

    // Ikinci cihaz ilk yazimi onceden gordugu durumda (tek dal F1 varken tabani F0 olan cihaz B) yazim reddedilir
    drive.files.delete(prepB.pregeneratedFileId);
    updateDriveSyncMeta(baseline);
    await expect(
      prepareManualDriveBackupUpload({ accessToken: "ya29.b", state: makeState("43.00", "dev-b") }),
    ).rejects.toThrow(/eşleşmiyor|değişmiş/);
  });

  it("eski tek dosya kok olarak korunur, yeni surum baglanir ve onceki surum onizleme ile geri alinabilir", async () => {
    const legacy = await createBackupEnvelope(makeState("40.50"), { now: new Date("2026-12-14T08:00:00.000Z") });
    const legacyJson = serializeBackupEnvelope(legacy);
    const drive = setupDriveMock({
      pageSize: 1, // Cok sayfali listelemeyi de dogrular
      initial: [{ id: "legacy_single_1", name: "kendi-rotan-yedek.json", modifiedTime: "2026-12-14T08:00:00.000Z", body: legacyJson }],
    });

    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({
      lastKnownRemoteFileId: "legacy_single_1",
      lastKnownRemoteModifiedAt: "2026-12-14T08:00:00.000Z",
      lastSyncedRemoteChecksum: legacy.checksumSha256,
    });
    markLocalDataUpdatedAt("2026-12-14T08:05:00.000Z", { markDriveDirty: true });

    const push = await runDriveAutoPush(makeState("41.00"), "ya29.tok");
    expect(push.pushed).toBe(true);
    expect(drive.files.get("legacy_single_1")?.body).toBe(legacyJson);

    const inspected = await inspectRemoteDriveBackupState("ya29.tok");
    expect(inspected.kind).toBe("standard_plain");
    if (inspected.kind === "standard_plain") {
      expect(inspected.previousVersions?.map((v) => v.id)).toEqual(["legacy_single_1"]);
    }

    // Onceki surumu onizleme ile geri alma (yerel veri varken sessiz ezmez -> preview)
    const outcome = await resolveDriveRestoreOutcome("ya29.tok", makeState("41.00"), undefined, {
      fileId: "legacy_single_1",
      isHistoricalRollback: true,
    });
    expect(outcome.kind).toBe("preview");
    if (outcome.kind === "preview") {
      expect(outcome.preview.envelope.payload.usdTryRate).toBe("40.50");
    }
  });
});

describe("KR-DRIVE-02 — Olumsuz senaryolar (incompleteSearch, kopuk/dongulu bag, yanit kaybi, 409, kota, hesap, sifreli)", () => {
  it("incompleteSearch=true yazma ve indirmeyi durdurur; kopuk ebeveyn ve gercek 2-dugumlu dongu graf cozumleyicide reddedilir", async () => {
    const base = await createBackupEnvelope(makeState("40.00"));
    const incDrive = setupDriveMock({
      incompleteSearch: true,
      initial: [{ id: "file_inc_1", name: "kendi-rotan-yedek.json", modifiedTime: "2026-12-14T09:00:00.000Z", body: serializeBackupEnvelope(base) }],
    });
    writeDriveAutoSyncEnabled(true);
    expect((await inspectRemoteDriveBackupState("ya29.tok")).kind).toBe("ambiguous_remote");
    await expect(downloadBackupFromDrive("ya29.tok")).rejects.toThrow(/eksik veya belirsiz/);
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state: makeState("41.00") })).rejects.toThrow();
    expect((await runDriveAutoPush(makeState("41.00"), "ya29.tok")).pushed).toBe(false);
    expect(incDrive.getPostCount()).toBe(0);

    // Kopuk ebeveyn (broken_chain)
    vi.restoreAllMocks();
    const orphan = await createBackupEnvelope(makeState("41.00"), {
      driveChain: { fileId: "orphan_child_1", parentFileId: "missing_parent_0", parentChecksumSha256: "a".repeat(64) },
    });
    setupDriveMock({
      initial: [{ id: "orphan_child_1", name: "kendi-rotan-yedek-v-orphan_child_1.json", modifiedTime: "2026-12-14T09:05:00.000Z", body: serializeBackupEnvelope(orphan) }],
    });
    const orphanInspected = await inspectRemoteDriveBackupState("ya29.tok");
    expect(orphanInspected.kind).toBe("corrupted_or_unknown");
    if (orphanInspected.kind === "corrupted_or_unknown") {
      expect(orphanInspected.reason).toBe("broken_chain");
    }
    await expect(downloadBackupFromDrive("ya29.tok")).rejects.toThrow(/bozulmuş|doğrulanamadı/);

    // Gercek 2-dugumlu dongu (node_a <-> node_b) dogrudan graf cozumleyicisinde cycle_detected verir
    const hashA = "a".repeat(64);
    const hashB = "b".repeat(64);
    const cyclicNodes: ParsedDriveVersionNode[] = [
      {
        kind: "standard_plain",
        metadata: { id: "cycle_node_a", modifiedTime: "2026-12-14T09:00:00.000Z" },
        deviceId: "dev-cycle", exportedAt: "2026-12-14T09:00:00.000Z", checksumSha256: hashA, rawJson: "{}",
        driveChain: { fileId: "cycle_node_a", parentFileId: "cycle_node_b", parentChecksumSha256: hashB },
      },
      {
        kind: "standard_plain",
        metadata: { id: "cycle_node_b", modifiedTime: "2026-12-14T09:01:00.000Z" },
        deviceId: "dev-cycle", exportedAt: "2026-12-14T09:01:00.000Z", checksumSha256: hashB, rawJson: "{}",
        driveChain: { fileId: "cycle_node_b", parentFileId: "cycle_node_a", parentChecksumSha256: hashA },
      },
    ];
    const cycleRes = resolveDriveVersionGraph(cyclicNodes);
    expect(cycleRes.kind).toBe("corrupted_or_unknown");
    if (cycleRes.kind === "corrupted_or_unknown") {
      expect(cycleRes.reason).toBe("cycle_detected");
    }
  });

  it("yanit kaybi ayni kimlik+icerikle dogrulanir; 409 ayni icerik gecer, 409 farkli icerik reddedilir", async () => {
    // 1) POST kayit sonrasi yanit kaybolur -> ayni kimlikten geri okuyup dogrular (ek POST yok)
    const lostDrive = setupDriveMock({ dropNextPostAfterSave: true });
    writeDriveAutoSyncEnabled(true);
    markLocalDataUpdatedAt("2026-12-14T11:00:00.000Z", { markDriveDirty: true });
    const recovered = await runDriveAutoPush(makeState("41.25"), "ya29.tok");
    expect(recovered.pushed).toBe(true);
    expect(lostDrive.getPostCount()).toBe(1);
    expect(lostDrive.files.size).toBe(1);

    // 2) 409 ayni icerik -> bayt dogrulamasiyla basarili
    vi.restoreAllMocks();
    clearDriveSyncTracking();
    writeDriveAutoSyncEnabled(true);
    setupDriveMock({ force409Body: "__SAME__" });
    const same409 = await runDriveAutoPush(makeState("41.50"), "ya29.tok");
    expect(same409.pushed).toBe(true);

    // 3) 409 farkli icerik -> asla basari sayilmaz, dirtyAt ve hata kaydi korunur
    vi.restoreAllMocks();
    clearDriveSyncTracking();
    writeDriveAutoSyncEnabled(true);
    const other = await createBackupEnvelope(makeState("99.99"));
    setupDriveMock({ force409Body: serializeBackupEnvelope(other) });
    const diff409 = await runDriveAutoPush(makeState("41.75"), "ya29.tok");
    expect(diff409.pushed).toBe(false);
    expect(readDriveSyncMeta().lastAutoSyncAt).toBeNull();
    expect(readDriveSyncMeta().lastSyncErrorAt).not.toBeNull();
  });

  it("kota dolu (403), yanlis parola, sifreli hedefe Standart girisimi ve hesap degisiminde sahte basari uretmez", async () => {
    setupDriveMock({ force403Quota: true });
    writeDriveAutoSyncEnabled(true);
    markLocalDataUpdatedAt("2026-12-14T12:00:00.000Z", { markDriveDirty: true });
    const quotaRes = await runDriveAutoPush(makeState("42.00"), "ya29.tok");
    expect(quotaRes.pushed).toBe(false);
    expect(quotaRes.pausedReason).toBe("quota_or_rate_limited");
    expect(readDriveSyncMeta().lastAutoSyncAt).toBeNull();

    // Sifreli hedefe Standart girisimi ve yanlis parola engeli
    vi.restoreAllMocks();
    clearDriveSyncTracking();
    const enc = await createEncryptedDriveBackup(makeState("42.00"), "DogruParola14!", { kdfParams: FAST_KDF });
    setupDriveMock({
      initial: [{ id: "enc_root_1", name: "kendi-rotan-yedek-v-enc_root_1.json", modifiedTime: "2026-12-14T12:00:00.000Z", body: JSON.stringify(enc) }],
    });
    writeDriveAutoSyncEnabled(true);
    const plainAttempt = await runDriveAutoPush(makeState("42.50"), "ya29.tok");
    expect(plainAttempt.pushed).toBe(false);
    expect(plainAttempt.pausedReason).toBe("e2ee_passphrase_required");
    await expect(
      prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state: makeState("42.50"), passphrase: "YanlisParola14!" }),
    ).rejects.toMatchObject({ code: "DECRYPTION_FAILED" });

    // Smart pull: sifreli yedek parola kilitliyken yukleme yapmaz, parola ister (KR-DRIVE-DEVAM-01 O)
    resetDriveAccountSessionMeta();
    writeDriveAutoSyncEnabled(true);
    const pullRes = await runDriveSmartPullCheck(makeState("42.50"));
    expect(pullRes.status).toBe("passphrase_required");
    expect(readDriveSyncMeta().e2eeSyncPaused).toBe(true);
  });
});
