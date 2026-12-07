import { describe, expect, it } from "vitest";
import { GET as getVault, POST as postVault } from "@/app/api/vault/route";
import {
  exportEncryptedVaultBackup,
  importEncryptedVaultBackup,
  inspectPlaintextLeakage,
} from "@/core/crypto";
import { createAnonymousSession, deriveVaultAuthProof } from "@/core/finance/anonymousSession";

describe("Faz 8 — Zero-Knowledge Kasa UI/API Entegrasyonu", () => {
  it("GET /api/vault gecersiz deviceId parametresini HTTP 400 ile reddeder", async () => {
    const req = new Request("http://localhost:3000/api/vault?deviceId=not-a-uuid");
    const res = await getVault(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe("INVALID_DEVICE_ID");
  });

  it("POST /api/vault duz metin finansal alan iceren istegi HTTP 400 ile reddeder", async () => {
    const session = createAnonymousSession({
      nextBytes: (n) => new Uint8Array(n).fill(7),
    });
    const req = new Request("http://localhost:3000/api/vault", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Vault-Proof": deriveVaultAuthProof(session.recoveryCode),
      },
      body: JSON.stringify({
        deviceId: session.deviceId,
        holdings: [{ symbol: "THYAO.IS", costTry: "1000" }],
      }),
    });
    const res = await postVault(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe("PLAINTEXT_FINANCIAL_FIELD");
  });

  it("sifreli kasa zarfi sunucuya sifir duz metin sizdirir ve yeni cihazda cozulur", async () => {
    const session = createAnonymousSession({
      nextBytes: (n) => new Uint8Array(n).fill(11),
    });
    const sampleState = {
      version: 1 as const,
      deviceId: session.deviceId,
      displayCurrency: "TRY" as const,
      usdTryRate: "36.00",
      holdings: [
        {
          id: "h-1",
          symbol: "THYAO.IS",
          name: "Türk Hava Yolları",
          assetClass: "BIST" as const,
          currency: "TRY" as const,
          quantity: "500",
          marketValueTry: "160000",
          costTry: "125000",
        },
      ],
      cashflows: [
        {
          id: "cf-1",
          flowType: "INCOME" as const,
          category: "SALARY" as const,
          amount: "85000",
          currency: "TRY" as const,
          flowDate: "2026-01-15",
        },
      ],
      fireSettings: {
        annualExpense: "420000",
        withdrawalRate: "0.04",
        expectedRealReturn: "0.05",
      },
    };

    const { backup, json } = await exportEncryptedVaultBackup({
      deviceId: session.deviceId,
      recoveryCode: session.recoveryCode,
      passphrase: "test-kasa-parolasi",
      payload: sampleState,
    });

    const apiPayload = {
      deviceId: session.deviceId,
      envelope: backup.envelope,
    };

    const leakage = inspectPlaintextLeakage(apiPayload);
    expect(leakage.clean).toBe(true);
    expect(leakage.financialFields).toHaveLength(0);
    expect(leakage.secretFields).toHaveLength(0);

    const req = new Request("http://localhost:3000/api/vault", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Vault-Proof": deriveVaultAuthProof(session.recoveryCode),
      },
      body: JSON.stringify(apiPayload),
    });
    const res = await postVault(req);
    expect([201, 503]).toContain(res.status);

    const restored = await importEncryptedVaultBackup<typeof sampleState>(
      json,
      session.recoveryCode,
      { passphrase: "test-kasa-parolasi" },
    );
    expect(restored.payload.holdings[0]?.costTry).toBe("125000");
    expect(restored.payload.cashflows[0]?.amount).toBe("85000");
  });
});
