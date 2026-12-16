import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import refs from "../fixtures/carson-award-sources.json";
export type Award = { day: string; item: string; board: string; url: string; first: number; last: number;
  contract: string; limitCents: number; tally: string; rowId?: string; sha256?: string };
const normalize = (s: string) => s.replace(/\s+/g," ").trim().toUpperCase();

// Only citations pinned to the reviewed documents, never new motion rows.
export function evidence(clip: keyof typeof refs, ...anchors: string[]) {
  const ref = refs[clip];
  const file = ".local/carson-minutes/awards/" + ref.sha256 + ".pdf";
  const bytes = readFileSync(file);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), ref.sha256, "Changed minutes " + ref.day);
  const text = execFileSync("pdftotext", ["-layout","-f",String(ref.first),"-l",String(ref.last),"-","-"],
    { encoding: "utf8", input: bytes, timeout: 15000, maxBuffer: 1_000_000 });
  const passage = normalize(text);
  for (const anchor of anchors) assert(passage.includes(normalize(anchor)), ref.day + " · " + anchor);
  return ref;
}

export function prior(clip: keyof typeof refs, item: string, contract: string, limit: string, tally: string, ...anchors: string[]): Award {
  const ref = evidence(clip, item, contract, "$" + limit, tally, ...anchors);
  const limitCents = Math.round(Number(limit.replaceAll(",","")) * 100);
  assert(Number.isSafeInteger(limitCents) && limitCents > 0);
  return { ...ref, item, contract, limitCents, tally };
}
