import { describe, expect, it } from "vitest";
import { isEmbeddedWebView, shouldUseRedirectAuth } from "../googleDriveAuth";

const ANDROID_SHELL_WV =
  "Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 KendiRotanAndroid/1.0";
const ANDROID_PLAIN_WV =
  "Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36";

describe("Android kabuk Google OAuth koprusu", () => {
  it("KendiRotanAndroid UA'sini gomulu WebView engeli saymaz (Custom Tabs'e tasinir)", () => {
    expect(isEmbeddedWebView({ userAgent: ANDROID_SHELL_WV })).toBe(false);
  });

  it("Kabuk UA'si icin redirect (/ayarlar donuslu) akisini secer", () => {
    expect(shouldUseRedirectAuth({ userAgent: ANDROID_SHELL_WV })).toBe(true);
  });

  it("Kabuk isareti olmayan Android WebView engellenmeye devam eder", () => {
    expect(isEmbeddedWebView({ userAgent: ANDROID_PLAIN_WV })).toBe(true);
    expect(shouldUseRedirectAuth({ userAgent: ANDROID_PLAIN_WV })).toBe(false);
  });
});
