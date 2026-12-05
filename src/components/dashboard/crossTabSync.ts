"use client";

import { STORAGE_KEY } from "./portfolioStoreDefaults";

export const CROSS_TAB_CHANNEL_NAME = "kendi_rotan_sync_v1";
export const CROSS_TAB_SIGNAL_STORAGE_KEY = "kendi_rotan_cross_tab_signal_v1";

const VAULT_META_KEYS = new Set<string>([
  "kendi_rotan_vault_outbox_v1",
  "kendi_rotan_vault_sync_meta_v1",
]);

export type CrossTabMessageType = "STATE_UPDATED" | "VAULT_META_UPDATED" | "VAULT_LOCKED";

export interface CrossTabMessage {
  type: CrossTabMessageType;
  tabId: string;
  timestamp: number;
  reason?: string;
}

export interface CrossTabChannelLike {
  postMessage: (message: unknown) => void;
  addEventListener: (type: "message", listener: (event: { data: unknown }) => void) => void;
  removeEventListener: (type: "message", listener: (event: { data: unknown }) => void) => void;
  close?: () => void;
}

export interface CrossTabBridgeOptions {
  tabId?: string;
  channelName?: string;
  createChannel?: (name: string) => CrossTabChannelLike | null;
  storage?: Pick<Storage, "setItem">;
  windowLike?: Pick<Window, "addEventListener" | "removeEventListener">;
}

export interface CrossTabBridge {
  readonly tabId: string;
  publish: (type: CrossTabMessageType, reason?: string) => void;
  subscribe: (listener: (message: CrossTabMessage) => void) => () => void;
  dispose: () => void;
}

function generateTabId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isCrossTabMessageType(value: unknown): value is CrossTabMessageType {
  return value === "STATE_UPDATED" || value === "VAULT_META_UPDATED" || value === "VAULT_LOCKED";
}

function parseCrossTabMessage(raw: unknown): CrossTabMessage | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isCrossTabMessageType(obj.type) ||
    typeof obj.tabId !== "string" ||
    obj.tabId.length === 0 ||
    typeof obj.timestamp !== "number"
  ) {
    return null;
  }
  return {
    type: obj.type,
    tabId: obj.tabId,
    timestamp: obj.timestamp,
    ...(typeof obj.reason === "string" ? { reason: obj.reason } : {}),
  };
}

function defaultCreateChannel(name: string): CrossTabChannelLike | null {
  if (typeof BroadcastChannel === "undefined") {
    return null;
  }
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

/**
 * BroadcastChannel + storage event fallback tabanli coklu sekme senkron koprusu.
 * Her sekme kendi tabId'sini tasir ve kendi yayinladigi mesajlari yoksayar (sonsuz dongu onleme).
 */
export function createCrossTabSyncBridge(options: CrossTabBridgeOptions = {}): CrossTabBridge {
  const tabId = options.tabId ?? generateTabId();
  const channelName = options.channelName ?? CROSS_TAB_CHANNEL_NAME;
  const listeners = new Set<(message: CrossTabMessage) => void>();

  const channelFactory = options.createChannel ?? defaultCreateChannel;
  const channel = channelFactory(channelName);

  const win =
    options.windowLike ?? (typeof window !== "undefined" ? window : undefined);
  const storage =
    options.storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);

  const emit = (message: CrossTabMessage) => {
    if (message.tabId === tabId) {
      return;
    }
    for (const listener of listeners) {
      try {
        listener(message);
      } catch {
        // Dinleyici hatasi diger dinleyicileri engellemez.
      }
    }
  };

  const handleChannelMessage = (event: { data: unknown }) => {
    const parsed = parseCrossTabMessage(event.data);
    if (parsed) {
      emit(parsed);
    }
  };

  const handleStorageEvent = (event: Event) => {
    const storageEvent = event as StorageEvent;
    if (!storageEvent.key) {
      return;
    }
    if (storageEvent.key === STORAGE_KEY && storageEvent.newValue) {
      emit({
        type: "STATE_UPDATED",
        tabId: "storage-peer",
        timestamp: Date.now(),
      });
      return;
    }
    if (VAULT_META_KEYS.has(storageEvent.key)) {
      emit({
        type: "VAULT_META_UPDATED",
        tabId: "storage-peer",
        timestamp: Date.now(),
      });
      return;
    }
    if (storageEvent.key === CROSS_TAB_SIGNAL_STORAGE_KEY && storageEvent.newValue) {
      try {
        const parsed = parseCrossTabMessage(JSON.parse(storageEvent.newValue));
        if (parsed) {
          emit(parsed);
        }
      } catch {
        // Bozuk sinyal yoksayilir.
      }
    }
  };

  if (channel) {
    channel.addEventListener("message", handleChannelMessage);
  }
  if (win) {
    win.addEventListener("storage", handleStorageEvent);
  }

  const publish = (type: CrossTabMessageType, reason?: string) => {
    const message: CrossTabMessage = {
      type,
      tabId,
      timestamp: Date.now(),
      ...(reason ? { reason } : {}),
    };
    if (channel) {
      try {
        channel.postMessage(message);
      } catch {
        // Kanal kapaliysa storage fallback'e dus.
      }
    }
    if (!channel && storage && type !== "STATE_UPDATED") {
      try {
        storage.setItem(CROSS_TAB_SIGNAL_STORAGE_KEY, JSON.stringify(message));
      } catch {
        // Depolama kotasi / gizli sekme hatasi sessizce yoksayilir.
      }
    }
  };

  const subscribe = (listener: (message: CrossTabMessage) => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const dispose = () => {
    listeners.clear();
    if (channel) {
      channel.removeEventListener("message", handleChannelMessage);
      channel.close?.();
    }
    if (win) {
      win.removeEventListener("storage", handleStorageEvent);
    }
  };

  return { tabId, publish, subscribe, dispose };
}

let sharedBridge: CrossTabBridge | null = null;

function getSharedBridge(): CrossTabBridge | null {
  if (typeof window === "undefined") {
    return null;
  }
  if (!sharedBridge) {
    sharedBridge = createCrossTabSyncBridge();
  }
  return sharedBridge;
}

export function publishCrossTabMessage(type: CrossTabMessageType, reason?: string): void {
  getSharedBridge()?.publish(type, reason);
}

export function subscribeCrossTabMessages(
  listener: (message: CrossTabMessage) => void,
): () => void {
  const bridge = getSharedBridge();
  if (!bridge) {
    return () => {};
  }
  return bridge.subscribe(listener);
}
