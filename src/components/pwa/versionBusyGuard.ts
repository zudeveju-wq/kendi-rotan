let activeBusyCount = 0;

/** Elle Drive, dosya içe/dışa aktarma, CSV kasası veya otomatik eşitleme başlarken artırır (F03). */
export function beginVersionBusy(): void {
  activeBusyCount += 1;
}

/** Süren yedek/aktarım işi bittiğinde (finally içinde) azaltır. */
export function endVersionBusy(): void {
  if (activeBusyCount > 0) {
    activeBusyCount -= 1;
  }
}

/** React dışı canlı okuma: herhangi bir yedek/aktarım işi sürüyorsa true döner. */
export function isVersionBusy(): boolean {
  return activeBusyCount > 0;
}

/** Asenkron veya senkron bir işlemi meşguliyet sayacı içinde yürütür; her çıkışta serbest bırakır (F10). */
export async function withVersionBusy<T>(fn: () => Promise<T> | T): Promise<T> {
  beginVersionBusy();
  try {
    return await fn();
  } finally {
    endVersionBusy();
  }
}

/** Yalnızca birim testlerde temiz başlangıç için kullanılır. */
export function resetVersionBusyForTests(): void {
  activeBusyCount = 0;
}
