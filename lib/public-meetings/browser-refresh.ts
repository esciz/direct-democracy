import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

// Browser manifests can contain local operator notes and non-public URLs.
// Persist only rotation state, never a copy of those manifests or any cookies.
export type BrowserRefresh = {
  lastAttemptedAt: string;
  lastSucceededAt: string | null;
  pagesVisited: number;
  pagesSucceeded: number;
  failuresThisAttempt: number;
  attempts: Record<string, string>;
};

export function attemptKey(kind: "page" | "link", url: string) {
  return createHash("sha256").update(kind).update("\n").update(url).digest("hex");
}

function ledgerFile(root: string) {
  return path.join(root, "data/generated/public-meeting-browser-refresh-state.json");
}

export function browserRefreshState(root: string): Record<string, BrowserRefresh> {
  const file = ledgerFile(root);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

export async function saveBrowserRefresh(root: string, id: string, state: BrowserRefresh) {
  const file = ledgerFile(root);
  const ledger = browserRefreshState(root);
  const attempts = Object.entries(state.attempts).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 512);
  ledger[id] = { ...state, attempts: Object.fromEntries(attempts) };
  await mkdir(path.dirname(file), { recursive: true });
  const temp = file + "." + process.pid + ".tmp";
  await writeFile(temp, JSON.stringify(ledger) + "\n");
  await rename(temp, file);
}
