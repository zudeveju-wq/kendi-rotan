import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

const SERVER_HOST = "127.0.0.1";
const SERVER_PORT = "3100";
const SERVER_URL = `http://${SERVER_HOST}:${SERVER_PORT}`;
const START_TIMEOUT_MS = 120_000;
const STOP_TIMEOUT_MS = 5_000;

async function waitForServerReady(child: ChildProcess): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Next.js E2E sunucusu erken kapandı (exit ${child.exitCode}).`);
    }
    try {
      const response = await fetch(SERVER_URL, { signal: AbortSignal.timeout(1_500) });
      if (response.status < 500) {
        return;
      }
    } catch {
      // Sunucu henüz dinlemeye başlamadı
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Next.js E2E sunucusu ${START_TIMEOUT_MS}ms içinde hazır olmadı.`);
}

async function stopOwnedServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.killed) {
    return;
  }
  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(forceTimer);
      resolve();
    };
    child.once("close", finish);
    child.once("exit", finish);
    const forceTimer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Süreç zaten kapanmış olabilir
      }
      resolve();
    }, STOP_TIMEOUT_MS);
    try {
      child.kill("SIGTERM");
    } catch {
      finish();
    }
  });
}

export default async function playwrightServerLifecycle(): Promise<() => Promise<void>> {
  const nextBin = path.resolve(process.cwd(), "node_modules/next/dist/bin/next");
  const child = spawn(process.execPath, [nextBin, "start", "-H", SERVER_HOST, "-p", SERVER_PORT], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: "production" },
    stdio: "ignore",
    windowsHide: true,
  });

  try {
    await waitForServerReady(child);
  } catch (err) {
    await stopOwnedServer(child);
    throw err;
  }

  return async () => {
    await stopOwnedServer(child);
  };
}
