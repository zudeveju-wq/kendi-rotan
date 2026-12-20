/**
 * Bant ve otomatik yenilemenin paylaştığı tek "açık arayüz" tanımı (PRE-1, V23):
 * açık diyalog, çekmece veya dosya/Drive geri yükleme önizlemesi varsa true döner.
 */
export function hasOpenDraftUiInDom(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      '[role="dialog"], [data-testid="backup-restore-preview"], [data-testid="drive-restore-preview"]',
    ),
  );
}
