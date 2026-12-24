type LocalReplaceListener = () => void;

const listeners = new Set<LocalReplaceListener>();

/**
 * Otomatik yukleme (A) disindaki yerel veri degistirme islemleri (dosyadan/elle/cakisma
 * kopyasindan geri yukleme, C secimi, Tumunu temizle) cagirir; eski Geri al hakkini kaldirir.
 * userMutationSeq'i artirmadigi icin gereksiz Drive gonderimi tetiklemez.
 */
export function notifyLocalDataReplaced(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeLocalDataReplaced(listener: LocalReplaceListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
