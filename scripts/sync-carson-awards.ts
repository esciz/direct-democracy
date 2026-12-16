// Ancillary award evidence. These older and commission minutes must not
// change the tracked 2026 meeting population or become new vote records.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { civicEventDay } from "../lib/events/lifecycle";
import { parseCarsonGranicusArchive } from "../lib/public-meetings/importer";
import type { PublicMeetingSourceSeed } from "../lib/public-meetings/types";
import refs from "./fixtures/carson-award-sources.json";

const host = "https://carsoncity.granicus.com";
const options = { redirect: "error" as const, signal: AbortSignal.timeout(120000) };
async function refresh() {
  const archive = await fetch(host + "/ViewPublisher.php?view_id=2", options);
  const seed = (JSON.parse(readFileSync("data/seed/public-meeting-sources.json","utf8")) as PublicMeetingSourceSeed[])
    .find(s => s.id === "carson-city-board-of-supervisors");
  assert(seed && archive.ok);
  const entries = parseCarsonGranicusArchive(await archive.text(),seed);
  const folder = ".local/carson-minutes/awards";
  mkdirSync(folder, {recursive:true});
  for (const [clip,ref] of Object.entries(refs)) {
    const found = entries.filter(e => e.videoUrl === host + "/MediaPlayer.php?view_id=2&clip_id=" + clip);
    assert(found.length === 1 && found[0].publicBodyName.startsWith(ref.board) &&
      civicEventDay(found[0].meetingDate) === ref.day && found[0].sourceUrls.includes(ref.url) &&
      ref.url.startsWith(host + "/MinutesViewer.php?view_id=2&clip_id=" + clip + "&doc_id="), "Archive changed for " + clip);
    let r = await fetch(ref.url, { ...options, redirect:"manual" });
    if (r.status === 302) {
      const location = r.headers.get("location");
      await r.body?.cancel();
      assert(location && /^\/DocumentViewer\.php\?file=carsoncity_[a-f0-9]{32}\.pdf&view=1$/i.test(location));
      r = await fetch(host + location,options);
    }
    const limit = 12_000_000;
    assert(r.ok && r.body && r.headers.get("content-type")?.startsWith("application/pdf") &&
      Number(r.headers.get("content-length") ?? 0) <= limit);
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = r.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); throw Error("Award evidence too large"); }
      chunks.push(value);
    }
    const bytes = Buffer.concat(chunks);
    assert(bytes.subarray(0,5).toString() === "%PDF-" && createHash("sha256").update(bytes).digest("hex") === ref.sha256,
      "Recheck new or changed award minutes " + ref.day);
    const path = folder + "/" + ref.sha256 + ".pdf";
    writeFileSync(path + ".tmp", bytes);
    renameSync(path + ".tmp", path);
    console.log(ref.day, ref.board, size, "bytes verified");
  }
}
refresh().catch(e => { console.error(e); process.exitCode = 1; });
