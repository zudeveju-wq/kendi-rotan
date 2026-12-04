"use client";

import {
  deriveVaultDeviceId,
  isValidRecoveryCode,
  normalizeRecoveryCode,
} from "@/core/finance/anonymousSession";

export interface VaultRecoveryCardData {
  recoveryCode: string;
  vaultDeviceId: string;
  vaultVersion: number;
  hasPassphrase: boolean;
  createdAtIso: string;
  createdAtLabel: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateLabel(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${dd}.${mm}.${yyyy} ${hh}:${mi}`;
}

/**
 * Tek tikla indirilebilir/yazdirilabilir Kasa Kurtarma Karti ust verisini hazirlar.
 * Ek kasa parolasini asla duz metin olarak karta yazmaz; yalnizca kullanilip kullanilmadigini belirtir.
 */
export function buildRecoveryCardData(params: {
  recoveryCode: string;
  vaultVersion: number;
  hasPassphrase: boolean;
  createdAt?: Date;
}): VaultRecoveryCardData {
  if (!isValidRecoveryCode(params.recoveryCode)) {
    throw new Error("Kurtarma kartı oluşturmak için geçerli bir Kasa Anahtarı (XXXX-XXXX-XXXX-XXXX) gereklidir.");
  }
  const normalizedCode = normalizeRecoveryCode(params.recoveryCode);
  const formattedCode = normalizedCode.replace(/(.{4})(?=.)/g, "$1-");
  const vaultDeviceId = deriveVaultDeviceId(normalizedCode);
  const now = params.createdAt ?? new Date();
  const safeVersion = Number.isInteger(params.vaultVersion) && params.vaultVersion >= 0 ? params.vaultVersion : 0;

  return {
    recoveryCode: formattedCode,
    vaultDeviceId,
    vaultVersion: safeVersion,
    hasPassphrase: Boolean(params.hasPassphrase),
    createdAtIso: now.toISOString(),
    createdAtLabel: formatDateLabel(now),
  };
}

/**
 * Cevrimdisi, sifir script ve sifir dis bagimlilik iceren yazdirilabilir HTML Kasa Kurtarma Karti uretir.
 */
export function renderRecoveryCardHtml(data: VaultRecoveryCardData): string {
  const code = escapeHtml(data.recoveryCode);
  const vaultId = escapeHtml(data.vaultDeviceId);
  const versionLabel = `v${data.vaultVersion}`;
  const dateLabel = escapeHtml(data.createdAtLabel);
  const passphraseNote = data.hasPassphrase
    ? "Kullanıldı — güvenlik gereği karta yazılmaz. Aşağıdaki kutuya yalnızca el yazısıyla not edin."
    : "Kullanılmadı (yalnızca Kasa Anahtarı ile açılır).";

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Kendi Rotan — Kasa Kurtarma Kartı</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
    }
    .card {
      max-width: 680px;
      margin: 0 auto;
      background: #ffffff;
      border: 2px solid #0f172a;
      border-radius: 14px;
      padding: 24px 28px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }
    .title { margin: 0; font-size: 20px; font-weight: 700; }
    .subtitle { margin: 4px 0 0; font-size: 12px; color: #475569; }
    .badge {
      font-size: 11px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
      background: #ecfdf5;
      color: #065f46;
      border: 1px solid #a7f3d0;
      white-space: nowrap;
    }
    .key-box {
      background: #f1f5f9;
      border: 1.5px dashed #334155;
      border-radius: 10px;
      padding: 16px;
      text-align: center;
      margin-bottom: 16px;
    }
    .key-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #475569; margin-bottom: 8px; }
    .key-value {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: 0.12em;
      color: #0f172a;
      word-break: break-all;
    }
    .meta {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 16px;
      font-size: 12px;
    }
    .meta-item {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 12px;
    }
    .meta-label { color: #64748b; font-size: 11px; margin-bottom: 4px; }
    .meta-val { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; word-break: break-all; }
    .handwrite {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 12px;
      margin-bottom: 16px;
      font-size: 12px;
    }
    .line { height: 26px; border-bottom: 1px dashed #94a3b8; margin-top: 6px; }
    .steps { font-size: 12px; line-height: 1.55; margin: 0 0 16px; padding-left: 18px; color: #1e293b; }
    .warn {
      background: #fffbeb;
      border: 1px solid #fcd34d;
      color: #78350f;
      border-radius: 8px;
      padding: 10px 12px;
      font-size: 11px;
      line-height: 1.5;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .card { border-width: 1.5px; box-shadow: none; }
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="header">
      <div>
        <h1 class="title">Kendi Rotan — Kasa Kurtarma Kartı</h1>
        <p class="subtitle">Zero-Knowledge Uçtan Uca Şifreli (Argon2id + AES-256-GCM) Acil Durum Kartı</p>
      </div>
      <span class="badge">Zero-Knowledge E2EE</span>
    </div>

    <div class="key-box">
      <div class="key-label">Kasa Anahtarı (Tek Anahtar)</div>
      <div class="key-value">${code}</div>
    </div>

    <div class="meta">
      <div class="meta-item">
        <div class="meta-label">Anonim Kasa Kimliği (Türetilmiş UUID)</div>
        <div class="meta-val">${vaultId}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Sürüm &amp; Oluşturma Tarihi</div>
        <div class="meta-val">${versionLabel} · ${dateLabel}</div>
      </div>
    </div>

    <div class="handwrite">
      <strong>Ek Kasa Parolası İpucu / El Yazısı Alanı:</strong>
      <div style="color:#475569;margin-top:4px;">${escapeHtml(passphraseNote)}</div>
      <div class="line"></div>
    </div>

    <ol class="steps">
      <li>Yeni cihazda <strong>Kendi Rotan</strong> uygulamasını açın ve <strong>Araçlar → Zero-Knowledge Kasa</strong> bölümüne gidin.</li>
      <li>Yukarıdaki <strong>Kasa Anahtarı</strong> değerini (ve varsa ek kasa parolanızı) girin.</li>
      <li><strong>Kasamı Aç &amp; Geri Yükle</strong> düğmesine basın; verileriniz yalnızca cihazınızda çözülür.</li>
    </ol>

    <div class="warn">
      <strong>Güvenlik Uyarısı:</strong> Kendi Rotan sunucuları kasa anahtarınızı asla bilmez ve sıfırlayamaz.
      Bu kartı çevrimdışı, güvenli bir yerde (kağıt çıktı, kilitli kasa veya şifre yöneticisi) saklayın.
    </div>
  </main>
</body>
</html>`;
}

/**
 * Tek tikla yazdirilabilir HTML Kasa Kurtarma Kartini cihaza indirir.
 */
export function downloadRecoveryCardHtml(data: VaultRecoveryCardData): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  const html = renderRecoveryCardHtml(data);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "kendi-rotan-kasa-kurtarma-karti.html";
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Kurtarma kartini yeni yazdirma penceresinde acar; popup engellenirse HTML indirmeye duser.
 */
export function printRecoveryCard(data: VaultRecoveryCardData): "printed" | "downloaded" {
  if (typeof window === "undefined") {
    return "downloaded";
  }
  const html = renderRecoveryCardHtml(data);
  const popup = window.open("", "_blank", "noopener,noreferrer,width=760,height=860");
  if (!popup) {
    downloadRecoveryCardHtml(data);
    return "downloaded";
  }
  popup.document.open();
  popup.document.write(html);
  popup.document.close();
  popup.focus();
  popup.print();
  return "printed";
}
