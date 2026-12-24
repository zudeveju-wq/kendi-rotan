import type { DriveAuthSessionStamp } from "./driveAuthSessionStamp";
import {
  clearGoogleDriveToken,
  exchangeAuthorizationCode,
  GoogleDriveError,
  requireGoogleClientId,
} from "./googleDriveAuth";
import { DRIVE_APPDATA_SCOPE, isStrictDriveAppDataScope } from "./googleDriveScope";

const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";

interface GisCodeResponse {
  code?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}
interface GisCodeClient {
  requestCode(): void;
}
interface GisCodeConfig {
  client_id: string;
  scope: string;
  ux_mode: "popup";
  access_type?: "offline" | "online";
  include_granted_scopes?: boolean;
  select_account?: boolean;
  prompt?: string;
  callback: (response: GisCodeResponse) => void;
  error_callback?: (error: { type?: string }) => void;
}
interface GisGlobal {
  accounts?: {
    oauth2?: {
      initCodeClient?(config: GisCodeConfig): GisCodeClient;
    };
  };
}

function getGis(): GisGlobal | undefined {
  return (globalThis as unknown as { google?: GisGlobal }).google;
}

let gisLoadPromise: Promise<void> | null = null;

/** GIS betigini ilk ihtiyacta (lazy) yukler. */
export function loadGoogleIdentityScript(): Promise<void> {
  if (getGis()?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (typeof document === "undefined") {
    return Promise.reject(new GoogleDriveError("AUTH_FAILED", "Google oturumu yalnızca tarayıcıda açılabilir."));
  }
  if (!gisLoadPromise) {
    gisLoadPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        gisLoadPromise = null;
        script.remove();
        reject(new GoogleDriveError("NETWORK", "Google oturum betiği yüklenemedi. İnternet bağlantınızı kontrol edin."));
      };
      document.head.appendChild(script);
    });
  }
  return gisLoadPromise;
}

/** Manuel baglantida GIS initCodeClient ile code alir, /api/auth/drive/exchange ile takas eder. */
export async function requestAccessTokenWithPopup(
  options: {
    prompt?: string;
    selectAccount?: boolean;
    now?: number;
    timeoutMs?: number;
    beforeExchange?: () => Promise<void>;
    expectedStamp?: DriveAuthSessionStamp;
  } = {},
): Promise<string> {
  const clientId = requireGoogleClientId();
  if (!getGis()?.accounts?.oauth2) await loadGoogleIdentityScript();
  const oauth2 = getGis()?.accounts?.oauth2;
  const initCodeClient = oauth2?.initCodeClient;
  if (!oauth2 || typeof initCodeClient !== "function") {
    throw new GoogleDriveError("AUTH_FAILED", "Google oturum servisi başlatılamadı.");
  }
  const code = await new Promise<string>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      fn();
    };
    if (options.timeoutMs && options.timeoutMs > 0) {
      timer = setTimeout(() => {
        finish(() =>
          reject(new GoogleDriveError("AUTH_FAILED", "Google oturum açma isteği zaman aşımına uğradı.")),
        );
      }, options.timeoutMs);
    }
    const client = initCodeClient.call(oauth2, {
      client_id: clientId,
      scope: DRIVE_APPDATA_SCOPE,
      ux_mode: "popup",
      access_type: "offline",
      include_granted_scopes: false,
      select_account: options.selectAccount ?? true,
      prompt: options.prompt ?? "consent",
      callback: (response) => {
        if (response.error || !response.code) {
          finish(() =>
            reject(new GoogleDriveError("AUTH_FAILED", "Google yetkilendirmesi reddedildi veya tamamlanamadı.")),
          );
          return;
        }
        if (response.scope && !isStrictDriveAppDataScope(response.scope, { requirePresent: true })) {
          clearGoogleDriveToken();
          finish(() => reject(new GoogleDriveError("AUTH_FAILED", "Yalnızca drive.appdata yedek izni kabul edilir.")));
          return;
        }
        finish(() => resolve(response.code!));
      },
      error_callback: (error) => {
        const popupBlocked = error?.type === "popup_failed_to_open";
        finish(() =>
          reject(
            new GoogleDriveError(
              "AUTH_FAILED",
              popupBlocked
                ? "Tarayıcı Google penceresini engelledi. Açılır pencerelere izin verin."
                : "Google oturum penceresi kapatıldı veya açılamadı.",
            ),
          ),
        );
      },
    });
    client.requestCode();
  });

  if (options.beforeExchange) await options.beforeExchange();
  return exchangeAuthorizationCode(code, options.now ?? Date.now(), undefined, options.expectedStamp);
}
