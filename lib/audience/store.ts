import { changeCollection, readCollection } from "../participation/storage";
import { emptyLedger, record, summarize, type Visitor, type Signal } from "./metrics";

// No third-party analytics, event logs or writes to the public release.
const key = "audience-v1";
const unchanged = new Error("unchanged");

export async function observe(visitor: Visitor, signal: Signal, now = new Date()) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await changeCollection(key, emptyLedger, ledger => {
        // Abort the conditional write when a retry or another tab already recorded it.
        if (!record(ledger, visitor, signal, now)) throw unchanged;
      });
      return;
    } catch (error) {
      if (error === unchanged) return;
      if (attempt === 3) throw error;
      await new Promise(resolve => setTimeout(resolve, (60 + Math.random() * 100) * (attempt + 1)));
    }
  }
}

export async function readAudience(now = new Date()) {
  return summarize(await readCollection(key, emptyLedger), now);
}
