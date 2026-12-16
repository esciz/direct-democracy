// Read-only check. Never promote a new document from a date or clip match.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { civicEventDay } from "../lib/events/lifecycle";
import { parseCarsonGranicusArchive } from "../lib/public-meetings/importer";
import { parsePublicDriveFolder } from "../lib/public-meetings/nevada-agency-sources";
import type { PublicMeetingSourceSeed } from "../lib/public-meetings/types";
import type { Ledger } from "./lib/carson-ledger";

const city = "https://carsoncity.granicus.com/ViewPublisher.php?view_id=2";
const district = "https://drive.google.com/drive/folders/1DJc0lbE85Cjf6uyE-OsJoz169fzUZyl-";
const folder = ".local/carson-minutes/";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
async function html(url: string) {
  const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(45000) });
  assert(r.ok && r.headers.get("content-type")?.includes("text/html"), "Cannot verify " + url);
  return r.text();
}

async function check() {
  const data = JSON.parse(readFileSync(folder + "ledger.json", "utf8")) as Ledger;
  const past = data.listings.filter(l => l.past && l.day.startsWith("2026-"));
  const seeds = JSON.parse(readFileSync("data/seed/public-meeting-sources.json", "utf8")) as PublicMeetingSourceSeed[];
  const seed = seeds.find(s => s.id === "carson-city-board-of-supervisors");
  assert(seed && past.length && data.reviewStatus === "needs_human_review", "Rebuild the 2026 ledger");
  const [archive, drive] = await Promise.all([html(city), html(district)]);
  const live = parseCarsonGranicusArchive(archive, seed);
  const districtFiles = parsePublicDriveFolder(drive).flatMap(f => {
    const day = f.name.match(/^(2026-\d\d-\d\d)[ -]Approved Meeting Minutes\.pdf$/i)?.[1];
    return day && !f.folder && /^[\w-]+$/.test(f.id) ? [{ day, url: "https://drive.google.com/uc?export=download&id=" + f.id }] : [];
  });
  assert(live.length && districtFiles.length > 1, "Source unexpectedly empty. A failed listing is not proof of missing minutes.");
  const checks = past.map(l => {
    const school = l.body === "School Board";
    const clips = l.video ? live.filter(c => c.videoUrl === l.video && civicEventDay(c.meetingDate) === l.day) : [];
    const files = school ? districtFiles.filter(f => f.day === l.day) : [];
    const published = new Set(files.map(f => f.url));
    if (clips.length === 1 && l.video) {
      const clip = new URL(l.video).searchParams.get("clip_id");
      for (const url of clips[0].sourceUrls) {
        if (/^https:\/\/carsoncity\.granicus\.com\/MinutesViewer\.php\?view_id=2&clip_id=\d+&doc_id=[a-f0-9-]{36}$/i.test(url)
          && new URL(url).searchParams.get("clip_id") === clip) published.add(url);
      }
    }
    const verified = new Set(l.proceedings.records.map(d => d.url));
    const changed = [...published].filter(u => !verified.has(u));
    const absent = [...verified].filter(u => !published.has(u));
    const uncertain = (!!l.video && clips.length !== 1) || (!l.video && !school) || files.length > 1;
    return { day: l.day, id: l.id, issue: l.proceedings.issue, uncertain, changed, absent, published: [...published],
      missingBodies: l.proceedings.missing, draftOn: l.draft?.hostDay, recording: l.video };
  });
  const unknownDistrictDates = districtFiles.filter(f => !past.some(l => l.body === "School Board" && l.day === f.day));
  const result = { checkedAt: new Date().toISOString(), ledgerAsOf: data.asOf, city, district, cityHash: hash(archive),
    districtHash: hash(drive), unknownDistrictDates, checks };
  const path = folder + "live-minutes-check.json";
  writeFileSync(path + ".tmp", JSON.stringify(result, null, 2) + "\n");
  renameSync(path + ".tmp", path);
  const review = checks.filter(c => c.uncertain || c.changed.length || c.absent.length);
  console.log({ path, checked: checks.length, published: checks.reduce((n,c) => n+c.published.length,0),
    districtMinutes: districtFiles.length, review: review.map(c => c.day), unknownDistrictDates: unknownDistrictDates.length });
  if (review.length || unknownDistrictDates.length) process.exitCode = 2;
}
check().catch(error => { console.error(error); process.exitCode = 1; });
