export type DriveStartupGatePhase = "waiting" | "prompt_open" | "ready";

export interface DriveStartupGateSnapshot {
  phase: DriveStartupGatePhase;
  generation: number;
}

export const DRIVE_STARTUP_GATE_TIMEOUT_MS = 8_000;

type GateListener = (snapshot: DriveStartupGateSnapshot) => void;

let currentPhase: DriveStartupGatePhase = "waiting";
let currentGeneration = 0;
const listeners = new Set<GateListener>();

function emit(): void {
  const snapshot: DriveStartupGateSnapshot = {
    phase: currentPhase,
    generation: currentGeneration,
  };
  for (const listener of Array.from(listeners)) {
    listener(snapshot);
  }
}

export function getDriveStartupGateSnapshot(): DriveStartupGateSnapshot {
  return {
    phase: currentPhase,
    generation: currentGeneration,
  };
}

export function markDriveStartupCheckPending(): void {
  if (currentPhase === "waiting") {
    return;
  }
  currentPhase = "waiting";
  emit();
}

export function markDriveStartupPromptOpen(): void {
  if (currentPhase === "prompt_open") {
    return;
  }
  currentPhase = "prompt_open";
  emit();
}

export function markDriveStartupGateReady(bumpGeneration = false): void {
  const changed = currentPhase !== "ready" || bumpGeneration;
  currentPhase = "ready";
  if (bumpGeneration) {
    currentGeneration += 1;
  }
  if (changed) {
    emit();
  }
}

export function subscribeDriveStartupGate(listener: GateListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetDriveStartupGateForTests(): void {
  currentPhase = "waiting";
  currentGeneration = 0;
}
