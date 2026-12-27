// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDriveAutoPush, runDriveSmartPullCheck } from "@/components/backup/driveAutoSyncEngine";
import {
  clearDriveSyncTracking,
  readDriveSyncMeta,
  updateDriveSyncMeta,
  writeDriveAutoSyncEnabled,
} from "@/components/backup/driveAutoSyncState";
import { prepareManualDriveBackupUpload, resolveDriveRestoreOutcome } from "@/components/backup/driveBackupFlowHelpers";
import { computeDriveSyncContentFingerprint } from "@/components/backup/driveContinueHelpers";
import { runManualDriveBackupWithToken } from "@/components/backup/driveManualBackupActions";
import { lockDriveSessionPassphrase } from "@/components/backup/driveSessionMemory";
import { applyManualDriveSyncComplete } from "@/components/backup/useDriveAutoSyncLifecycle";
import { createDefaultState, STORAGE_KEY, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import {
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
  serializeBackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import { buildConflictResolutionChoice } from "@/lib/backup/driveConflictResolutionPolicy";
import type { DriveVersionSummary } from "@/lib/backup/driveVersionChain";
import {
  clearGoogleDriveToken,
  inspectRemoteDriveBackupState,
} from "@/lib/backup/googleDriveBackup";
import { uploadedMedia } from "@/lib/backup/__tests__/backupFixtures";

const ORIGINAL_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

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
    deviceId: `dev-${tag}`,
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
        isRecurring: false, note: `Note-${tag}`, updatedAt: "2026-12-20T09:00:00.000Z",
      },
    ],
  };
}

