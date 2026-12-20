export const EXTERNAL_ADOPT_RESTORE_CANCEL_MESSAGE =
  "Veriler başka bir sekmede güncellendi; önizleme iptal edildi. Yedeği yeniden açın.";

export const EXTERNAL_ADOPT_BACKUP_CANCEL_MESSAGE =
  "Veriler başka bir sekmede güncellendi; yedekleme iptal edildi. Yedeği yeniden başlatın.";

export const EXTERNAL_ADOPT_FORM_CLOSE_MESSAGE =
  "Veriler başka bir sekmede güncellendi; açık form kapatıldı.";

export const EXTERNAL_ADOPT_ACTION_CANCEL_MESSAGE =
  "Veriler başka bir sekmede güncellendi; işlem iptal edildi.";

type ExternalAdoptionListener = (seq: number) => void;

let externalAdoptionSeq = 0;
const listeners = new Set<ExternalAdoptionListener>();

/** Başka sekmeden benimsenen veri sayacının güncel değerini döner (React dışı canlı okuma). */
export function getExternalAdoptionSeq(): number {
  return externalAdoptionSeq;
}

/** Eylem başında alınan benimseme sayacı değişmediyse yazma işlevini çalıştırır. */
export function runIfNotAdopted(startSeq: number, write: () => void): boolean {
  if (getExternalAdoptionSeq() !== startSeq) {
    return false;
  }
  write();
  return true;
}

export interface GuardedActionContext<TState> {
  readonly startSeq: number;
  readonly startState: TState;
  /** Başka sekmeden benimseme gerçekleştiyse true döner. */
  isAdopted: () => boolean;
  /** Benimseme olmadıysa true; olduysa opsiyonel iptal işlevini çağırıp false döner. */
  assertNotAdopted: (onAdopted?: () => void) => boolean;
}

/**
 * Her kullanıcı eyleminin ilk `await`'ten önce eşzamanlı olarak benimseme sayacını
 * ve başlangıç durum referansını tek noktadan sabitlemesi için ortak yardımcı.
 */
export function beginGuardedAction<TState>(startState: TState): GuardedActionContext<TState> {
  const startSeq = getExternalAdoptionSeq();
  const isAdopted = (): boolean => getExternalAdoptionSeq() !== startSeq;
  const assertNotAdopted = (onAdopted?: () => void): boolean => {
    if (isAdopted()) {
      onAdopted?.();
      return false;
    }
    return true;
  };
  return { startSeq, startState, isAdopted, assertNotAdopted };
}

/** Dış sekme kaydı benimsendiğinde sayacı artırır ve tüm dinleyicileri bilgilendirir. */
export function bumpExternalAdoptionSeq(): number {
  externalAdoptionSeq += 1;
  for (const listener of Array.from(listeners)) {
    listener(externalAdoptionSeq);
  }
  return externalAdoptionSeq;
}

/** Dış sekme benimseme olaylarına abone olur. */
export function subscribeExternalAdoption(listener: ExternalAdoptionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
