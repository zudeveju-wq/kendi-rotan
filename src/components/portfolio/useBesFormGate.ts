"use client";

import { useState } from "react";

/** Form ilk açılışta kırmızı uyarı göstermez; dokunma veya gönderim denemesinden sonra açar. */
export function useBesFormGate() {
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  return {
    showValidation: touched || submitted,
    markTouched: () => setTouched(true),
    markSubmitted: () => setSubmitted(true),
  };
}
