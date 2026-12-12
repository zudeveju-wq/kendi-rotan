// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { applyBesContractStateContributionUpdateToState } from "@/components/dashboard/besStateContributionWrites";
import {
  createDefaultState,
  STORAGE_KEY,
  type StoredAppState,
} from "@/components/dashboard/portfolioStoreDefaults";
import {
  parseStoredAppState,
  writeStoredAppState,
} from "@/components/dashboard/portfolioStoreStorage";
import { restoreStoredRecords } from "@/components/dashboard/recordLifecycle";
import {
  MAX_TOMBSTONES,
  sanitizeDeletedRecords,
  TOMBSTONE_RETENTION_DAYS,
} from "@/components/dashboard/recordTombstones";
import {
  computePayloadChecksum,
  createBackupEnvelope,
  parseAndValidateBackupEnvelope,
  serializeBackupEnvelope,
} from "@/lib/backup/backupEnvelope";
import { makePayload } from "@/lib/backup/__tests__/backupFixtures";
import type { BesContract } from "@/core/finance";

function makeMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

function makeBesState(): StoredAppState {
  const base = createDefaultState();
  const contract: BesContract = {
    id: "D1479138",
    provider: "AgeSA",
    label: "BES Sözleşme 1",
    startDate: "2022-01-15",
    portfolioId: "pf-bes",
    funds: [{ symbol: "AEG", weightPercent: "100.00" }],
    stateContributionMode: "AMOUNT_ONLY",
    recurringPlan: {
      enabled: true,
      paused: false,
      amountTry: "5000.00",
      dayOfMonth: 5,
      paymentMethod: "BANK_ACCOUNT",
      settlementDays: 2,
      processedMonths: [],
    },
  };
  return {
    ...base,
    isDemoData: false,
    portfolios: [
      { id: "pf-default", name: "Ana Portföy", createdAt: "2025-01-01T00:00:00.000Z" },
      { id: "pf-bes", name: "Emeklilik", createdAt: "2025-01-01T00:00:00.000Z" },
    ],
    besContracts: [contract],
    holdings: [
      {
        id: "h-bes-part",
        symbol: "AEG",
        name: "Katılımcı Fonu",
        assetClass: "FUND",
        subType: "EMEKLILIK",
        currency: "TRY",
        quantity: "100.000000",
        marketValueTry: "10000.00",
        costTry: "8000.00",
        besContractId: "D1479138",
        portfolioId: "pf-bes",
      },
    ],
  };
}

