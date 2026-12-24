import { DEFAULT_PORTFOLIO_ID } from "@/core/finance";
import { createDefaultState, type StoredAppState } from "@/components/dashboard/portfolioStoreDefaults";
import { createBackupEnvelope, serializeBackupEnvelope } from "@/lib/backup/backupEnvelope";
import { createEncryptedDriveBackup, decryptEncryptedDriveBackup } from "@/lib/backup/encryptedDriveBackup";

export type AccountId = "accA" | "accB";

export interface FakeDriveFile {
  id: string; name: string; modifiedTime: string; body: string; checksum: string; account: AccountId; encrypted: boolean;
}

export interface PostObservation {
  account: AccountId; sentAtAccount: AccountId; sentEncPending: boolean; token: string; body: string; encrypted: boolean; fileId: string;
}

export interface PendingNetOp {
  id: number; kind: "exchange" | "refresh" | "disconnect" | "list" | "download" | "genid" | "upload";
  account: AccountId | null; release: (fail?: boolean) => void;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeState(records: string[], templateTag: string | null = null, usdTryRate = "36.00"): StoredAppState {
  const base = createDefaultState();
  return {
    ...base,
    deviceId: "23232323-2323-4232-8232-232323232323",
    usdTryRate,
    holdings: records.map((rec, i) => ({
      id: `h-${rec}`, symbol: rec, name: rec, assetClass: "BIST" as const,
      quantity: "10", costTry: String(1000 + i * 100), currency: "TRY" as const,
      marketValueTry: String(1000 + i * 100), unitPrice: "100",
      portfolioId: DEFAULT_PORTFOLIO_ID, updatedAt: "2026-12-23T10:00:00.000Z", trades: [],
    })),
    besBasketTemplate: templateTag
      ? { funds: [{ symbol: templateTag, weightPercent: "100" }], includeStateContribution: true, stateSymbol: "AGH" }
      : null,
  };
}

export async function extractSymbolsFromBody(body: string, encrypted: boolean, passphrase: string): Promise<string[] | null> {
  try {
    if (encrypted) {
      const env = await decryptEncryptedDriveBackup(body, passphrase);
      return env.payload.holdings.map((h) => h.symbol);
    }
    const parsed = JSON.parse(body) as { payload?: { holdings?: Array<{ symbol: string }> } };
    return parsed.payload?.holdings?.map((h) => h.symbol) ?? null;
  } catch {
    return null;
  }
}

export interface AsyncFakeWorld {
  files: Record<AccountId, FakeDriveFile[]>;
  cookieAccount: AccountId | null;
  tokenOwner: Map<string, AccountId>;
  posts: PostObservation[];
  downloads: Array<{ account: AccountId; token: string; fileId: string }>;
  pendingNet: PendingNetOp[];
  pendingPopup: Array<{ account: AccountId; finish: (mode: "ok" | "cancel" | "blocked") => void }>;
  pendingRedirect: Array<{ search: string; account: AccountId }>;
  online: boolean;
  autoFlushNet: boolean;
  nextPopupAccount: AccountId;
  nextPopupMode: "ok" | "cancel" | "blocked" | "defer";
  getActiveAccount?: () => AccountId;
  isEncPending?: () => boolean;
  seedRemoteFile: (account: AccountId, state: StoredAppState, opts?: { fork?: boolean; passphrase?: string }) => Promise<FakeDriveFile>;
  flushAll: () => Promise<void>;
  install: () => () => void;
}

export function createAsyncFakeWorld(): AsyncFakeWorld {
  let seq = 0;
  let netId = 0;
  const world: AsyncFakeWorld = {
    files: { accA: [], accB: [] },
    cookieAccount: "accA",
    tokenOwner: new Map<string, AccountId>(),
    posts: [],
    downloads: [],
    pendingNet: [],
    pendingPopup: [],
    pendingRedirect: [],
    online: true,
    autoFlushNet: false,
    nextPopupAccount: "accA",
    nextPopupMode: "defer",
    async seedRemoteFile(account, state, opts) {
      seq += 1;
      const list = world.files[account];
      const head =
        list.length === 0
          ? null
          : opts?.fork && list.length >= 2
            ? list[list.length - 2]!
            : list[list.length - 1]!;
      const id = `file_ek9_${account}_${seq}`;
      const modifiedTime = `2026-12-23T12:${String(Math.floor(seq / 60) % 60).padStart(2, "0")}:${String(seq % 60).padStart(2, "0")}.000Z`;
      const driveChain = {
        fileId: id,
        parentFileId: head ? head.id : null,
        parentChecksumSha256: head ? head.checksum : null,
      };
      const mustEncrypt = list.some((f) => f.encrypted);
      if (mustEncrypt && opts?.passphrase) {
        const pkg = await createEncryptedDriveBackup(state, opts.passphrase, { now: new Date(modifiedTime), driveChain });
        const file: FakeDriveFile = {
          id, name: `kendi-rotan-yedek-v-${id}.json`, modifiedTime,
          body: JSON.stringify(pkg), checksum: pkg.integritySha256,
          account, encrypted: true,
        };
        list.push(file);
        return file;
      }
      const env = await createBackupEnvelope(state, { now: new Date(modifiedTime), driveChain });
      const file: FakeDriveFile = {
        id, name: `kendi-rotan-yedek-v-${id}.json`, modifiedTime,
        body: serializeBackupEnvelope(env), checksum: env.checksumSha256,
        account, encrypted: false,
      };
      list.push(file);
      return file;
    },
    async flushAll() {
      const prevAuto = world.autoFlushNet;
      world.autoFlushNet = true;
      for (let guard = 0; guard < 25; guard += 1) {
        while (world.pendingPopup.length > 0) world.pendingPopup.shift()?.finish("cancel");
        while (world.pendingNet.length > 0) world.pendingNet.shift()?.release(false);
        await new Promise((r) => setImmediate(r));
        if (world.pendingNet.length === 0 && world.pendingPopup.length === 0 && guard >= 3) break;
      }
      world.autoFlushNet = prevAuto;
    },
    install() {
      const origFetch = globalThis.fetch;
      const origAssign = window.location.assign;
      const issueToken = (account: AccountId): string => {
        seq += 1;
        const tok = `tok_${account}_${seq}`;
        world.tokenOwner.set(tok, account);
        return tok;
      };
      const accountFromAuth = (init?: RequestInit): { token: string; account: AccountId | null } => {
        const auth = new Headers(init?.headers).get("Authorization") ?? "";
        const token = auth.replace(/^Bearer\s+/i, "").trim();
        return { token, account: world.tokenOwner.get(token) ?? null };
      };
      const waitNet = async (kind: PendingNetOp["kind"], account: AccountId | null): Promise<boolean> => {
        if (world.autoFlushNet) return false;
        return new Promise<boolean>((resolve) => {
          netId += 1;
          world.pendingNet.push({ id: netId, kind, account, release: (fail = false) => resolve(fail) });
        });
      };

      (globalThis as unknown as { google?: unknown }).google = {
        accounts: {
          oauth2: {
            initCodeClient: (cfg: {
              callback: (r: { code?: string; scope?: string; error?: string }) => void;
              error_callback?: (e: { type?: string }) => void;
            }) => ({
              requestCode: () => {
                const acc = world.nextPopupAccount;
                const finish = (mode: "ok" | "cancel" | "blocked") => {
                  if (mode === "ok") {
                    seq += 1;
                    cfg.callback({ code: `code_${acc}_${seq}`, scope: "https://www.googleapis.com/auth/drive.appdata" });
                  } else if (mode === "blocked") {
                    cfg.error_callback?.({ type: "popup_failed_to_open" });
                  } else {
                    cfg.callback({ error: "access_denied" });
                  }
                };
                if (world.nextPopupMode === "defer" && !world.autoFlushNet) {
                  world.pendingPopup.push({ account: acc, finish });
                } else {
                  finish(world.nextPopupMode === "defer" ? "ok" : world.nextPopupMode);
                }
              },
            }),
          },
        },
      };

      window.location.assign = ((url: string) => {
        const parsed = new URL(String(url));
        const st = parsed.searchParams.get("state") ?? "";
        const acc = world.nextPopupAccount;
        seq += 1;
        world.pendingRedirect.push({ search: `?code=code_${acc}_${seq}&state=${encodeURIComponent(st)}`, account: acc });
      }) as typeof window.location.assign;

      const handleAuthFetch = async (url: string, init?: RequestInit): Promise<Response | null> => {
        if (url === "/api/auth/drive/disconnect") {
          if (await waitNet("disconnect", world.cookieAccount)) throw new TypeError("disconnect failed");
          world.cookieAccount = null;
          return new Response("{}", { status: 200 });
        }
        if (url === "/api/auth/drive/exchange") {
          const parsedBody = JSON.parse(String(init?.body ?? "{}")) as { code?: string };
          const acc: AccountId = parsedBody.code?.includes("accB") ? "accB" : "accA";
          world.cookieAccount = acc;
          if (await waitNet("exchange", acc)) return new Response("{}", { status: 500 });
          return new Response(JSON.stringify({ accessToken: issueToken(acc), expiresIn: 3600 }), { status: 200 });
        }
        if (url === "/api/auth/drive/refresh") {
          const acc = world.cookieAccount;
          if ((await waitNet("refresh", acc)) || !acc) return new Response("{}", { status: 401 });
          return new Response(JSON.stringify({ accessToken: issueToken(acc), expiresIn: 3600 }), { status: 200 });
        }
        return null;
      };

      const handleUploadFetch = async (account: AccountId, token: string, init?: RequestInit): Promise<Response> => {
        const sentAtAccount: AccountId = world.getActiveAccount ? world.getActiveAccount() : account;
        const sentEncPending = world.isEncPending ? world.isEncPending() : false;
        if (await waitNet("upload", account)) return new Response("{}", { status: 500 });
        const parts = String(init?.body ?? "").split("\r\n\r\n");
        const meta = JSON.parse(parts[1].split("\r\n--")[0]) as { id?: string; name?: string };
        const body = (parts[2] ?? "").split("\r\n--")[0] ?? "";
        const parsedBody = JSON.parse(body) as { checksumSha256?: string; integritySha256?: string };
        const checksum = parsedBody.checksumSha256 ?? parsedBody.integritySha256 ?? "";
        seq += 1;
        const id = meta.id ?? `file_ek9_${account}_u${seq}`;
        if (world.files[account].some((f) => f.id === id)) return new Response("{}", { status: 409 });
        const modifiedTime = `2026-12-23T12:${String(Math.floor(seq / 60) % 60).padStart(2, "0")}:${String(seq % 60).padStart(2, "0")}.000Z`;
        const encrypted = body.includes("kendi-rotan/backup-e2ee/v1");
        world.files[account].push({
          id, name: meta.name ?? `kendi-rotan-yedek-v-${id}.json`, modifiedTime, body, checksum, account, encrypted,
        });
        world.posts.push({ account, sentAtAccount, sentEncPending, token, body, encrypted, fileId: id });
        return new Response(JSON.stringify({ id, modifiedTime }), { status: 200 });
      };

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (!world.online) throw new TypeError("Network offline");
        const authRes = await handleAuthFetch(url, init);
        if (authRes) return authRes;
        const { token, account } = accountFromAuth(init);
        if (!account) return new Response("{}", { status: 401 });
        if (url.includes("generateIds")) {
          if (await waitNet("genid", account)) return new Response("{}", { status: 500 });
          seq += 1;
          return new Response(JSON.stringify({ ids: [`file_ek9_${account}_g${seq}`] }), { status: 200 });
        }
        if (url.includes("spaces=appDataFolder")) {
          if (await waitNet("list", account)) return new Response("{}", { status: 500 });
          const list = [...world.files[account]].reverse().map((f) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime }));
          return new Response(JSON.stringify({ files: list }), { status: 200 });
        }
        if (url.includes("alt=media")) {
          if (await waitNet("download", account)) return new Response("", { status: 500 });
          const f = world.files[account].find((item) => url.includes(`/files/${encodeURIComponent(item.id)}?`));
          if (!f) return new Response("", { status: 404 });
          world.downloads.push({ account, token, fileId: f.id });
          return new Response(f.body, { status: 200 });
        }
        if (init?.method === "POST" && url.includes("uploadType=multipart")) {
          return handleUploadFetch(account, token, init);
        }
        return new Response("{}", { status: 200 });
      }) as typeof fetch;

      return () => {
        world.autoFlushNet = true;
        while (world.pendingPopup.length > 0) world.pendingPopup.shift()?.finish("cancel");
        while (world.pendingNet.length > 0) world.pendingNet.shift()?.release(false);
        globalThis.fetch = origFetch;
        window.location.assign = origAssign;
        delete (globalThis as unknown as { google?: unknown }).google;
      };
    },
  };
  return world;
}
