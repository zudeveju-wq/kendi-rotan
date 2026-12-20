"use client";

import { useCallback, useEffect, useRef } from "react";
import { useActionToast } from "@/components/ui/ActionToastProvider";
import {
  EXTERNAL_ADOPT_FORM_CLOSE_MESSAGE,
  getExternalAdoptionSeq,
  subscribeExternalAdoption,
} from "./externalAdoptionSignal";

/**
 * Başka sekmede veri güncellenip benimsendiğinde açık kayıt formunu kaydetmeden kapatır
 * ve kayıt anında tekrar kontrol edilebilen bayatlık denetleyicisi döner.
 */
export function useCloseOnExternalAdopt(
  onClose: () => void,
  open = true,
  options?: { showToastOnClose?: boolean },
): { isAdoptStale: () => boolean } {
  const { showToast } = useActionToast();
  const openedSeqRef = useRef<number>(getExternalAdoptionSeq());
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const notifyOnClose = options?.showToastOnClose !== false;

  useEffect(() => {
    if (!open) return;
    openedSeqRef.current = getExternalAdoptionSeq();
    return subscribeExternalAdoption((nextSeq) => {
      if (nextSeq !== openedSeqRef.current) {
        if (notifyOnClose) {
          showToastRef.current(EXTERNAL_ADOPT_FORM_CLOSE_MESSAGE, "info");
        }
        onCloseRef.current();
      }
    });
  }, [notifyOnClose, open]);

  const isAdoptStale = useCallback(
    () => getExternalAdoptionSeq() !== openedSeqRef.current,
    [],
  );

  return { isAdoptStale };
}
