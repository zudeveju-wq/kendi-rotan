// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { executeConflictUseDevice } from "@/components/backup/driveContinueExecution";
import { runManualDriveBackupWithToken } from "@/components/backup/driveManualBackupActions";
import { executeDrivePassphraseUnlock } from "@/components/backup/drivePassphraseUnlock";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  computePayloadChecksum, createBackupEnvelope, parseAndValidateBackupEnvelope, serializeBackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import { computeDriveClosedBranchesIntegrity } from "@/lib/backup/driveBranchClosure";
import { buildConflictResolutionChoice } from "@/lib/backup/driveConflictResolutionPolicy";
import { prepareManualDriveBackupUpload } from "@/components/backup/driveBackupFlowHelpers";
import {
  clearAllPendingLogicalSubmissions, rememberPendingLogicalSubmission,
} from "@/lib/backup/driveUploadRecovery";
import {
  computeDriveChainIntegrity, resolveDriveVersionGraph, type DriveVersionSummary, type ParsedDriveVersionNode,
} from "@/lib/backup/driveVersionChain";
import {
  createEncryptedDriveBackup, decryptEncryptedDriveBackup, validateEncryptedDriveBackupPackage,
} from "@/lib/backup/encryptedDriveBackup";
import { clearGoogleDriveToken, inspectRemoteDriveBackupState } from "@/lib/backup/googleDriveBackup";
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

function makeState(tag: string, extraAmount?: string): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: `dev-sec-${tag}`,
    usdTryRate: "40.00",
    holdings: [
      {
        id: "h-1", symbol: "ASELS.IS", name: "Aselsan", assetClass: "BIST", currency: "TRY",
        quantity: "10", marketValueTry: "1000.00", costTry: "900.00", updatedAt: "2026-12-20T09:00:00.000Z",
      },
    ],
    cashflows: [
      {
        id: `cf-${tag}`, flowType: "VARIABLE_EXPENSE", category: "OTHER_EXPENSE",
        amount: extraAmount ?? "50.00", currency: "TRY", flowDate: "2026-12-20",
        isRecurring: false, note: `Sec-${tag}`, updatedAt: "2026-12-20T09:00:00.000Z",
      },
    ],
  };
}

