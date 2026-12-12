// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveFileExportFeedback } from "@/components/backup/backupUiHelpers";
import { BackupError, createBackupEnvelope, serializeBackupEnvelope } from "../backupEnvelope";
import {
  buildBackupFileName,
  exportBackupToFile,
  readBackupFromFile,
  REVOKE_DELAY_MS,
} from "../fileBackup";
import { makePayload } from "./backupFixtures";

const NOW = new Date(2026, 11, 8, 12, 0, 0);

function mockNavigatorProps(props: Partial<Record<"userAgent" | "maxTouchPoints" | "canShare" | "share", unknown>>) {
  Object.entries(props).forEach(([key, value]) => {
    Object.defineProperty(navigator, key, {
      configurable: true,
      writable: true,
      value,
    });
  });
}

describe("dosya yedegi", () => {
  const originalUserAgent = navigator.userAgent;
  const originalMaxTouchPoints = navigator.maxTouchPoints;
  const originalCanShare = (navigator as Navigator & { canShare?: unknown }).canShare;
  const originalShare = (navigator as Navigator & { share?: unknown }).share;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    mockNavigatorProps({
      userAgent: originalUserAgent,
      maxTouchPoints: originalMaxTouchPoints,
      canShare: originalCanShare,
      share: originalShare,
    });
  });

  it("dosya adi kendi-rotan-yedek-YYYY-MM-DD.json bicimindedir", () => {
    expect(buildBackupFileName(NOW)).toBe("kendi-rotan-yedek-2026-12-08.json");
  });

  it("masaustunde UTF-8 JSON Blob indirir ve object URL'i gecikmeli (15 sn) iptal eder", async () => {
    mockNavigatorProps({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      maxTouchPoints: 0,
      canShare: undefined,
      share: undefined,
    });
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    const createUrl = vi.fn(() => "blob:test");
    const revokeUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const clicked: Array<{ download: string; href: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ download: this.download, href: this.href });
    });

    const result = await exportBackupToFile(envelope, NOW);

    expect(result).toEqual({ status: "downloaded", fileName: "kendi-rotan-yedek-2026-12-08.json" });
    expect(clicked).toEqual([{ download: result.fileName, href: "blob:test" }]);
    const blob = (createUrl.mock.calls[0] as unknown as [Blob])[0];
    expect(blob.type).toBe("application/json;charset=utf-8");
    expect(await blob.text()).toBe(serializeBackupEnvelope(envelope));
    expect(revokeUrl).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REVOKE_DELAY_MS - 1);
    expect(revokeUrl).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revokeUrl).toHaveBeenCalledWith("blob:test");
  });

  it("mobil ortamda Web Share API destekleniyorsa paylasim yapar (shared)", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn().mockReturnValue(true);
    mockNavigatorProps({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36",
      maxTouchPoints: 5,
      canShare,
      share,
    });
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    const createUrl = vi.fn(() => "blob:unused");
    Object.assign(URL, { createObjectURL: createUrl });

    const result = await exportBackupToFile(envelope, NOW);

    expect(result).toEqual({ status: "shared", fileName: "kendi-rotan-yedek-2026-12-08.json" });
    expect(canShare).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
    const payload = share.mock.calls[0][0] as { files: File[]; title: string };
    expect(payload.files[0]?.name).toBe("kendi-rotan-yedek-2026-12-08.json");
    expect(createUrl).not.toHaveBeenCalled();
  });

  it("mobil Web Share iptal edildiginde (AbortError) cancelled dondurur ve sahte toast uretmez", async () => {
    const abortError = Object.assign(new Error("User cancelled"), { name: "AbortError" });
    const share = vi.fn().mockRejectedValue(abortError);
    const canShare = vi.fn().mockReturnValue(true);
    mockNavigatorProps({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36",
      maxTouchPoints: 5,
      canShare,
      share,
    });
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });

    const result = await exportBackupToFile(envelope, NOW);

    expect(result).toEqual({ status: "cancelled", fileName: "kendi-rotan-yedek-2026-12-08.json" });
    expect(resolveFileExportFeedback(result)).toEqual({});
  });

  it("mobil Web Share desteklenmiyorsa gecikmeli revoke fallback ile downloaded dondurur", async () => {
    mockNavigatorProps({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36",
      maxTouchPoints: 5,
      canShare: () => false,
      share: vi.fn(),
    });
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    const createUrl = vi.fn(() => "blob:android-fallback");
    const revokeUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const result = await exportBackupToFile(envelope, NOW);

    expect(result).toEqual({ status: "downloaded", fileName: "kendi-rotan-yedek-2026-12-08.json" });
    expect(REVOKE_DELAY_MS).toBeGreaterThanOrEqual(15_000);
    expect(revokeUrl).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REVOKE_DELAY_MS);
    expect(revokeUrl).toHaveBeenCalledWith("blob:android-fallback");
    expect(resolveFileExportFeedback(result).toast).toContain("kendi-rotan-yedek-2026-12-08.json");
  });

  it("bozulmus zarfi indirmeyi reddeder", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    envelope.payload.usdTryRate = "1";
    const createUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl });
    await expect(exportBackupToFile(envelope, NOW)).rejects.toMatchObject({ code: "CHECKSUM_MISMATCH" });
    expect(createUrl).not.toHaveBeenCalled();
  });

  it("gecerli dosyayi okuyup zarf ve ozet dondurur", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    const file = new File([serializeBackupEnvelope(envelope)], "yedek.json", { type: "application/json" });
    const result = await readBackupFromFile(file);
    expect(result.envelope).toEqual(envelope);
    expect(result.summary).toMatchObject({ portfolioCount: 2, assetCount: 2, tradeCount: 3 });
  });

  it("10 MB ustu dosyayi icerigini okumadan reddeder", async () => {
    const file = new File(["{}"], "buyuk.json");
    Object.defineProperty(file, "size", { value: 10 * 1024 * 1024 + 1 });
    const textSpy = vi.spyOn(file, "text");
    await expect(readBackupFromFile(file)).rejects.toMatchObject({ code: "TOO_LARGE" });
    expect(textSpy).not.toHaveBeenCalled();
  });

  it("bos ve bozuk JSON dosyasini reddeder", async () => {
    await expect(readBackupFromFile(new File([], "bos.json"))).rejects.toBeInstanceOf(BackupError);
    await expect(readBackupFromFile(new File(["<html>"], "x.json"))).rejects.toMatchObject({
      code: "INVALID_JSON",
    });
  });
});
