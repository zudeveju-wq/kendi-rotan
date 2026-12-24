import { describe, expect, it } from "vitest";
import {
  decideDriveContinue,
  type DriveContinueDecisionInput,
} from "@/components/backup/driveContinueDecision";

const HEAD_2 = {
  id: "file-head-2",
  modifiedTime: "2026-12-22T12:00:00.000Z",
  checksum: "2".repeat(64),
};

const BASE_1 = {
  fileId: "file-base-1",
  modifiedTime: "2026-12-22T10:00:00.000Z",
  checksum: "1".repeat(64),
};

function makeInput(
  overrides: Partial<DriveContinueDecisionInput> = {},
): DriveContinueDecisionInput {
  return {
    autoSyncEnabled: true,
    online: true,
    sessionNeedsRefresh: false,
    storageProtectionLocked: false,
    versionWriteBlocked: false,
    accountSwitchInProgress: false,
    hasOpenUi: false,
    remoteKind: "standard_plain",
    remoteHead: HEAD_2,
    remotePreviousVersions: [
      { id: BASE_1.fileId, checksum: BASE_1.checksum },
    ],
    hasUnlockedPassphrase: false,
    baseline: BASE_1,
    baselineAncestors: [],
    dirtyAt: null,
    localContentFingerprint: "fp-local-1",
    lastSyncedContentFingerprint: "fp-local-1",
    remoteContentFingerprint: "fp-remote-2",
    isDeviceEmpty: false,
    hasClearedFlag: false,
    ...overrides,
  };
}

