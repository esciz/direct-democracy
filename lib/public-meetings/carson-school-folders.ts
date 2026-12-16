import { civicEventDay } from "@/lib/events/lifecycle";
import { parsePublicDriveFolder } from "@/lib/public-meetings/nevada-agency-sources";
import type { PublicMeetingRecord } from "@/lib/public-meetings/types";

const body = "body-carson-city-school-district-carson-city-school-district-board-of-trustees";
const board = "https://www.carsoncityschools.com/our-district/school-board";
const folderPattern = /^https:\/\/drive\.google\.com\/drive\/folders\/[\w-]+$/;
const download = (id: string) => "https://drive.google.com/uc?export=download&id=" + id;
const viewer = (id: string) => "https://drive.google.com/file/d/" + id + "/view";
type Kind = "packet" | "minutes" | "additional";
type File = { day: string; folder: string; id: string; kind: Kind };

function filesInFolder(html: string, folder: string) {
  const files: File[] = [];
  for (const row of parsePublicDriveFolder(html)) {
    if (row.folder) continue;
    const match = /^(\d{4}-\d{2}-\d{2})[ -](Agenda & Supporting Material|Approved Meeting Minutes|Additional Material)\.pdf$/i.exec(row.name);
    if (!match || !civicEventDay(match[1])) continue;
    const kind = /^Approved/i.test(match[2]) ? "minutes" : /^Agenda/i.test(match[2]) ? "packet" : "additional";
    files.push({ day: match[1], folder, id: row.id, kind });
  }
  return files;
}

// A failed calendar check is still a failure. These documents can only enrich
// an existing district record. They cannot establish a new meeting or start time.
export async function recoverCarsonSchoolDocuments(
  previous: PublicMeetingRecord[], fetchHtml: (url: string) => Promise<string>, now: Date,
) {
  const today = civicEventDay(now)!;
  // Keep the previous annual folders in scope over the winter approval lag.
  const firstYear = civicEventDay(new Date(now.getTime() - 60 * 86400000))!.slice(0, 4);
  const byDay = Map.groupBy(previous.filter(m => m.public_body_id === body),
    m => m.meeting_date && civicEventDay(m.meeting_date));
  const eligible = new Map<string, PublicMeetingRecord>();
  for (const [day, rows] of byDay) {
    if (!day || day.slice(0, 4) < firstYear || day > today || rows.length !== 1) continue;
    const [m] = rows;
    if (m.meeting_status === "scheduled" && m.source_urls.includes(board) &&
        m.id.startsWith("meeting-carson-city-school-district-" + day + "-") &&
        m.title === "Carson City School District Board of Trustees — " + day) eligible.set(day, m);
  }
  const folders = new Map<string, Set<string>>();
  for (const [day, m] of eligible) for (const url of m.source_urls) {
    if (!folderPattern.test(url)) continue;
    if (!folders.has(url)) folders.set(url, new Set());
    folders.get(url)!.add(day);
  }
  const warnings: string[] = [];
  const checked: File[] = [];
  // Verify the folder's role from two distinct previously linked meeting PDFs.
  // An arbitrary public folder, link label or date alone is insufficient.
  const candidates = [...folders].filter(([, days]) => days.size >= 2);
  if (candidates.length > 4) warnings.push("Unexpected number of annual school folders. Review the retained sources.");
  else for (const [folder, days] of candidates) {
    try {
      const files = filesInFolder(await fetchHtml(folder), folder);
      const anchors = files.filter(f => {
        const m = eligible.get(f.day);
        return m && days.has(f.day) && f.kind !== "additional" && m.source_urls.includes(download(f.id)) &&
          (f.kind === "packet" ? m.packet_url : m.minutes_url) === download(f.id);
      });
      const kinds = new Set(anchors.map(f => f.kind));
      const years = new Set(anchors.map(f => f.day.slice(0, 4)));
      if (kinds.size !== 1 || years.size !== 1 || new Set(anchors.map(f => f.day)).size < 2 || new Set(anchors.map(f => f.id)).size < 2) {
        warnings.push("Could not verify the role and year of " + folder);
        continue;
      }
      checked.push(...files.filter(f => years.has(f.day.slice(0, 4)) && kinds.has(f.kind === "additional" ? "packet" : f.kind)));
    } catch (error) {
      warnings.push(folder + " " + (error instanceof Error ? error.message : String(error)));
    }
  }

  const owners = new Map<string, Set<string>>();
  for (const row of previous) {
    for (const link of [row.agenda_url, row.packet_url, row.minutes_url, ...row.source_urls]) {
      if (!link?.startsWith("https://drive.google.com/")) continue;
      const parsed = new URL(link);
      const id = parsed.pathname.match(/^\/file\/d\/([\w-]+)/)?.[1] ?? parsed.searchParams.get("id");
      if (!id) continue;
      if (!owners.has(id)) owners.set(id, new Set());
      owners.get(id)!.add(row.id);
    }
  }
  const bySlot = Map.groupBy(checked, f => f.day + "/" + f.kind);
  const byId = Map.groupBy(checked, f => f.id);
  let added = 0;
  const changes = new Map<string, PublicMeetingRecord>();
  for (const [day, m] of eligible) {
    const updated = { ...m, source_urls: [...m.source_urls] };
    let verifiedPacketFolder: string | undefined;
    for (const kind of ["packet", "minutes", "additional"] as const) {
      const files = bySlot.get(day + "/" + kind);
      if (!files) continue;
      const [file] = files;
      const url = download(file.id);
      const view = viewer(file.id);
      const current = kind === "packet" ? m.packet_url : kind === "minutes" ? m.minutes_url : null;
      const claimed = owners.get(file.id);
      const otherRole = kind !== "minutes" && url === m.minutes_url ||
        kind !== "packet" && (url === m.packet_url || url === m.agenda_url);
      if (files.length !== 1 || byId.get(file.id)!.length !== 1 || otherRole ||
          (current && current !== url) || (claimed && (claimed.size !== 1 || !claimed.has(m.id)))) {
        warnings.push("Conflicting school document held for review " + day + " " + kind);
        continue;
      }
      if (kind === "packet") verifiedPacketFolder = file.folder;
      if (kind === "additional" && verifiedPacketFolder !== file.folder) continue;
      if (kind === "minutes" && !updated.packet_url && !updated.agenda_url) continue;
      if (current === url || kind === "additional" && updated.source_urls.includes(url)) continue;
      // Combined files are packets. A separate agenda and any city record retain
      // their own identities until the ordinary calendar collector confirms them.
      if (kind === "packet") updated.packet_url = url;
      if (kind === "minutes") updated.minutes_url = url;
      updated.source_urls = [...new Set([...updated.source_urls, file.folder, url, view])];
      updated.source_document_count = Math.max(m.source_document_count, updated.source_urls.length);
      updated.updated_at = now.toISOString();
      changes.set(m.id, updated);
      added++;
    }
  }
  return { meetings: previous.map(m => changes.get(m.id) ?? m), added, updated: changes.size, warnings };
}
