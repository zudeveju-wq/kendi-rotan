// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupError, createBackupEnvelope, serializeBackupEnvelope } from "../backupEnvelope";
import { buildBackupFileName, exportBackupToFile, readBackupFromFile } from "../fileBackup";
import { makePayload } from "./backupFixtures";

const NOW = new Date(2026, 11, 8, 12, 0, 0);

describe("dosya yedegi", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("dosya adi kendi-rotan-yedek-YYYY-MM-DD.json bicimindedir", () => {
    expect(buildBackupFileName(NOW)).toBe("kendi-rotan-yedek-2026-12-08.json");
  });

  it("UTF-8 JSON Blob indirir ve object URL'i iptal eder", async () => {
    const envelope = await createBackupEnvelope(makePayload(), { now: NOW });
    const createUrl = vi.fn(() => "blob:test");
    const revokeUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const clicked: Array<{ download: string; href: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ download: this.download, href: this.href });
    });

    const name = await exportBackupToFile(envelope, NOW);

    expect(name).toBe("kendi-rotan-yedek-2026-12-08.json");
    expect(clicked).toEqual([{ download: name, href: "blob:test" }]);
    const blob = (createUrl.mock.calls[0] as unknown as [Blob])[0];
    expect(blob.type).toBe("application/json;charset=utf-8");
    expect(await blob.text()).toBe(serializeBackupEnvelope(envelope));
    expect(revokeUrl).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeUrl).toHaveBeenCalledWith("blob:test");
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