describe("KR-DRIVE-DEVAM-01 · Saf karar motoru (A–U tablo testi)", () => {
  it("A: taban ata ve bekleyen kayıt yoksa sormadan auto_load döner", () => {
    const res = decideDriveContinue(makeInput());
    expect(res).toEqual({ action: "auto_load", reason: "ancestor_clean" });
  });

  it("B: taban ata ve dirtyAt doluysa ask döner", () => {
    const res = decideDriveContinue(
      makeInput({ dirtyAt: "2026-12-22T11:00:00.000Z" }),
    );
    expect(res).toEqual({ action: "ask", reason: "ancestor_dirty" });
  });

  it("B: dirtyAt null olsa da parmak izi farklıysa (kapalıyken kayıt) ask döner", () => {
    const res = decideDriveContinue(
      makeInput({
        dirtyAt: null,
        localContentFingerprint: "fp-local-modified",
        lastSyncedContentFingerprint: "fp-local-1",
      }),
    );
    expect(res).toEqual({ action: "ask", reason: "ancestor_dirty" });
  });

  it("B: eski sürümden ilk geçişte parmak izi yoksa ve içerik farklıysa ask döner", () => {
    const res = decideDriveContinue(
      makeInput({
        dirtyAt: null,
        lastSyncedContentFingerprint: null,
        localContentFingerprint: "fp-local-1",
        remoteContentFingerprint: "fp-remote-2",
      }),
    );
    expect(res).toEqual({ action: "ask", reason: "ancestor_dirty" });
  });

  it("B: yerel parmak izi üretilemezse (null) fail-closed bekleyen kayıt sayılır ve ask döner", () => {
    const res = decideDriveContinue(
      makeInput({
        dirtyAt: null,
        localContentFingerprint: null,
        lastSyncedContentFingerprint: "fp-local-1",
      }),
    );
    expect(res).toEqual({ action: "ask", reason: "ancestor_dirty" });
  });

  it("E1 (eski liste): uzak baş tabanın atasıysa geri sarma yok, skip(stale_remote_list) döner", () => {
    const res = decideDriveContinue(
      makeInput({
        remoteHead: {
          id: "file-old-0",
          modifiedTime: "2026-12-22T09:00:00.000Z",
          checksum: "0".repeat(64),
        },
        remotePreviousVersions: [],
        baseline: BASE_1,
        baselineAncestors: [{ id: "file-old-0", checksum: "0".repeat(64) }],
      }),
    );
    expect(res).toEqual({ action: "skip", reason: "stale_remote_list" });
  });

  it("E2 (aynı kimlik + farklı özet): ata sayılmaz, otomatik yükleme yok, notify döner", () => {
    const res = decideDriveContinue(
      makeInput({
        remotePreviousVersions: [
          { id: BASE_1.fileId, checksum: "f".repeat(64) },
        ],
      }),
    );
    expect(res).toEqual({ action: "notify", reason: "unrelated_remote" });
  });

  it("E3 (kardeş dal): ortak ata var ama taban uzak başın atası değil, notify döner", () => {
    const res = decideDriveContinue(
      makeInput({
        remoteHead: {
          id: "file-sibling-b",
          modifiedTime: "2026-12-22T12:00:00.000Z",
          checksum: "b".repeat(64),
        },
        remotePreviousVersions: [{ id: "file-root-0", checksum: "0".repeat(64) }],
        baseline: {
          fileId: "file-sibling-a",
          modifiedTime: "2026-12-22T11:00:00.000Z",
          checksum: "a".repeat(64),
        },
        baselineAncestors: [{ id: "file-root-0", checksum: "0".repeat(64) }],
      }),
    );
    expect(res).toEqual({ action: "notify", reason: "unrelated_remote" });
  });

  it("E4 (kopuk zincir / başka hesap): taban zincirde yok, notify döner", () => {
    const res = decideDriveContinue(
      makeInput({
        remotePreviousVersions: [{ id: "other-account-0", checksum: "9".repeat(64) }],
      }),
    );
    expect(res).toEqual({ action: "notify", reason: "unrelated_remote" });
  });

  it("F / baş=taban: uzak baş tabanla kimlik, zaman ve özet olarak aynıysa in_sync döner", () => {
    const res = decideDriveContinue(
      makeInput({
        remoteHead: {
          id: BASE_1.fileId,
          modifiedTime: BASE_1.modifiedTime,
          checksum: BASE_1.checksum,
        },
        remotePreviousVersions: [],
      }),
    );
    expect(res).toEqual({ action: "in_sync", reason: "same_head" });
  });

  it("H: yeni boş cihaz (taban yok, temizleme işareti yok) parmak izi olmasa da auto_load döner", () => {
    const res = decideDriveContinue(
      makeInput({
        isDeviceEmpty: true,
        baseline: null,
        hasClearedFlag: false,
        lastSyncedContentFingerprint: null,
        localContentFingerprint: "fp-empty",
        remoteContentFingerprint: "fp-remote-2",
      }),
    );
    expect(res).toEqual({ action: "auto_load", reason: "new_device_empty" });
  });

  it("I1: boş cihazda taban varsa sormadan yüklenmez, notify döner", () => {
    const res = decideDriveContinue(
      makeInput({
        isDeviceEmpty: true,
        baseline: BASE_1,
        hasClearedFlag: false,
      }),
    );
    expect(res).toEqual({ action: "notify", reason: "empty_with_baseline_or_cleared" });
  });

  it("I2: tabansız cihazda temizleme işareti varsa sormadan yüklenmez, notify döner", () => {
    const res = decideDriveContinue(
      makeInput({
        isDeviceEmpty: true,
        baseline: null,
        hasClearedFlag: true,
      }),
    );
    expect(res).toEqual({ action: "notify", reason: "empty_with_baseline_or_cleared" });
  });

  it("J: açık form veya çekmece varken A ve H ertelenir (defer)", () => {
    expect(decideDriveContinue(makeInput({ hasOpenUi: true }))).toEqual({
      action: "defer",
      reason: "open_ui_deferred",
    });
    expect(
      decideDriveContinue(
        makeInput({
          isDeviceEmpty: true,
          baseline: null,
          hasClearedFlag: false,
          hasOpenUi: true,
        }),
      ),
    ).toEqual({
      action: "defer",
      reason: "open_ui_deferred",
    });
  });

  it("N: çevrimdışı veya oturum yenileme gerektiğinde skip döner", () => {
    expect(decideDriveContinue(makeInput({ online: false }))).toEqual({
      action: "skip",
      reason: "offline_or_no_session",
    });
    expect(decideDriveContinue(makeInput({ sessionNeedsRefresh: true }))).toEqual({
      action: "skip",
      reason: "offline_or_no_session",
    });
  });

  it("O: şifreli yedek ve parola kilitliyken skip(passphrase_required), parola açılınca A/B döner", () => {
    expect(
      decideDriveContinue(
        makeInput({ remoteKind: "encrypted_v1", hasUnlockedPassphrase: false }),
      ),
    ).toEqual({ action: "skip", reason: "passphrase_required" });

    expect(
      decideDriveContinue(
        makeInput({ remoteKind: "encrypted_v1", hasUnlockedPassphrase: true }),
      ),
    ).toEqual({ action: "auto_load", reason: "ancestor_clean" });

    expect(
      decideDriveContinue(
        makeInput({
          remoteKind: "encrypted_v1",
          hasUnlockedPassphrase: true,
          dirtyAt: "2026-12-22T11:30:00.000Z",
        }),
      ),
    ).toEqual({ action: "ask", reason: "ancestor_dirty" });
  });

  it("P: çakışan dallar, bozuk, eksik veya v2 yedekte otomatik yükleme yok (skip)", () => {
    for (const remoteKind of [
      "conflict_branches",
      "ambiguous_remote",
      "corrupted_or_unknown",
      "unsupported_v2",
    ] as const) {
      expect(
        decideDriveContinue(makeInput({ remoteKind, remoteHead: null })),
      ).toEqual({ action: "skip", reason: "remote_conflict_or_invalid" });
    }
  });

  it("Q: depolama kilidi, eski sürüm veya hesap geçişinde skip(locked) döner", () => {
    expect(decideDriveContinue(makeInput({ storageProtectionLocked: true }))).toEqual({
      action: "skip",
      reason: "locked",
    });
    expect(decideDriveContinue(makeInput({ versionWriteBlocked: true }))).toEqual({
      action: "skip",
      reason: "locked",
    });
    expect(decideDriveContinue(makeInput({ accountSwitchInProgress: true }))).toEqual({
      action: "skip",
      reason: "locked",
    });
  });

  it("S: otomatik eşitleme kapalıysa skip(sync_disabled) döner", () => {
    expect(decideDriveContinue(makeInput({ autoSyncEnabled: false }))).toEqual({
      action: "skip",
      reason: "sync_disabled",
    });
  });

  it("U: veri yazıldı ama meta yazılamadıysa (içerik eşit) soru ve yükleme yok, onarım döner", () => {
    const res = decideDriveContinue(
      makeInput({
        lastSyncedContentFingerprint: null,
        localContentFingerprint: "fp-same-content",
        remoteContentFingerprint: "fp-same-content",
      }),
    );
    expect(res).toEqual({
      action: "in_sync",
      reason: "content_equal_repair_meta",
    });
  });

  it("Uzak Drive boşsa in_sync(remote_empty) döner", () => {
    const res = decideDriveContinue(
      makeInput({ remoteKind: "empty", remoteHead: null, remotePreviousVersions: [] }),
    );
    expect(res).toEqual({ action: "in_sync", reason: "remote_empty" });
  });
});