function setupFakeDrive(initial: StoredFile[], hooks?: { onBeforePost?: () => void }) {
  const files = new Map<string, StoredFile>(initial.map((f) => [f.id, f]));
  let idSeq = 0;
  let postCount = 0;
  let clockMs = Date.parse("2026-12-20T12:00:00.000Z");

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://localhost");
    if (url.pathname === "/api/auth/drive/refresh") {
      return Response.json({ accessToken: "ya29.tok", expiresIn: 3600 });
    }
    if (url.pathname.endsWith("/drive/v3/files/generateIds")) {
      idSeq += 1;
      return Response.json({ ids: [`gen_dal_${String(idSeq).padStart(4, "0")}`] });
    }
    if (url.pathname === "/upload/drive/v3/files" && init?.method === "POST") {
      hooks?.onBeforePost?.();
      postCount += 1;
      const raw = String(init.body ?? "");
      const metaPart = (raw.split("\r\n\r\n")[1] ?? "").split("\r\n--")[0] ?? "{}";
      const meta = JSON.parse(metaPart) as { id?: string; name?: string };
      const media = uploadedMedia(init);
      const id = meta.id ?? `srv_dal_${postCount}`;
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
    driveChain: { fileId: "file_root_0", parentFileId: null, parentChecksumSha256: null },
  });
  const aEnv = await createBackupEnvelope(makeState("branchA", "101.00"), {
    driveChain: { fileId: "file_branch_A", parentFileId: "file_root_0", parentChecksumSha256: f0.checksumSha256 },
  });
  const bEnv = await createBackupEnvelope(makeState("branchB", "202.00"), {
    driveChain: { fileId: "file_branch_B", parentFileId: "file_root_0", parentChecksumSha256: f0.checksumSha256 },
  });
  const initial: StoredFile[] = [
    { id: "file_root_0", name: "kendi-rotan-yedek-v-file_root_0.json", modifiedTime: "2026-12-20T09:00:00.000Z", body: serializeBackupEnvelope(f0) },
    { id: "file_branch_A", name: "kendi-rotan-yedek-v-file_branch_A.json", modifiedTime: "2026-12-20T09:05:00.000Z", body: serializeBackupEnvelope(aEnv) },
    { id: "file_branch_B", name: "kendi-rotan-yedek-v-file_branch_B.json", modifiedTime: "2026-12-20T09:06:00.000Z", body: serializeBackupEnvelope(bEnv) },
  ];
  const heads: DriveVersionSummary[] = [
    { id: "file_branch_A", modifiedTime: "2026-12-20T09:05:00.000Z", exportedAt: aEnv.exportedAt, mode: "standard_plain", checksum: aEnv.checksumSha256, parentFileId: "file_root_0" },
    { id: "file_branch_B", modifiedTime: "2026-12-20T09:06:00.000Z", exportedAt: bEnv.exportedAt, mode: "standard_plain", checksum: bEnv.checksumSha256, parentFileId: "file_root_0" },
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

describe("KR-DRIVE-DAL-01 — Çekirdek Kabul Testleri (T1–T7, T17)", () => {
  it("T1, T2, T3: seçim yokken 0 POST; A seçilince otomatik (T1) ve elle (T2) tek uca iner, A/B korunur", async () => {
    const fx = await buildForkFixture();
    const drive = setupFakeDrive(fx.initial);
    const aBody = drive.files.get("file_branch_A")!.body;
    const bBody = drive.files.get("file_branch_B")!.body;

    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z" });
    expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.tok")).pushed).toBe(false);
    await expect(prepareManualDriveBackupUpload({ accessToken: "ya29.tok", state: fx.aEnv.payload })).rejects.toThrow();
    expect(drive.getPostCount()).toBe(0);

    const choiceA = buildConflictResolutionChoice({ keepFileId: "file_branch_A", heads: fx.heads, sessionEpoch: 0 })!;
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:01:00.000Z", pendingConflictResolution: choiceA });
    expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.tok")).pushed).toBe(true);
    expect(drive.getPostCount()).toBe(1);
    expect(drive.files.get("file_branch_A")!.body).toBe(aBody);
    expect(drive.files.get("file_branch_B")!.body).toBe(bBody);
    expect((await inspectRemoteDriveBackupState("ya29.tok")).kind).toBe("standard_plain");
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();

    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:02:00.000Z" });
    expect((await runDriveAutoPush(makeState("nextExpense", "12.00"), "ya29.tok")).pushed).toBe(true);
    expect(drive.getPostCount()).toBe(2);
    expect((await inspectRemoteDriveBackupState("ya29.tok")).kind).toBe("standard_plain");

    // T2 (G1): gercek elle yedekleme (runManualDriveBackupWithToken)
    vi.restoreAllMocks();
    clearDriveSyncTracking();
    const drive2 = setupFakeDrive(fx.initial);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fx.aEnv.payload));
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:01:00.000Z", pendingConflictResolution: choiceA });
    await runManualDriveBackupWithToken("ya29.tok", {
      stateRef: { current: fx.aEnv.payload },
      onRestoreRef: { current: () => true },
      autoSyncRef: {
        current: {
          notifyManualSyncComplete: (savedAt: string, opts?: Parameters<typeof applyManualDriveSyncComplete>[1]) => {
            applyManualDriveSyncComplete(savedAt, opts, () => {});
          },
        } as never,
      },
      resolveEffectivePassphrase: () => "",
      setBusyAction: vi.fn(),
      setErrorMsg: vi.fn(),
      setPendingRestore: vi.fn(),
      setLastDriveBackupAt: vi.fn(),
      setPassphraseOpen: vi.fn(),
      setConflictBranches: vi.fn(),
      setPreviousVersions: vi.fn(),
      showToast: vi.fn(),
    });
    expect(drive2.getPostCount()).toBe(1);
    const manualFile = Array.from(drive2.files.values()).find((f) => f.id.startsWith("gen_dal_"))!;
    const parsedManualM = await parseAndValidateBackupEnvelope(manualFile.body);
    expect(parsedManualM.driveChain?.parentFileId).toBe("file_branch_A");
    expect(parsedManualM.driveClosedBranches).toEqual([
      { fileId: "file_branch_B", checksumSha256: fx.bEnv.checksumSha256 },
    ]);
    expect(parsedManualM.payload.cashflows[0]?.id).toBe("cf-branchA");
    expect(parsedManualM.payload.cashflows[0]?.amount).toBe("101.00");
    expect((await inspectRemoteDriveBackupState("ya29.tok")).kind).toBe("standard_plain");
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
  });

  it("T4, T5, T6: C/B2 gelince 0 POST ve secim silinir; POST oncesi C eklenince veri kaybi olmaz; ters secim (T6) iki uc verir", async () => {
    const fx = await buildForkFixture();
    const cEnv = await createBackupEnvelope(makeState("branchC", "303.00"), {
      driveChain: { fileId: "file_branch_C", parentFileId: "file_root_0", parentChecksumSha256: fx.f0.checksumSha256 },
    });
    const b2Env = await createBackupEnvelope(makeState("branchB2", "204.00"), {
      driveChain: { fileId: "file_branch_B2", parentFileId: "file_branch_B", parentChecksumSha256: fx.bEnv.checksumSha256 },
    });
    const choiceA = buildConflictResolutionChoice({ keepFileId: "file_branch_A", heads: fx.heads, sessionEpoch: 0 })!;

    const d1 = setupFakeDrive([
      ...fx.initial,
      { id: "file_branch_C", name: "kendi-rotan-yedek-v-file_branch_C.json", modifiedTime: "2026-12-20T09:07:00.000Z", body: serializeBackupEnvelope(cEnv) },
    ]);
    writeDriveAutoSyncEnabled(true);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
    const r4a = await runDriveAutoPush(fx.aEnv.payload, "ya29.tok");
    expect(r4a.pushed).toBe(false);
    expect(d1.getPostCount()).toBe(0);
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();
    expect(r4a.conflictBranches?.map((h) => h.id)).toContain("file_branch_C");

    vi.restoreAllMocks();
    const d2 = setupFakeDrive([
      ...fx.initial,
      { id: "file_branch_B2", name: "kendi-rotan-yedek-v-file_branch_B2.json", modifiedTime: "2026-12-20T09:08:00.000Z", body: serializeBackupEnvelope(b2Env) },
    ]);
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
    expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.tok")).pushed).toBe(false);
    expect(d2.getPostCount()).toBe(0);
    expect(readDriveSyncMeta().pendingConflictResolution).toBeNull();

    const previewRes = await resolveDriveRestoreOutcome("ya29.tok", fx.f0.payload, undefined, {
      fileId: "file_branch_A", fromConflict: true, conflictHeadsSnapshot: fx.heads,
    });
    expect(previewRes.kind).toBe("preview");
    if (previewRes.kind === "preview") {
      expect(previewRes.preview.conflictHeadsSnapshot?.map((h) => h.id)).toEqual(["file_branch_A", "file_branch_B"]);
    }

    vi.restoreAllMocks();
    let injectedC = false;
    const d5 = setupFakeDrive(fx.initial, {
      onBeforePost: () => {
        if (!injectedC) {
          injectedC = true;
          d5.files.set("file_branch_C", {
            id: "file_branch_C", name: "kendi-rotan-yedek-v-file_branch_C.json",
            modifiedTime: "2026-12-20T09:09:00.000Z", body: serializeBackupEnvelope(cEnv),
          });
        }
      },
    });
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choiceA });
    expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.tok")).pushed).toBe(true);
    const afterT5 = await inspectRemoteDriveBackupState("ya29.tok");
    expect(afterT5.kind).toBe("conflict_branches");
    if (afterT5.kind === "conflict_branches") {
      expect(afterT5.heads.map((h) => h.id)).toContain("file_branch_C");
    }

    vi.restoreAllMocks();
    const m1 = await createBackupEnvelope(fx.aEnv.payload, {
      driveChain: { fileId: "file_merge_M1", parentFileId: "file_branch_A", parentChecksumSha256: fx.aEnv.checksumSha256 },
      driveClosedBranches: [{ fileId: "file_branch_B", checksumSha256: fx.bEnv.checksumSha256 }],
    });
    const m2 = await createBackupEnvelope(fx.bEnv.payload, {
      driveChain: { fileId: "file_merge_M2", parentFileId: "file_branch_B", parentChecksumSha256: fx.bEnv.checksumSha256 },
      driveClosedBranches: [{ fileId: "file_branch_A", checksumSha256: fx.aEnv.checksumSha256 }],
    });
    setupFakeDrive([
      ...fx.initial,
      { id: "file_merge_M1", name: "kendi-rotan-yedek-v-file_merge_M1.json", modifiedTime: "2026-12-20T10:10:00.000Z", body: serializeBackupEnvelope(m1) },
      { id: "file_merge_M2", name: "kendi-rotan-yedek-v-file_merge_M2.json", modifiedTime: "2026-12-20T10:11:00.000Z", body: serializeBackupEnvelope(m2) },
    ]);
    const t6State = await inspectRemoteDriveBackupState("ya29.tok");
    expect(t6State.kind).toBe("conflict_branches");
    if (t6State.kind === "conflict_branches") {
      expect(t6State.heads.map((h) => h.id)).toEqual(["file_merge_M1", "file_merge_M2"]);
      const choiceM1 = buildConflictResolutionChoice({ keepFileId: "file_merge_M1", heads: t6State.heads, sessionEpoch: 0 })!;
      updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:12:00.000Z", pendingConflictResolution: choiceM1 });
      expect((await runDriveAutoPush(fx.aEnv.payload, "ya29.tok")).pushed).toBe(true);
      expect((await inspectRemoteDriveBackupState("ya29.tok")).kind).toBe("standard_plain");
    }
  });

  it("T7, T17: tabani B olan cihaz temiz/kirli ayrimi; 60 surumde B 50 atada kalir ve 55 gerideki cihaz auto_load alir", async () => {
    const fx = await buildForkFixture();
    const mEnv = await createBackupEnvelope(fx.aEnv.payload, {
      driveChain: { fileId: "file_merge_M0", parentFileId: "file_branch_A", parentChecksumSha256: fx.aEnv.checksumSha256 },
      driveClosedBranches: [{ fileId: "file_branch_B", checksumSha256: fx.bEnv.checksumSha256 }],
    });
    setupFakeDrive([
      ...fx.initial,
      { id: "file_merge_M0", name: "kendi-rotan-yedek-v-file_merge_M0.json", modifiedTime: "2026-12-20T10:00:00.000Z", body: serializeBackupEnvelope(mEnv) },
    ]);
    writeDriveAutoSyncEnabled(true);
    window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(fx.bEnv.payload));
    const bFp = await computeDriveSyncContentFingerprint(fx.bEnv.payload);
    updateDriveSyncMeta({
      dirtyAt: null, lastKnownRemoteFileId: "file_branch_B",
      lastKnownRemoteModifiedAt: "2026-12-20T09:06:00.000Z",
      lastSyncedRemoteChecksum: fx.bEnv.checksumSha256, lastSyncedContentFingerprint: bFp,
    });
    expect((await runDriveSmartPullCheck(fx.bEnv.payload)).status).toBe("auto_load");
    updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:01:00.000Z" });
    expect((await runDriveSmartPullCheck(fx.bEnv.payload)).status).toBe("ask_conflict");

    vi.restoreAllMocks();
    const chainFiles: StoredFile[] = [];
    let prevId: string | null = null;
    let prevHash: string | null = null;
    let v5Id = "";
    let v5Hash = "";
    let v5State = makeState("v5");
    for (let i = 0; i < 60; i += 1) {
      const id = `file_hist_${String(i).padStart(3, "0")}`;
      const st = makeState(`v${i}`, `${10 + i}.00`);
      const env = await createBackupEnvelope(st, {
        driveChain: { fileId: id, parentFileId: prevId, parentChecksumSha256: prevHash },
      });
      if (i === 5) {
        v5Id = id;
        v5Hash = env.checksumSha256;
        v5State = st;
      }
      chainFiles.push({
        id, name: `kendi-rotan-yedek-v-${id}.json`,
        modifiedTime: new Date(Date.parse("2026-12-01T00:00:00.000Z") + i * 60_000).toISOString(),
        body: serializeBackupEnvelope(env),
      });
      prevId = id;
      prevHash = env.checksumSha256;
    }
    const branchA = await createBackupEnvelope(makeState("t17A", "500.00"), {
      driveChain: { fileId: "file_t17_AA", parentFileId: prevId, parentChecksumSha256: prevHash },
    });
    const branchB = await createBackupEnvelope(makeState("t17B", "600.00"), {
      driveChain: { fileId: "file_t17_BB", parentFileId: prevId, parentChecksumSha256: prevHash },
    });
    chainFiles.push(
      { id: "file_t17_AA", name: "kendi-rotan-yedek-v-file_t17_AA.json", modifiedTime: "2026-12-20T09:00:00.000Z", body: serializeBackupEnvelope(branchA) },
      { id: "file_t17_BB", name: "kendi-rotan-yedek-v-file_t17_BB.json", modifiedTime: "2026-12-20T09:01:00.000Z", body: serializeBackupEnvelope(branchB) },
    );
    setupFakeDrive(chainFiles);
    const t17Inspect = await inspectRemoteDriveBackupState("ya29.tok");
    expect(t17Inspect.kind).toBe("conflict_branches");
    if (t17Inspect.kind === "conflict_branches") {
      const choice = buildConflictResolutionChoice({ keepFileId: "file_t17_AA", heads: t17Inspect.heads, sessionEpoch: 0 })!;
      clearDriveSyncTracking();
      writeDriveAutoSyncEnabled(true);
      window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(branchA.payload));
      updateDriveSyncMeta({ dirtyAt: "2026-12-20T10:00:00.000Z", pendingConflictResolution: choice });
      expect((await runDriveAutoPush(branchA.payload, "ya29.tok")).pushed).toBe(true);
      const storedAncestors = readDriveSyncMeta().lastKnownAncestors ?? [];
      expect(storedAncestors.length).toBeLessThanOrEqual(50);
      expect(storedAncestors.some((a) => a.id === "file_t17_BB")).toBe(true);

      const v5Fp = await computeDriveSyncContentFingerprint(v5State);
      window.localStorage.setItem("kendi_rotan_state_v1", JSON.stringify(v5State));
      updateDriveSyncMeta({
        dirtyAt: null, lastKnownRemoteFileId: v5Id,
        lastKnownRemoteModifiedAt: chainFiles[5].modifiedTime,
        lastSyncedRemoteChecksum: v5Hash, lastSyncedContentFingerprint: v5Fp,
      });
      expect((await runDriveSmartPullCheck(v5State)).status).toBe("auto_load");
    }
  });
});
