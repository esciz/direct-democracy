import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Reconciliation } from "./carson-reconciliation";
import type { RegisterSeries } from "./register-series";
import type approved from "../../data/seed/nevada-records-dec-2026.json";

const seed = readFileSync(join(process.cwd(), "data/seed/nevada-records-dec-2026.json"));
export const records: typeof approved = JSON.parse(seed.toString("utf8"));
export const seedDigest = createHash("sha256").update(seed).digest("hex");
export const checkbooks = {
  washoe: "https://washoecounty.spending.socrata.com/api/ledger.csv",
  carson: "https://carsoncity.spending.socrata.com/api/ledger.csv",
};
type Added = { day: string; doc: string; cents: number; fingerprint: string };
type Grant = { doc: string; posted: string; cleared: string; clearing: string };
export type AnnualTotals = {
  year: number; rows: number; cents: number; noClearance: number | null;
  groups: Array<{ name: string; cents: number; item: string; itemCents: number; prior: number | null }>;
};
export type Register = {
  start: string; end: string; meeting: string; generated: string; checkedAt: string;
  sourceUrl: string; staffUrl?: string; sha256: string; page: number; count: number;
  statedCents: number; clearedCents: number; outstandingCents: number; voidCents: number; voidCount: number;
  earlyClearCount: number; postdatedCount: number;
};
export type Ledger = {
  reconciliation?: Reconciliation;
  attemptedAt?: string | null;
  register?: {
    status: "verified" | "held"; attemptedAt?: string; data: Register | null;
    vendorLedgerHash?: string;
    vendorChecks?: import("./carson-vendors").RegisterCheck[];
    series?: RegisterSeries; reason?: string;
  };
  status: "verified" | "replayed" | "held";
  data: null | {
    annual?: AnnualTotals;
    checkedAt: string; latest: string; rows: number; sha256: string; rowsSha256?: string;
    added: Record<string, Added[]>; grantLinks: Record<string, Grant>;
  };
};
export type Runtime = {
  schema: 1; seed: string; washoe: Ledger; carson: Ledger;
  probes: { attemptedAt?: string; sources?: Record<string, string> };
};
// The deployment verifier compares this exact fingerprint on the served page.
export function runtimeDigest(runtime: Runtime | null) {
  return runtime ? createHash("sha256").update(JSON.stringify(runtime)).digest("hex") : "snapshot";
}
export function readRuntime(path = join(process.cwd(), "data/generated/nevada-financial-records-runtime.json")) {
  try {
    const r: Runtime = JSON.parse(readFileSync(path, "utf8"));
    // A newer review invalidates overlays made against earlier row numbers and rules.
    if (r.schema !== 1 || r.seed !== seedDigest || !r.probes) return null;
    for (const ledger of [r.washoe, r.carson]) {
      if (!["verified", "replayed", "held"].includes(ledger.status)) return null;
      const data = ledger.data;
      if (!data && ledger.status === "held") continue;
      if (!data || !/^[a-f0-9]{64}$/.test(data.sha256) || !Number.isSafeInteger(data.rows) ||
        !Number.isFinite(Date.parse(data.checkedAt)) || !Number.isFinite(Date.parse(data.latest))) return null;
      const ids = new Set<string>();
      for (const lines of Object.values(data.added)) {
        if (!Array.isArray(lines) || lines.length > 500) return null;
        for (const line of lines) {
          if (!Number.isSafeInteger(line.cents) || line.cents <= 0 || !/^\d{1,18}$/.test(line.doc) ||
            !Number.isFinite(Date.parse(line.day)) || line.day > data.latest ||
            !/^[a-f0-9]{64}$/.test(line.fingerprint) || ids.has(line.fingerprint)) return null;
          ids.add(line.fingerprint);
        }
      }
      const documents = new Set<string>();
      for (const [index, link] of Object.entries(data.grantLinks)) {
        const award = records.followups[Number(index)];
        if (!award?.vendor || !/^\d{1,18}$/.test(link.doc) || documents.has(link.doc) ||
          !Number.isFinite(Date.parse(link.posted)) || !Number.isFinite(Date.parse(link.cleared)) ||
          link.posted <= award.day || link.posted > data.latest || link.cleared < link.posted) return null;
        documents.add(link.doc);
      }
    }
    return r;
  } catch {
    return null;
  }
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (cents: number) => usd.format(cents / 100);
export const sum = (lines: { cents: number }[]) => lines.reduce((s, line) => s + line.cents, 0);
export function difference(total: number, amount: number) {
  return total === amount ? "Equal to" : money(Math.abs(total - amount)) + (total > amount ? " above" : " below");
}

export function compare(action: typeof records.trails[number]["actions"][number], runtime: Runtime | null) {
  const extra = runtime?.washoe.data?.added[action.ref] ?? [];
  const lines = [...action.lines.map(l => ({ day: l.posted, doc: l.doc, cents: l.cents })), ...extra];
  const total = sum(lines);
  const docs = [...new Set(lines.map(l => l.doc))];
  return {
    total, docs, lines, additional: extra.length,
    through: lines.map(l => l.day).sort().at(-1)!,
    detail: [
      difference(total, action.amount) + " the " + action.kind.toLowerCase() + ".",
      action.ceiling && difference(total, action.ceiling) + " the original ceiling with contingency (" + money(action.ceiling) + ").",
      action.revised && "The revised total is " + money(action.revised) + ". Only the increase is compared here.",
    ].filter(Boolean).join(" "),
  };
}