describe("Madde 18 — BES-DK portföy mirası, tombstone budaması ve eski kasa temizliği", () => {
  it("yeni oluşturulan BES-DK kaydı bağlı olduğu sözleşmenin portfolioId değerini miras alır", () => {
    const state = makeBesState();
    const updated = applyBesContractStateContributionUpdateToState(state, {
      contractId: "D1479138",
      asOfDate: "2026-12-12",
      stateContributionBalanceTry: "3000.00",
      statePrincipalTry: "2500.00",
      trackWithBefas: false,
    });
    const dk = updated.holdings.find((h) => h.isBesStateContribution && h.besContractId === "D1479138");
    expect(dk).toBeDefined();
    expect(dk?.symbol).toBe("BES-DK");
    expect(dk?.portfolioId).toBe("pf-bes");
  });

  it("sözleşme.portfolioId yoksa katılımcı BES fonunun portföyünü miras alır", () => {
    const state = makeBesState();
    const contractWithoutPid = { ...state.besContracts![0] };
    delete contractWithoutPid.portfolioId;
    const updated = applyBesContractStateContributionUpdateToState(
      { ...state, besContracts: [contractWithoutPid] },
      {
        contractId: "D1479138",
        asOfDate: "2026-12-12",
        stateContributionBalanceTry: "1500.00",
      },
    );
    const dk = updated.holdings.find((h) => h.isBesStateContribution);
    expect(dk?.portfolioId).toBe("pf-bes");
  });

  it("yanlış portföye düşmüş BES-DK kaydını (D1479138 vakası) okuma ve geri yüklemede otomatik onarır", () => {
    const state = makeBesState();
    const corruptedState: StoredAppState = {
      ...state,
      holdings: [
        ...state.holdings,
        {
          id: "h-bes-dk-wrong",
          symbol: "BES-DK",
          name: "Devlet Katkısı",
          assetClass: "FUND",
          subType: "EMEKLILIK",
          currency: "TRY",
          quantity: "1.000000",
          marketValueTry: "4000.00",
          costTry: "3000.00",
          isBesStateContribution: true,
          besContractId: "D1479138",
          portfolioId: "pf-default",
        },
      ],
    };

    const parsed = parseStoredAppState(JSON.stringify(corruptedState), createDefaultState());
    const parsedDk = parsed?.holdings.find((h) => h.id === "h-bes-dk-wrong");
    expect(parsedDk?.portfolioId).toBe("pf-bes");

    const restored = restoreStoredRecords(createDefaultState(), corruptedState);
    const restoredDk = restored.holdings.find((h) => h.id === "h-bes-dk-wrong");
    expect(restoredDk?.portfolioId).toBe("pf-bes");
  });

  it("90 günden eski 300+ tombstone kaydını budar ve taze kayıtları en güncel 200 ile sınırlar", () => {
    const now = Date.parse("2026-12-12T12:00:00.000Z");
    const dayMs = 24 * 60 * 60 * 1000;
    const oldTs = new Date(now - (TOMBSTONE_RETENTION_DAYS + 10) * dayMs).toISOString();

    const oldMap: Record<string, string> = {};
    for (let i = 0; i < 320; i += 1) {
      oldMap[`holding:old-${i}`] = oldTs;
    }
    expect(sanitizeDeletedRecords(oldMap, now)).toBeUndefined();

    const mixedMap: Record<string, string> = { ...oldMap };
    for (let i = 0; i < 250; i += 1) {
      mixedMap[`holding:fresh-${i}`] = new Date(now - i * 1000).toISOString();
    }
    const pruned = sanitizeDeletedRecords(mixedMap, now);
    expect(pruned).toBeDefined();
    const keys = Object.keys(pruned!);
    expect(keys).toHaveLength(MAX_TOMBSTONES);
    expect(MAX_TOMBSTONES).toBe(200);
    expect(keys.some((k) => k.startsWith("holding:old-"))).toBe(false);
    expect(pruned!["holding:fresh-0"]).toBeDefined();
    expect(pruned!["holding:fresh-249"]).toBeUndefined();
  });

  it("yerel depolama ve yeni yedekte eski Bulut Kasa alanlarını temizler, eski yedekten sorunsuz okur", async () => {
    const storage = makeMemoryStorage();
    const state = {
      ...makeBesState(),
      vaultVersion: 7,
      syncedVaultDeviceId: "11111111-1111-4111-8111-111111111111",
    } as StoredAppState;

    const persistResult = writeStoredAppState(state, { storage });
    expect(persistResult.written).toBe(true);
    const savedRaw = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    expect("vaultVersion" in savedRaw).toBe(false);
    expect("syncedVaultDeviceId" in savedRaw).toBe(false);

    const freshEnvelope = await createBackupEnvelope({
      ...makePayload(),
      vaultVersion: 5,
      syncedVaultDeviceId: "22222222-2222-4222-8222-222222222222",
    });
    expect("vaultVersion" in freshEnvelope.payload).toBe(false);
    expect("syncedVaultDeviceId" in freshEnvelope.payload).toBe(false);

    const legacyPayload = {
      ...makePayload(),
      vaultVersion: 9,
      syncedVaultDeviceId: "33333333-3333-4333-8333-333333333333",
    };
    const legacyChecksum = await computePayloadChecksum(legacyPayload);
    const legacyEnvelopeJson = serializeBackupEnvelope({
      schemaVersion: 2,
      format: "kendi-rotan/backup/v2",
      exportedAt: "2026-12-01T10:00:00.000Z",
      appVersion: "0.1.0",
      checksumSha256: legacyChecksum,
      integritySha256: legacyChecksum,
      payload: legacyPayload,
    });
    const parsedLegacy = await parseAndValidateBackupEnvelope(legacyEnvelopeJson);
    expect("vaultVersion" in parsedLegacy.payload).toBe(false);
    expect("syncedVaultDeviceId" in parsedLegacy.payload).toBe(false);
  });
});
