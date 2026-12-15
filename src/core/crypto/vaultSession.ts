import { NonceRegistry } from "./encoding";
import { VaultCryptoError } from "./errors";
import {
  decryptVaultV2WithSessionKey,
  sealVaultV2Revision,
} from "./vaultEnvelopeV2";
import type {
  UnifiedVaultEnvelopeV2,
  VaultSessionKeyHandle,
} from "./vaultEnvelopeV2Types";

export const DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000;

export interface VaultSessionOptions {
  inactivityTimeoutMs?: number;
}

export type VaultSessionListener = (unlocked: boolean) => void;

/**
 * Yalnizca RAM icinde yasayan kasa oturum yoneticisi.
 *
 * Guvenlik sinirlari:
 * - Acik DEK baytlari, parola veya kurtarma kodu ASLA saklanmaz; yalnizca
 *   disa aktarilamaz (extractable: false) CryptoKey referansi bellekte tutulur.
 * - localStorage, sessionStorage, IndexedDB, cerez veya gunluklere yazim YAPILMAZ.
 * - Kalici "Bu cihazi hatirla" davranisi yoktur.
 * - Kilitleme veya hareketsizlik suresi doldugunda oturum referanslari temizlenir.
 *   (Not: JavaScript calisma ortaminda cop toplayici kopyalari uzerinde kesin
 *   fiziksel bellek silme garantisi verilmez.)
 */
export class RamVaultSession {
  private handle: VaultSessionKeyHandle | null = null;
  private nonceRegistry: NonceRegistry | null = null;
  private lastActivityMs = 0;
  private readonly inactivityTimeoutMs: number;
  private readonly listeners = new Set<VaultSessionListener>();

  constructor(options: VaultSessionOptions = {}) {
    const timeout = options.inactivityTimeoutMs ?? DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS;
    this.inactivityTimeoutMs = Number.isFinite(timeout) && timeout > 0
      ? Math.trunc(timeout)
      : DEFAULT_VAULT_INACTIVITY_TIMEOUT_MS;
  }

  public unlock(handle: VaultSessionKeyHandle, nowMs: number = Date.now()): void {
    if (!handle?.dekKey || handle.dekKey.extractable !== false) {
      throw new VaultCryptoError(
        "INVALID_KEY",
        "Oturum yalnizca disa aktarilamaz (extractable: false) kasa anahtari kabul eder.",
      );
    }
    this.handle = {
      ...handle,
      keySlots: handle.keySlots.map((slot) => ({ ...slot })),
    };
    this.nonceRegistry = new NonceRegistry();
    this.lastActivityMs = nowMs;
    this.emit(true);
  }

  public isUnlocked(nowMs: number = Date.now()): boolean {
    if (!this.handle) return false;
    if (nowMs - this.lastActivityMs >= this.inactivityTimeoutMs) {
      this.lock();
      return false;
    }
    return true;
  }

  public touch(nowMs: number = Date.now()): void {
    if (!this.isUnlocked(nowMs)) return;
    this.lastActivityMs = nowMs;
  }

  public getVaultId(nowMs: number = Date.now()): string | null {
    return this.isUnlocked(nowMs) ? (this.handle?.vaultId ?? null) : null;
  }

  public getLatestRevisionId(nowMs: number = Date.now()): string | null {
    return this.isUnlocked(nowMs) ? (this.handle?.latestRevisionId ?? null) : null;
  }

  public lock(): void {
    const wasUnlocked = this.handle !== null;
    this.handle = null;
    this.nonceRegistry?.clear();
    this.nonceRegistry = null;
    this.lastActivityMs = 0;
    if (wasUnlocked) {
      this.emit(false);
    }
  }

  public subscribe(listener: VaultSessionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private requireActiveHandle(nowMs: number): { handle: VaultSessionKeyHandle; registry: NonceRegistry } {
    if (!this.isUnlocked(nowMs) || !this.handle || !this.nonceRegistry) {
      throw new VaultCryptoError(
        "SESSION_LOCKED",
        "Kasa oturumu kilitli. Devam etmek icin parolaniz veya kurtarma kodunuzla oturumu acin.",
      );
    }
    this.lastActivityMs = nowMs;
    return { handle: this.handle, registry: this.nonceRegistry };
  }

  /**
   * Kilitsiz oturumda tekrar parola sormadan yeni v2 revizyonu sifreler.
   */
  public async sealRevision<T>(
    payload: T,
    options: { revisionId?: string; parentRevisionId?: string | null; createdAt?: string; iv?: Uint8Array; nowMs?: number } = {},
  ): Promise<UnifiedVaultEnvelopeV2> {
    const { handle, registry } = this.requireActiveHandle(options.nowMs ?? Date.now());
    const envelope = await sealVaultV2Revision({
      payload,
      sessionKey: handle,
      revisionId: options.revisionId,
      parentRevisionId: options.parentRevisionId,
      createdAt: options.createdAt,
      iv: options.iv,
      nonceRegistry: registry,
    });
    if (this.handle && this.handle.vaultId === envelope.vaultId) {
      this.handle = { ...this.handle, latestRevisionId: envelope.revisionId };
    }
    return envelope;
  }

  /**
   * Kilitsiz oturumda tekrar parola sormadan v2 kasa zarfini cozer.
   */
  public async decryptEnvelope<T>(
    rawEnvelope: string | unknown,
    nowMs: number = Date.now(),
  ): Promise<{ payload: T; envelope: UnifiedVaultEnvelopeV2 }> {
    const { handle } = this.requireActiveHandle(nowMs);
    return decryptVaultV2WithSessionKey<T>(rawEnvelope, handle);
  }

  private emit(unlocked: boolean): void {
    for (const listener of this.listeners) {
      try {
        listener(unlocked);
      } catch {
        // Dinleyici hatasi oturum durumunu bozmaz.
      }
    }
  }
}