function setupFakeDrive(initial: StoredFile[], onGenerateId?: () => void) {
  const files = new Map<string, StoredFile>(initial.map((f) => [f.id, f]));
  let idSeq = 0;
  let postCount = 0;
  let clockMs = Date.parse("2026-12-20T12:00:00.000Z");

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://localhost");
    if (url.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.sec", expiresIn: 3600 });
    }
    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      onGenerateId?.();
      idSeq += 1;
      return Response.json({ ids: [`gen_sec_${String(idSeq).padStart(4, "0")}`] });
    }
    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      postCount += 1;
      const raw = String(init.body ?? "");
      const metaPart = (raw.split("\r\n\r\n")[1] ?? "").split("\r\n--")[0] ?? "{}";
      const meta = JSON.parse(metaPart) as { id?: string; name?: string };
      const media = uploadedMedia(init);
      const id = meta.id ?? `srv_sec_${postCount}`;
      clockMs += 1000;
      const stored: StoredFile = {
        id, name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`,
        modifiedTime: new Date(clockMs).toISOString(), body: media,
      };
      files.set(id, stored);
      return Response.json({ id: stored.id, modifiedTime: stored.modifiedTime });
    }
    if (url.pathname === "/drive/v3/files" && url.searchParams.get("spaces") === "appDataFolder") {
      return Response.json({
        incompleteSearch: false,
        files: Array.from(files.values()).map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })),
      });
    }
    const m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (m) {
      const f = files.get(decodeURIComponent(m[1]));
      if (!f) return Response.json({ error: { code: 404 } }, { status: 404 });
      if (url.searchParams.get("alt") === "media") return new Response(f.body, { status: 200 });
      return Response.json({ id: f.id, name: f.name, modifiedTime: f.modifiedTime });
    }
    return Response.json({ error: { code: 404 } }, { status: 404 });
  });

  return { files, getPostCount: () => postCount };
}

async function buildForkFixture() {
  const f0 = await createBackupEnvelope(makeState("root"), {
    driveChain: { fileId: "sec_root_0", parentFileId: null, parentChecksumSha256: null },
  });
  const aEnv = await createBackupEnvelope(makeState("branchA", "101.00"), {
    driveChain: { fileId: "sec_branch_A", parentFileId: "sec_root_0", parentChecksumSha256: f0.checksumSha256 },
  });
  const bEnv = await createBackupEnvelope(makeState("branchB", "202.00"), {
    driveChain: { fileId: "sec_branch_B", parentFileId: "sec_root_0", parentChecksumSha256: f0.checksumSha256 },
  });
  const initial: StoredFile[] = [
    { id: "sec_root_0", name: "kendi-rotan-yedek-v-sec_root_0.json", modifiedTime: "2026-12-20T09:00:00.000Z", body: serializeBackupEnvelope(f0) },
    { id: "sec_branch_A", name: "kendi-rotan-yedek-v-sec_branch_A.json", modifiedTime: "2026-12-20T09:05:00.000Z", body: serializeBackupEnvelope(aEnv) },
    { id: "sec_branch_B", name: "kendi-rotan-yedek-v-sec_branch_B.json", modifiedTime: "2026-12-20T09:06:00.000Z", body: serializeBackupEnvelope(bEnv) },
  ];
  const heads: DriveVersionSummary[] = [
    { id: "sec_branch_A", modifiedTime: "2026-12-20T09:05:00.000Z", exportedAt: aEnv.exportedAt, mode: "standard_plain", checksum: aEnv.checksumSha256, parentFileId: "sec_root_0" },
    { id: "sec_branch_B", modifiedTime: "2026-12-20T09:06:00.000Z", exportedAt: bEnv.exportedAt, mode: "standard_plain", checksum: bEnv.checksumSha256, parentFileId: "sec_root_0" },
  ];
  return { f0, aEnv, bEnv, initial, heads };
}

beforeEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  window.localStorage.clear();
  window.sessionStorage.clear();
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
});

afterEach(() => {
  clearGoogleDriveToken();
  clearDriveSyncTracking();
  lockDriveSessionPassphrase();
  vi.restoreAllMocks();
  if (ORIGINAL_CLIENT_ID === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ORIGINAL_CLIENT_ID;
});

describe("KR-DRIVE-DAL-01 — Şifreleme, Geriye Uyumluluk ve Eşzamanlılık (T8, T11–T13, T19, T20)", () => {
  it("T8: şifreli A/B (farklı parolalar) + düz A/şifreli B; doğru parolada şifreli tek uç, diğerlerinde 0 POST", async () => {
    const f0 = await createBackupEnvelope(makeState("encRoot"), {
      driveChain: { fileId: "file_eroot_0", parentFileId: null, parentChecksumSha256: null },
    });
    const aEnc = await createEncryptedDriveBackup(makeState("encA", "111.00"), "ParolaBir123!", {
      driveChain: { fileId: "file_enc_AA", parentFileId: "file_eroot_0", parentChecksumSha256: f0.checksumSha256 },
      kdfParams: FAST_KDF,
    });
    const bEnc = await createEncryptedDriveBackup(makeState("encB", "222.00"), "ParolaIki456!", {
      driveChain: { fileId: "file_enc_BB", parentFileId: "file_eroot_0", parentChecksumSha256: f0.checksumSha256 },
      kdfParams: FAST_KDF,
    });
    const drive = setupFakeDrive([
      { id: "file_eroot_0", name: "kendi-rotan-yedek-v-file_eroot_0.json", modifiedTime: "2026-12-20T09:00:00.000Z", body: serializeBackupEnvelope(f0) },
      { id: "file_enc_AA", name: "kendi-rotan-yedek-v-file_enc_AA.json", modifiedTime: "2026-12-20T09:05:00.000Z", body: JSON.stringify(aEnc) },
      { id: "file_enc_BB", name: "kendi-rotan-yedek-v-file_enc_BB.json", modifiedTime: "2026-12-20T09:06:00.000Z", body: JSON.stringify(bEnc) },
    ]);
    expect((await executeDrivePassphraseUnlock({ passphrase: "ParolaIki456!", isCancelled: () => false })).ok).toBe(true);

    const inspected = await inspectRemoteDriveBackupState("ya29.sec");
    expect(inspected.kind).toBe("conflict_branches");
    if (inspected.kind === "conflict_branches") {
      const choiceA = buildConflictResolutionChoice({ keepFileId: "file_enc_AA", heads: inspected.heads, sessionEpoch: 0 })!;
      writeDriveAutoSyncEnabled(true);
      updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
      expect((await runDriveAutoPush(makeState("encA", "111.00"), "ya29.sec")).pushed).toBe(false);
      expect((await runDriveAutoPush(makeState("encA", "111.00"), "ya29.sec", { passphrase: "ParolaIki456!" })).pushed).toBe(false);
      expect(drive.getPostCount()).toBe(0);

      expect((await runDriveAutoPush(makeState("encA", "111.00"), "ya29.sec", { passphrase: "ParolaBir123!" })).pushed).toBe(true);
      expect(drive.getPostCount()).toBe(1);
      expect((await inspectRemoteDriveBackupState("ya29.sec")).kind).toBe("encrypted_v1");
    }

    vi.restoreAllMocks();
    clearDriveSyncTracking();
    const aPlain = await createBackupEnvelope(makeState("plainA", "333.00"), {
      driveChain: { fileId: "file_plain_A", parentFileId: "file_eroot_0", parentChecksumSha256: f0.checksumSha256 },
    });
    const drive2 = setupFakeDrive([
      { id: "file_eroot_0", name: "kendi-rotan-yedek-v-file_eroot_0.json", modifiedTime: "2026-12-20T09:00:00.000Z", body: serializeBackupEnvelope(f0) },
      { id: "file_plain_A", name: "kendi-rotan-yedek-v-file_plain_A.json", modifiedTime: "2026-12-20T09:05:00.000Z", body: serializeBackupEnvelope(aPlain) },
      { id: "file_enc_BB", name: "kendi-rotan-yedek-v-file_enc_BB.json", modifiedTime: "2026-12-20T09:06:00.000Z", body: JSON.stringify(bEnc) },
    ]);
    const ins2 = await inspectRemoteDriveBackupState("ya29.sec");
    expect(ins2.kind).toBe("conflict_branches");
    if (ins2.kind === "conflict_branches") {
      const choicePlainA = buildConflictResolutionChoice({ keepFileId: "file_plain_A", heads: ins2.heads, sessionEpoch: 0 })!;
      writeDriveAutoSyncEnabled(true);
      updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choicePlainA });
      expect((await runDriveAutoPush(aPlain.payload, "ya29.sec")).pushed).toBe(false);
      expect(drive2.getPostCount()).toBe(0);
      expect((await runDriveAutoPush(aPlain.payload, "ya29.sec", { passphrase: "ParolaIki456!" })).pushed).toBe(true);
      expect((await inspectRemoteDriveBackupState("ya29.sec")).kind).toBe("encrypted_v1");
    }
  }, 15_000);

  it("T11, T12, T13: bekleyen anahtar kapatilanlari ayirir (T11); eski okuyucu M'yi gecerli sayar (T12); bozuk kapatma reddedilir (T13)", async () => {
    const fx = await buildForkFixture();
    const payloadSha = await computePayloadChecksum(fx.aEnv.payload);
    const staleEnv = await createBackupEnvelope(fx.aEnv.payload, {
      driveChain: { fileId: "stale_no_close_1", parentFileId: "sec_branch_A", parentChecksumSha256: fx.aEnv.checksumSha256 },
    });
    rememberPendingLogicalSubmission({
      fileId: "stale_no_close_1", fileName: "kendi-rotan-yedek-v-stale_no_close_1.json",
      mode: "standard_plain", parentFileId: "sec_branch_A", parentChecksumSha256: fx.aEnv.checksumSha256,
      payloadSha256: payloadSha, syncSessionEpoch: 0, serializedJson: serializeBackupEnvelope(staleEnv),
      exportedAt: staleEnv.exportedAt, remoteChecksum: staleEnv.checksumSha256,
    });
    const drive = setupFakeDrive(fx.initial);
    const choiceA = buildConflictResolutionChoice({ keepFileId: "sec_branch_A", heads: fx.heads, sessionEpoch: 0 })!;
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
    expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.sec")).pushed).toBe(true);
    expect((await inspectRemoteDriveBackupState("ya29.sec")).kind).toBe("standard_plain");
    const uploadedM = Array.from(drive.files.values()).find((f) => f.id.startsWith("gen_sec_"))!;
    const parsedM = await parseAndValidateBackupEnvelope(uploadedM.body);
    expect(parsedM.driveClosedBranches).toEqual([{ fileId: "sec_branch_B", checksumSha256: fx.bEnv.checksumSha256 }]);

    // T12
    const oldExpectedChainHash = await computeDriveChainIntegrity(parsedM.checksumSha256, parsedM.driveChain!);
    expect(parsedM.chainIntegritySha256).toBe(oldExpectedChainHash);
    const oldGraphNodes: ParsedDriveVersionNode[] = [
      { kind: "standard_plain", metadata: { id: "sec_root_0", modifiedTime: "t0" }, deviceId: "d", exportedAt: fx.f0.exportedAt, checksumSha256: fx.f0.checksumSha256, driveChain: fx.f0.driveChain, rawJson: "" },
      { kind: "standard_plain", metadata: { id: "sec_branch_A", modifiedTime: "t1" }, deviceId: "d", exportedAt: fx.aEnv.exportedAt, checksumSha256: fx.aEnv.checksumSha256, driveChain: fx.aEnv.driveChain, rawJson: "" },
      { kind: "standard_plain", metadata: { id: "sec_branch_B", modifiedTime: "t2" }, deviceId: "d", exportedAt: fx.bEnv.exportedAt, checksumSha256: fx.bEnv.checksumSha256, driveChain: fx.bEnv.driveChain, rawJson: "" },
      { kind: "standard_plain", metadata: { id: parsedM.driveChain!.fileId, modifiedTime: "t3" }, deviceId: "d", exportedAt: parsedM.exportedAt, checksumSha256: parsedM.checksumSha256, driveChain: parsedM.driveChain, rawJson: "" },
    ];
    expect(resolveDriveVersionGraph(oldGraphNodes).kind).toBe("conflict_branches");

    // T13 (G2): her ornek kendi dogru ozetiyle ve ret nedeni dogrulanarak sinanir
    await expect(
      parseAndValidateBackupEnvelope(JSON.stringify({ ...parsedM, closedBranchesIntegritySha256: "0".repeat(64) })),
    ).rejects.toThrow(/bütünlük doğrulaması başarısız/i);
    const selfClosed = [{ fileId: parsedM.driveChain!.fileId, checksumSha256: "a".repeat(64) }];
    const selfHash = await computeDriveClosedBranchesIntegrity(parsedM.chainIntegritySha256!, selfClosed);
    await expect(
      parseAndValidateBackupEnvelope(JSON.stringify({ ...parsedM, driveClosedBranches: selfClosed, closedBranchesIntegritySha256: selfHash })),
    ).rejects.toThrow(/kendisini veya üst sürümünü gösteremez/i);
    const dupClosed = [
      { fileId: "sec_branch_B", checksumSha256: fx.bEnv.checksumSha256 },
      { fileId: "sec_branch_B", checksumSha256: fx.bEnv.checksumSha256 },
    ];
    const dupHash = await computeDriveClosedBranchesIntegrity(parsedM.chainIntegritySha256!, dupClosed);
    await expect(
      parseAndValidateBackupEnvelope(JSON.stringify({ ...parsedM, driveClosedBranches: dupClosed, closedBranchesIntegritySha256: dupHash })),
    ).rejects.toThrow(/yinelenen kimlik/i);
    const missingGraph = resolveDriveVersionGraph([
      { kind: "standard_plain", metadata: { id: "sec_root_0", modifiedTime: "t0" }, deviceId: "d", exportedAt: fx.f0.exportedAt, checksumSha256: fx.f0.checksumSha256, driveChain: fx.f0.driveChain, rawJson: "" },
      { kind: "standard_plain", metadata: { id: "sec_branch_A", modifiedTime: "t1" }, deviceId: "d", exportedAt: fx.aEnv.exportedAt, checksumSha256: fx.aEnv.checksumSha256, driveChain: fx.aEnv.driveChain, rawJson: "" },
      { kind: "standard_plain", metadata: { id: parsedM.driveChain!.fileId, modifiedTime: "t3" }, deviceId: "d", exportedAt: parsedM.exportedAt, checksumSha256: parsedM.checksumSha256, driveChain: parsedM.driveChain, closedBranches: parsedM.driveClosedBranches, rawJson: "" },
    ]);
    expect(missingGraph.kind).toBe("corrupted_or_unknown");

    // T13 (G3): saglam sifreli M tutulan ucken 1 POST; dis kapatma alanlari kaldirilinca 0 POST ve liste uyusmazligi
    const cEnv = await createBackupEnvelope(makeState("branchC", "303.00"), {
      driveChain: { fileId: "sec_branch_C", parentFileId: "sec_root_0", parentChecksumSha256: fx.f0.checksumSha256 },
    });
    const encWithClosed = await createEncryptedDriveBackup(fx.aEnv.payload, "ParolaTest123!", {
      driveChain: { fileId: "file_enc_MM", parentFileId: "sec_branch_A", parentChecksumSha256: fx.aEnv.checksumSha256 },
      driveClosedBranches: [{ fileId: "sec_branch_B", checksumSha256: fx.bEnv.checksumSha256 }],
      kdfParams: FAST_KDF,
    });
    const cFile: StoredFile = { id: "sec_branch_C", name: "kendi-rotan-yedek-v-sec_branch_C.json", modifiedTime: "2026-12-20T09:07:00.000Z", body: serializeBackupEnvelope(cEnv) };
    vi.restoreAllMocks();
    clearAllPendingLogicalSubmissions();
    const driveG3Ok = setupFakeDrive([
      ...fx.initial, cFile,
      { id: "file_enc_MM", name: "kendi-rotan-yedek-v-file_enc_MM.json", modifiedTime: "2026-12-20T09:08:00.000Z", body: JSON.stringify(encWithClosed) },
    ]);
    const insG3Ok = await inspectRemoteDriveBackupState("ya29.sec");
    expect(insG3Ok.kind).toBe("conflict_branches");
    if (insG3Ok.kind === "conflict_branches") {
      const choiceM = buildConflictResolutionChoice({ keepFileId: "file_enc_MM", heads: insG3Ok.heads, sessionEpoch: 0 })!;
      writeDriveAutoSyncEnabled(true);
      updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceM });
      expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.sec", { passphrase: "ParolaTest123!" })).pushed).toBe(true);
      expect(driveG3Ok.getPostCount()).toBe(1);
    }

    const tamperedOuter = { ...encWithClosed };
    delete tamperedOuter.driveClosedBranches;
    delete tamperedOuter.closedBranchesIntegritySha256;
    await validateEncryptedDriveBackupPackage(JSON.stringify(tamperedOuter));
    await expect(decryptEncryptedDriveBackup(JSON.stringify(tamperedOuter), "ParolaTest123!")).rejects.toThrow(/kapatılan sürüm listesi iç zarfla eşleşmiyor/i);

    vi.restoreAllMocks();
    clearAllPendingLogicalSubmissions();
    const driveG3Bad = setupFakeDrive([
      ...fx.initial, cFile,
      { id: "file_enc_MM", name: "kendi-rotan-yedek-v-file_enc_MM.json", modifiedTime: "2026-12-20T09:08:00.000Z", body: JSON.stringify(tamperedOuter) },
    ]);
    const insG3Bad = await inspectRemoteDriveBackupState("ya29.sec");
    expect(insG3Bad.kind).toBe("conflict_branches");
    if (insG3Bad.kind === "conflict_branches") {
      const choiceBadM = buildConflictResolutionChoice({ keepFileId: "file_enc_MM", heads: insG3Bad.heads, sessionEpoch: 0 })!;
      writeDriveAutoSyncEnabled(true);
      updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceBadM });
      await expect(
        prepareManualDriveBackupUpload({ accessToken: "ya29.sec", state: fx.aEnv.payload, passphrase: "ParolaTest123!", startedConflictChoice: choiceBadM }),
      ).rejects.toThrow(/kapatılan sürüm listesi iç zarfla eşleşmiyor/i);
      const autoBad = await runDriveAutoPush(fx.aEnv.payload, "ya29.sec", { passphrase: "ParolaTest123!" });
      expect(autoBad.pushed).toBe(false);
      expect(driveG3Bad.getPostCount()).toBe(0);
    }

    // G3 tek uclu bozuk sifreli yedek (encrypted_v1)
    vi.restoreAllMocks();
    clearAllPendingLogicalSubmissions();
    const driveG3Single = setupFakeDrive([
      fx.initial[0], fx.initial[1],
      { id: "file_enc_MM", name: "kendi-rotan-yedek-v-file_enc_MM.json", modifiedTime: "2026-12-20T09:08:00.000Z", body: JSON.stringify(tamperedOuter) },
    ]);
    expect((await inspectRemoteDriveBackupState("ya29.sec")).kind).toBe("encrypted_v1");
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: null });
    await expect(
      prepareManualDriveBackupUpload({ accessToken: "ya29.sec", state: fx.aEnv.payload, passphrase: "ParolaTest123!" }),
    ).rejects.toThrow(/kapatılan sürüm listesi iç zarfla eşleşmiyor/i);
    expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.sec", { passphrase: "ParolaTest123!" })).pushed).toBe(false);
    expect(driveG3Single.getPostCount()).toBe(0);
  });

  it("T19, T20: executeConflictUseDevice secimi kullanmaz (T19); baska sekme secimi B'ye cevirirse A paketi gitmez (T20)", async () => {
    const fx = await buildForkFixture();
    const choiceA = buildConflictResolutionChoice({ keepFileId: "sec_branch_A", heads: fx.heads, sessionEpoch: 0 })!;
    const choiceB = buildConflictResolutionChoice({ keepFileId: "sec_branch_B", heads: fx.heads, sessionEpoch: 0 })!;
    const drive = setupFakeDrive(fx.initial);
    writeDriveAutoSyncEnabled(true);
    window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(fx.f0.payload));
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });

    const useDev = await executeConflictUseDevice({
      prompt: {
        remoteFileId: "sec_root_0", remoteModifiedTime: "2026-12-20T09:00:00.000Z",
        remoteChecksum: fx.f0.checksumSha256, remoteExportedAt: fx.f0.exportedAt,
        remoteMode: "standard_plain", remoteHasEncryptedHistory: false, remoteAncestors: [],
        localUpdatedAt: "2026-12-20T09:00:00.000Z", capturedEpoch: 0, capturedChangeSeq: 0,
        capturedAdoptionSeq: 0, capturedExpectedRaw: window.localStorage.getItem("kendi_rotan_state_v1"),
      },
      stateRef: { current: fx.f0.payload },
    });
    expect(useDev.status).toBe("conflict_branches");
    expect(drive.getPostCount()).toBe(0);
    expect(readDriveSyncMeta().pendingConflictResolution?.keepFileId).toBe("sec_branch_A");

    vi.restoreAllMocks();
    clearAllPendingLogicalSubmissions();
    let switchArmed = true;
    const drive20 = setupFakeDrive(fx.initial, () => {
      if (switchArmed) {
        switchArmed = false;
        updateDriveSyncMeta({ pendingConflictResolution: choiceB });
      }
    });
    window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(fx.aEnv.payload));
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
    expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.sec")).pushed).toBe(false);
    expect(drive20.getPostCount()).toBe(0);

    clearAllPendingLogicalSubmissions();
    switchArmed = true;
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
    await runManualDriveBackupWithToken("ya29.sec", {
      stateRef: { current: fx.aEnv.payload },
      onRestoreRef: { current: () => true },
      autoSyncRef: { current: { notifyManualSyncComplete: vi.fn() } as never },
      resolveEffectivePassphrase: () => "",
      setBusyAction: vi.fn(), setErrorMsg: vi.fn(), setPendingRestore: vi.fn(),
      setLastDriveBackupAt: vi.fn(), setPassphraseOpen: vi.fn(),
      setConflictBranches: vi.fn(), setPreviousVersions: vi.fn(), showToast: vi.fn(),
    });
    expect(drive20.getPostCount()).toBe(0);
  });
});
