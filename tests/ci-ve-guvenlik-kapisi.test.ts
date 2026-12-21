import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const CI_PATH = path.join(ROOT, ".github", "workflows", "ci.yml");
const GITIGNORE_PATH = path.join(ROOT, ".gitignore");
const AGENTS_PATH = path.join(ROOT, "AGENTS.md");
const KALITE_KAPISI_PATH = path.join(ROOT, "scripts", "kalite_kapisi.ps1");
const SECRET_SCANNER_PATH = path.join(ROOT, "scripts", "gizli_anahtar_tara.py");

function runSecretScanner(targetPath: string) {
  return spawnSync("python", [SECRET_SCANNER_PATH, "--path", targetPath], {
    cwd: ROOT,
    encoding: "utf-8",
  });
}

describe("CI ve Guvenlik Kapisi Kilidi", () => {
  it("ci.yml en az yetki ilkesiyle contents: read icerir ve write izni icermez", () => {
    const ciContent = fs.readFileSync(CI_PATH, "utf-8");

    expect(ciContent).toMatch(/permissions:\s*\r?\n\s+contents:\s*read\b/);
    expect(ciContent).not.toMatch(/:\s*write\b/i);
  });

  it("tum workflow dosyalari (ci, market-prices-cron, macro-cpi-cron) contents: read ve 40 haneli SHA ile sabitlidir", () => {
    const workflowFiles = ["ci.yml", "market-prices-cron.yml", "macro-cpi-cron.yml"];
    for (const fileName of workflowFiles) {
      const content = fs.readFileSync(path.join(ROOT, ".github", "workflows", fileName), "utf-8");
      expect(content).toMatch(/permissions:\s*\r?\n\s+contents:\s*read\b/);
      expect(content).not.toMatch(/:\s*write\b/i);

      const usesLines = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^(?:-\s*)?uses:\s*/.test(line));
      expect(usesLines.length).toBeGreaterThanOrEqual(2);
      for (const line of usesLines) {
        expect(line).toMatch(/uses:\s*[\w.-]+\/[\w.-]+@[0-9a-f]{40}(?:\s+#.*)?$/);
      }
    }
  });

  it("ci.yml zorunlu kalite ve guvenlik adimlarinin tamamini icerir", () => {
    const ciContent = fs.readFileSync(CI_PATH, "utf-8");

    expect(ciContent).toContain("tsc --noEmit");
    expect(ciContent).toContain("npm run lint");
    expect(ciContent).toContain("vitest run");
    expect(ciContent).toContain("pytest cron/tests");
    expect(ciContent).toContain("npm audit --omit=dev --audit-level=high");
    expect(ciContent).toContain("pip-audit");
    expect(ciContent).toContain("scripts/gizli_anahtar_tara.py");
  });

  it(".gitignore icinde .work/ kurali tanimlidir", () => {
    const gitignoreLines = fs
      .readFileSync(GITIGNORE_PATH, "utf-8")
      .split(/\r?\n/)
      .map((line) => line.trim());

    expect(gitignoreLines).toContain(".work/");
  });

  it("AGENTS.md satir sinirina (<= 125) uyar ve alan/ozellik test adlandirma kuralini icerir", () => {
    const agentsContent = fs.readFileSync(AGENTS_PATH, "utf-8");
    const lineCount = agentsContent.split(/\r?\n/).length;

    expect(lineCount).toBeLessThanOrEqual(125);
    expect(agentsContent).toMatch(/faz\*/i);
    expect(agentsContent).toMatch(/alan\/özellik/i);
  });

  it("AGENTS.md bayt sinirina (<= 12288) uyar", () => {
    const agentsContent = fs.readFileSync(AGENTS_PATH, "utf-8");
    const byteLength = Buffer.byteLength(agentsContent, "utf-8");

    expect(byteLength).toBeLessThanOrEqual(12288);
  });

  it("AGENTS.md PR sablonunun andigi dort zorunlu baslik adini icerir", () => {
    const agentsContent = fs.readFileSync(AGENTS_PATH, "utf-8");
    const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const requiredHeadings = [
      "Test güvenilirliği ve bağımsız inceleme",
      "Çalışma Disiplini",
      "Risk ve görev paylaşımı",
      "Zorunlu belge kontrolü",
    ];

    for (const heading of requiredHeadings) {
      expect(agentsContent).toMatch(new RegExp(`^#{1,3} ${escapeRegExp(heading)}\\s*$`, "m"));
    }
  });

  it("scripts/kalite_kapisi.ps1 gizli anahtar taramasi ve npm audit adimini cagirir", () => {
    const scriptContent = fs.readFileSync(KALITE_KAPISI_PATH, "utf-8");

    expect(scriptContent).toContain("scripts/gizli_anahtar_tara.py");
    expect(scriptContent).toContain("npm audit --omit=dev --audit-level=high");
    expect(scriptContent).toContain("pip-audit");
  });

  it("gizli_anahtar_tara.py sentetik secret dosyasinda 1, temiz dosyada 0 doner (kirmizi-yesil)", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kendi-rotan-secret-test-"));
    try {
      const dirtyDir = path.join(tmpDir, "dirty");
      const cleanDir = path.join(tmpDir, "clean");
      fs.mkdirSync(dirtyDir);
      fs.mkdirSync(cleanDir);

      // Calisma zamaninda birlestirilen sentetik sahte anahtarlar (repo taramasini etkilemez)
      const fakeGhToken = ["ghp", "_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("");
      const fakePgUrl = [
        "postgresql://",
        "neon_owner:",
        "Kr9xV2mPq8Lp4Wz1",
        "@ep-cool-forest-123456.eu-central-1.aws.neon.tech/neondb",
      ].join("");

      fs.writeFileSync(
        path.join(dirtyDir, "leaky.txt"),
        `TOKEN=${fakeGhToken}\nDB=${fakePgUrl}\n`,
        "utf-8",
      );
      fs.writeFileSync(
        path.join(cleanDir, "safe.txt"),
        "APP_ENV=test\nAPP_NAME=kendi_rotan\nCURRENCY=TRY\n",
        "utf-8",
      );

      const redResult = runSecretScanner(dirtyDir);
      expect(redResult.status).toBe(1);
      expect(redResult.stdout).toContain("***MASKED***");
      expect(redResult.stdout).not.toContain(fakeGhToken);
      expect(redResult.stdout).not.toContain("Kr9xV2mPq8Lp4Wz1");

      const greenResult = runSecretScanner(cleanDir);
      expect(greenResult.status).toBe(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
