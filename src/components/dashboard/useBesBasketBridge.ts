"use client";

import { useCallback, useEffect, type MutableRefObject, type SetStateAction } from "react";
import { clearBesBasketTemplateBridge, publishBesBasketTemplate } from "./besBasketTemplateBridge";
import type { BesBasketTemplate, StoredAppState } from "./portfolioStoreDefaults";
import { sameBesBasketTemplate, sanitizeBesBasketTemplate } from "./recordSanitizers";

export function useBesBasketBridge(
  besBasketTemplate: BesBasketTemplate | null | undefined,
  latestStateRef: MutableRefObject<StoredAppState>,
  setUserState: (updater: SetStateAction<StoredAppState>) => void,
) {
  const saveBesBasketTemplate = useCallback((template: BesBasketTemplate) => {
    const clean = sanitizeBesBasketTemplate(template);
    if (!clean || sameBesBasketTemplate(latestStateRef.current.besBasketTemplate, clean)) return;
    setUserState((prev) => (
      sameBesBasketTemplate(prev.besBasketTemplate, clean) ? prev : { ...prev, besBasketTemplate: clean }
    ));
  }, [latestStateRef, setUserState]);

  useEffect(() => {
    publishBesBasketTemplate(besBasketTemplate, saveBesBasketTemplate);
  }, [saveBesBasketTemplate, besBasketTemplate]);

  useEffect(() => () => clearBesBasketTemplateBridge(), []);

  return saveBesBasketTemplate;
}
