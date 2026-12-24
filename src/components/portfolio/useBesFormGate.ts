"use client";

import { useState } from "react";
import { useRegisterOpenUi } from "@/components/ui/openUiGuardSignal";

/** Form ilk açılışta kırmızı uyarı göstermez; dokunma veya gönderim denemesinden sonra açar. */
export function useBesFormGate() {
  useRegisterOpenUi(true);
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  return {
    showValidation: touched || submitted,
    markTouched: () => setTouched(true),
    markSubmitted: () => setSubmitted(true),
  };
}
