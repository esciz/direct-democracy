// Refresh only the official minutes links on retained Granicus joint sessions.
// Preserve the meeting ID, primary URL and the worker’s calendar freshness.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { civicEventDay } from "../lib/events/lifecycle";
import { parseCarsonGranicusArchive } from "../lib/public-meetings/importer";
import { slugify } from "../lib/public-meetings/shared";
import type { PublicMeetingRecord, PublicMeetingSourceSeed } from "../lib/public-meetings/types";

const archive = "https://carsoncity.granicus.com/ViewPublisher.php?view_id=2";
const target = "data/generated/public-meetings.json";
const reportDir = ".local/carson-minutes";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

async function sync() {
  const year = process.argv.find(s => s.startsWith("--year="))?.slice(7) ?? civicEventDay(new Date())!.slice(0, 4);
  assert(/^20\d\d$/.test(year));
  const apply = process.argv.includes("--apply");
  const seed = (JSON.parse(readFileSync("data/seed/public-meeting-sources.json", "utf8")) as PublicMeetingSourceSeed[])
    .find(s => s.id === "carson-city-board-of-supervisors")!;
  const response = await fetch(archive, { signal: AbortSignal.timeout(45_000), redirect: "error" });
  assert(response.ok, "Granicus archive unavailable");
  const html = await response.text();
  const drafts = parseCarsonGranicusArchive(html, seed);
  const before = readFileSync(target, "utf8");
  const rows = JSON.parse(before) as PublicMeetingRecord[];
  const held = new Set((JSON.parse(readFileSync("data/generated/public-meeting-document-association-review-candidates.json", "utf8"))
    .pendingReview as { sourceUrl: string }[]).map(h => h.sourceUrl));
  const selected = [];
  for (const draft of drafts) {
    const day = civicEventDay(draft.meetingDate);
    if (!day?.startsWith(year + "-") || !/^Board of Supervisors and (Board of Health|Redevelopment Authority)$/i.test(draft.publicBodyName)) continue;
    const clip = draft.agendaUrl?.match(/^https:\/\/carsoncity\.granicus\.com\/AgendaViewer\.php\?view_id=2&clip_id=(\d+)$/)?.[1];
    if (!clip || draft.videoUrl !== "https://carsoncity.granicus.com/MediaPlayer.php?view_id=2&clip_id=" + clip) continue;
    const links = [...new Set(draft.sourceUrls.filter(url =>
      /^https:\/\/carsoncity\.granicus\.com\/MinutesViewer\.php\?view_id=2&clip_id=\d+&doc_id=[a-f0-9-]{36}$/i.test(url) &&
      new URL(url).searchParams.get("clip_id") === clip))];
    if (links.length !== 2 || links.some(url => held.has(url))) continue;
    const matches = rows.filter(m => m.agenda_url === draft.agendaUrl && m.video_url === draft.videoUrl);
    if (matches.length !== 1 || drafts.filter(d => d.videoUrl === draft.videoUrl).length !== 1) continue;
    const [m] = matches;
    if (m.public_body_id !== `body-${seed.id}-${slugify(draft.publicBodyName)}` || !m.meeting_date || civicEventDay(m.meeting_date) !== day ||
        (m.meeting_status ?? "scheduled") !== "scheduled" || !m.source_urls.includes(archive) ||
        m.minutes_url && !links.includes(m.minutes_url) ||
        rows.some(other => other.id !== m.id && links.some(link => other.minutes_url === link || other.source_urls.includes(link)))) continue;
    const added = links.filter(link => !m.source_urls.includes(link));
    selected.push({ day, meetingId: m.id, links, added, documentIds: links.map(link => "meeting-source-document-" + hash(link)) });
    if (!added.length) continue;
    m.source_urls.push(...added);
    m.source_document_count += added.length;
  }
  assert(selected.length, "No verified joint session dropdowns");
  mkdirSync(reportDir, { recursive: true });
  writeFileSync(reportDir + "/joint-links.json", JSON.stringify({ checkedAt: new Date().toISOString(), archive, year, apply,
    sha256: hash(html), selected }, null, 2) + "\n");
  const added = selected.reduce((count, x) => count + x.added.length, 0);
  if (apply && added) {
    assert.equal(hash(readFileSync(target, "utf8")), hash(before), "Meeting file changed during refresh");
    const tmp = target + "." + process.pid + ".tmp";
    writeFileSync(tmp, JSON.stringify(rows, null, 2) + "\n");
    renameSync(tmp, target);
  }
  console.log({ year, jointSessions: selected.length, newLinks: added, applied: apply && !!added });
}
sync().catch(error => { console.error(error); process.exitCode = 1; });
