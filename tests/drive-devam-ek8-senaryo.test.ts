// @vitest-environment happy-dom
import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Sifreleme AES-256-GCM + AAD + authTag + driveChain gercek kalir;
// yalnizca KDF maliyeti uzun senaryo kosusu icin hizlandirilir (EK8-A1).
vi.mock("@/core/crypto/argon2id", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/core/crypto/argon2id")>();
  const fastDerive = (pass: string | Uint8Array, salt: Uint8Array, len = 32): Uint8Array => {
    const h = crypto.createHash("sha256");
    h.update(typeof pass === "string" ? pass : Buffer.from(pass));
    h.update(Buffer.from(salt));
    return new Uint8Array(h.digest().subarray(0, len));
  };
  return {
    ...actual,
    argon2idRaw: (pass: string | Uint8Array, salt: Uint8Array, params?: { hashLength?: number }) =>
      fastDerive(pass, salt, params?.hashLength ?? 32),
    deriveKeyArgon2id: (pass: string | Uint8Array, salt: Uint8Array, params?: { hashLength?: number }) =>
      fastDerive(pass, salt, params?.hashLength ?? 32),
  };
});

import { runAsyncFuncScenario } from "./drive-ek8/funcScenarioRunner";
import { runAsyncHookScenario } from "./drive-ek8/hookScenarioRunner";

const DEFAULT_FUNC_SEEDS = [
  1148, 1445, 1630,
  ...Array.from({ length: 120 }, (_, i) => 1001 + i),
];
const DEFAULT_HOOK_SEEDS = Array.from({ length: 12 }, (_, i) => 5001 + i * 29);

describe("KR-DRIVE-DEVAM-01-EK9 · Gerçek araya girmeli senaryo testi (K1-K4)", () => {
  it("Fonksiyon düzeyi: gerçek araya girme, K1-K4 ve Bölüm F yeterlilik ölçüleri", async () => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    const envCount = Number(process.env.EK9_FUNC_SCENARIOS ?? "0");
    const seeds =
      Number.isInteger(envCount) && envCount > 0
        ? Array.from({ length: envCount }, (_, i) => 1001 + i)
        : DEFAULT_FUNC_SEEDS;

    let withPost = 0;
    let withEncPost = 0;
    let withAppliedLoad = 0;
    let withInterleaving = 0;

    for (const seed of seeds) {
      const res = await runAsyncFuncScenario(seed, 56);
      if (res.hadPost) withPost += 1;
      if (res.hadEncryptedPost) withEncPost += 1;
      if (res.hadAppliedLoad) withAppliedLoad += 1;
      if (res.hadInterleaving) withInterleaving += 1;
      expect(
        res.violation,
        `Func tohum ${seed} ihlal: ${res.violation} | Eylemler: ${res.actions.join(" -> ")}`,
      ).toBeNull();
    }

    const total = seeds.length;
    const postRate = withPost / total;
    const encRate = withEncPost / total;
    const loadRate = withAppliedLoad / total;
    const interleaveRate = withInterleaving / total;
    if (envCount > 0) {
      console.log(JSON.stringify({ level: "func", total, postRate, encRate, loadRate, interleaveRate }));
    }
    // Kisa kapi kosusu (123 tohum) zamanlamaya gore oynar; tam esikler buyuk kosuda aranir.
    const strict = total >= 1000;
    expect(postRate).toBeGreaterThanOrEqual(strict ? 0.6 : 0.5);
    expect(encRate).toBeGreaterThanOrEqual(strict ? 0.2 : 0.1);
    expect(loadRate).toBeGreaterThanOrEqual(strict ? 0.1 : 0.03);
    expect(interleaveRate).toBeGreaterThanOrEqual(0.3);
  }, 600_000);

  it("Kanca düzeyi (usePortfolioStore + useDriveAndFileBackup + useDriveAutoSync): K1-K4 ve araya girme", async () => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id";
    const envCount = Number(process.env.EK9_HOOK_SCENARIOS ?? "0");
    const seeds =
      Number.isInteger(envCount) && envCount > 0
        ? Array.from({ length: envCount }, (_, i) => 5001 + i)
        : DEFAULT_HOOK_SEEDS;

    let withPost = 0;
    let withInterleaving = 0;
    for (const seed of seeds) {
      const res = await runAsyncHookScenario(seed, 24);
      if (res.hadPost) withPost += 1;
      if (res.hadInterleaving) withInterleaving += 1;
      expect(
        res.violation,
        `Hook tohum ${seed} ihlal: ${res.violation} | Eylemler: ${res.actions.join(" -> ")}`,
      ).toBeNull();
    }
    const total = seeds.length;
    if (envCount > 0) {
      console.log(JSON.stringify({ level: "hook", total, postRate: withPost / total, interleaveRate: withInterleaving / total }));
    }
    expect(withInterleaving / total).toBeGreaterThanOrEqual(0.3);
  }, 600_000);
});
