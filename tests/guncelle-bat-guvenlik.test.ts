import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const BAT_PATH = path.resolve(__dirname, "..", "Guncelle_ve_Yayinla.bat");

function readBat(): string {
  return fs.readFileSync(BAT_PATH, "utf8");
}

describe("Guncelle_ve_Yayinla.bat guvenlik", () => {
  it("bat dosyasi kokte vardir, UTF-8 BOM'suzdur ve CRLF kullanir", () => {
    expect(fs.existsSync(BAT_PATH)).toBe(true);
    const buf = fs.readFileSync(BAT_PATH);
    expect(buf.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
    const text = buf.toString("utf8");
    expect(text.includes("\r\n")).toBe(true);
    expect(text.replace(/\r\n/g, "").includes("\n")).toBe(false);
    expect(text.startsWith("@echo off\r\nsetlocal EnableExtensions\r\nchcp 65001 >nul\r\ncd /d \"%~dp0\"\r\n")).toBe(
      true,
    );
  });

  it("kalite kapisini cagirir ve basarisiz errorlevel commit ile push'u iptal eder", () => {
    const text = readBat();
    const qualityIdx = text.indexOf(
      'powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\kalite_kapisi.ps1"',
    );
    const failIdx = text.indexOf("Kalite kapisi basarisiz oldu. Commit ve push iptal edildi.");
    const commitIdx = text.indexOf('git commit -m "%COMMIT_MSG%"');
    const emptyIdx = text.indexOf("Gonderilecek degisiklik bulunamadi.");
    expect(qualityIdx).toBeGreaterThan(-1);
    expect(emptyIdx).toBeGreaterThan(-1);
    expect(emptyIdx).toBeLessThan(qualityIdx);
    expect(text.slice(emptyIdx, qualityIdx)).toContain("pause");
    expect(text.slice(emptyIdx, qualityIdx)).toContain("exit /b 0");
    expect(failIdx).toBeGreaterThan(qualityIdx);
    expect(commitIdx).toBeGreaterThan(failIdx);
    expect(text.slice(qualityIdx, failIdx)).toMatch(/if errorlevel 1/);
    expect(text.slice(failIdx, failIdx + 160)).toContain("exit /b 1");
  });

  it("main disindaki dalda sorar ve varsayilan olarak iptal eder", () => {
    const text = readBat();
    const branchOkIdx = text.indexOf("\r\n:BranchOk\r\n");
    expect(text).toContain("git rev-parse --abbrev-ref HEAD");
    expect(text).toContain('if /I "%CURRENT_BRANCH%"=="main" goto :BranchOk');
    expect(branchOkIdx).toBeGreaterThan(-1);
    const beforeBranchOk = text.slice(0, branchOkIdx);
    expect(beforeBranchOk).toContain('set "DEVAM=H"');
    expect(beforeBranchOk).toContain('if /I not "%DEVAM%"=="E"');
    expect(beforeBranchOk).toContain("exit /b 0");
  });

  it("yayin onayi yalnizca E ile devam eder", () => {
    const text = readBat();
    const publishIdx = text.indexOf("\r\n:Publish\r\n");
    expect(text).toContain(
      "Bu degisiklikler commit edilip origin/%CURRENT_BRANCH% uzerine gonderilsin mi? (E/H):",
    );
    expect(text).toContain('set "ONAY=H"');
    expect(text).toContain('if /I "%ONAY%"=="E" goto :Publish');
    expect(publishIdx).toBeGreaterThan(-1);
    const publish = text.slice(publishIdx);
    expect(publish).toContain("git add -A");
    expect(publish).toContain('git commit -m "%COMMIT_MSG%"');
    expect(publish).toContain('git push origin "%CURRENT_BRANCH%"');
    expect(publish).toContain("Tamamlandi! Degisiklikler GitHub'a gonderildi.");
    expect(text).toContain("Gonderilecek degisiklik bulunamadi.");
  });
});
