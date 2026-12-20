"use client";

import {
  encryptVaultRecord,
  inspectPlaintextLeakage,
  type EncryptedEnvelopeV2,
} from "@/core/crypto";
import {
  VERSION_STALE_BLOCK_MESSAGE,
  evaluateVersionWriteGate,
} from "@/components/pwa/versionStaleSignal";
import { beginVersionBusy, endVersionBusy } from "@/components/pwa/versionBusyGuard";
import type { VaultImportPlan } from "@/core/finance";

const STORAGE_KEY = "kendi_rotan_import_vault_v1";
export const MAX_LOCAL_IMPORT_VAULT_RECORDS = 50;

/** Yalnızca geçerli satırları AES-256-GCM zarfıyla yerel kasaya yazar. */
export async function sealVaultImportPlan(
  plan: VaultImportPlan,
  deviceId: string,
): Promise<EncryptedEnvelopeV2> {
  const preGate = evaluateVersionWriteGate();
  if (preGate.blocked) {
    throw new Error(preGate.message ?? VERSION_STALE_BLOCK_MESSAGE);
  }
  if (plan.transactions.length === 0 || plan.acceptedCount !== plan.transactions.length) {
    throw new Error("Kasaya yalnızca geçerli satırlar aktarılabilir.");
  }

  beginVersionBusy();
  try {
    const envelope = await encryptVaultRecord(
      {
        fileFingerprint: plan.fileFingerprint,
        skippedCount: plan.skippedCount,
        transactions: plan.transactions,
      },
      `kendi-rotan/local-import-vault/v1|${deviceId}`,
      { recordType: "transaction" },
    );

    const postGate = evaluateVersionWriteGate();
    if (postGate.blocked) {
      throw new Error(postGate.message ?? VERSION_STALE_BLOCK_MESSAGE);
    }

    const leakage = inspectPlaintextLeakage(envelope);
    if (!leakage.clean) {
      throw new Error("Kasa zarfı düz metin finansal alan içeriyor.");
    }

    if (typeof localStorage !== "undefined") {
      let previous: EncryptedEnvelopeV2[] = [];
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            previous = parsed as EncryptedEnvelopeV2[];
          }
        }
      } catch {
        previous = [];
      }
      previous.push(envelope);
      const bounded = previous.slice(-MAX_LOCAL_IMPORT_VAULT_RECORDS);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
    }

    return envelope;
  } finally {
    endVersionBusy();
  }
}
