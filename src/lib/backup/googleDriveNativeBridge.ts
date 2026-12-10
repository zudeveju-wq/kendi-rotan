export interface AndroidDriveTokenPayload {
  accessToken?: string;
  access_token?: string;
  expiresIn?: number;
  expires_in?: number;
}

export type AndroidDriveTokenRaw = string | AndroidDriveTokenPayload;

export interface KendiRotanAndroidBridge {
  requestDriveAccessToken?: (
    silent?: boolean,
  ) => void | AndroidDriveTokenRaw | Promise<AndroidDriveTokenRaw>;
}

interface AndroidBridgeWindow {
  KendiRotanAndroid?: KendiRotanAndroidBridge;
  __kendiRotanDriveTokenResolve?: (payload: AndroidDriveTokenRaw) => void;
  __kendiRotanDriveTokenReject?: (reason?: unknown) => void;
}

export interface AndroidDriveTokenResult {
  accessToken: string;
  expiresIn: number;
}

function getBridgeWindow(): AndroidBridgeWindow | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window as unknown as AndroidBridgeWindow;
}

/** Android native kabugunun Drive token koprusunu saglayip saglamadigini kontrol eder. */
export function hasAndroidDriveBridge(): boolean {
  const win = getBridgeWindow();
  return typeof win?.KendiRotanAndroid?.requestDriveAccessToken === "function";
}

function normalizeAndroidToken(raw: AndroidDriveTokenRaw | null | undefined): AndroidDriveTokenResult | null {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed ? { accessToken: trimmed, expiresIn: 3600 } : null;
  }
  if (raw && typeof raw === "object") {
    const token = (raw.accessToken ?? raw.access_token ?? "").trim();
    if (!token) return null;
    const expRaw = Number(raw.expiresIn ?? raw.expires_in);
    const expiresIn = Number.isFinite(expRaw) && expRaw > 0 ? expRaw : 3600;
    return { accessToken: token, expiresIn };
  }
  return null;
}

/**
 * Android native koprusunden (Promise veya window.__kendiRotanDriveTokenResolve/Reject)
 * drive.appdata erisim token'i ister.
 */
export async function requestAndroidDriveAccessToken(
  options: { silent?: boolean; timeoutMs?: number } = {},
): Promise<AndroidDriveTokenResult> {
  const win = getBridgeWindow();
  const requestFn = win?.KendiRotanAndroid?.requestDriveAccessToken;
  if (!win || typeof requestFn !== "function") {
    throw new Error("Android Drive köprüsü kullanılamıyor.");
  }

  const silent = options.silent === true;
  const timeoutMs = options.timeoutMs ?? (silent ? 8000 : 15000);

  return new Promise<AndroidDriveTokenResult>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (win.__kendiRotanDriveTokenResolve === onResolve) {
        delete win.__kendiRotanDriveTokenResolve;
      }
      if (win.__kendiRotanDriveTokenReject === onReject) {
        delete win.__kendiRotanDriveTokenReject;
      }
    };

    const onResolve = (payload: AndroidDriveTokenRaw) => {
      if (settled) return;
      settled = true;
      cleanup();
      const parsed = normalizeAndroidToken(payload);
      if (!parsed) {
        reject(new Error("Android Google Drive oturum token'ı alınamadı."));
        return;
      }
      resolve(parsed);
    };

    const onReject = (reason?: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      const msg =
        reason instanceof Error && reason.message
          ? reason.message
          : typeof reason === "string" && reason.trim()
            ? reason.trim()
            : "Android Google Drive yetkilendirmesi tamamlanamadı.";
      reject(new Error(msg));
    };

    win.__kendiRotanDriveTokenResolve = onResolve;
    win.__kendiRotanDriveTokenReject = onReject;

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        onReject("Android Google Drive oturum isteği zaman aşımına uğradı.");
      }, timeoutMs);
    }

    try {
      const immediate = requestFn.call(win.KendiRotanAndroid, silent);
      if (immediate !== undefined && immediate !== null) {
        Promise.resolve(immediate).then(onResolve, onReject);
      }
    } catch (error) {
      onReject(error);
    }
  });
}
