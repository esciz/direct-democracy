import { civicEventDay } from "@/lib/events/lifecycle";
import type { PublicBodyRecord, PublicMeetingRecord } from "./types";

// Older snapshots contain Granicus's screen-reader label in the visible text.
// Keep their IDs, links and source records intact, including saved events.
export function carsonCalendarName(value: string) {
  return value.replace(/^(?:\s*Name\s*,\s*)+/i, "");
}

const city = "carson-city-board-of-supervisors";
export function calendarBody(body: PublicBodyRecord) {
  if (body.seed_source_id !== city && !body.id.startsWith("body-" + city + "-")) return body;
  const name = carsonCalendarName(body.name);
  return name === body.name ? body : { ...body, name };
}

// The withdrawn Drive copy has the same agenda as the Oct 27, 2026 packet.
// The district's replacement packet and approved minutes both print 2026.
// Scope this to those specific records. A new meeting on that day in 2027
// with its own source must remain visible.
const oldId = "meeting-carson-city-school-district-2027-10-27-ec97ca687e63";
const districtId = "meeting-carson-city-school-district-2026-10-27-30f232b82cd7";
const withdrawn = "https://drive.google.com/uc?export=download&id=1TaRZ7iBmQKie72VTC3yuHOw6_Fd3MrzG";
const packet = "https://drive.google.com/uc?export=download&id=198CbIzzCF7FMGR1OwpujVvA2iKmT9uzJ";
const minutes = "https://drive.google.com/uc?export=download&id=1s9TWeDqbTpoEpp4JZbM_A0Q8T2XE8WbI";

function citySummary(summary: string, hasMinutes: boolean) {
  return summary.includes("meeting record discovered from the official Carson City Granicus calendar")
    ? "Listed on Carson City’s official calendar." + (hasMinutes ? " Meeting minutes are available." : "")
    : carsonCalendarName(summary);
}

// Explore and community pages load a separate denormalized snapshot. Sanitize
// it before search and pagination, including the fields used for initials.
export function calendarPreviews<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.flatMap(row => {
    const id = String(row.meeting_id || row.id || "").replace(/^event-/, "");
    if (id === oldId && (row.agenda_url === withdrawn || row.source_url === withdrawn) &&
        !row.minutes_url && !row.video_url) return [];
    if (!id.startsWith("meeting-" + city + "-")) return [row];
    const name = (value: unknown) => typeof value === "string" ? carsonCalendarName(value) : value;
    return [{ ...row, title: name(row.title), body_name: name(row.body_name), agency: name(row.agency),
      summary: typeof row.summary === "string" ? citySummary(row.summary, !!row.minutes_url) : row.summary }];
  });
}

export function calendarMeetings(rows: PublicMeetingRecord[]) {
  const district = rows.find(m => m.id === districtId && m.meeting_date && civicEventDay(m.meeting_date) === "2026-10-27");
  const obsolete = rows.find(m => m.id === oldId);
  const alias = district && (!obsolete || (obsolete.agenda_url === withdrawn &&
    (!obsolete.packet_url || obsolete.packet_url === withdrawn) && !obsolete.minutes_url && !obsolete.video_url));
  return rows.filter(m => !alias || m.id !== oldId).map(m => {
    if (m === district) {
      const verified = m.agenda_url === packet || m.packet_url === packet;
      return { ...m,
        ...(alias ? { meeting_alias_ids: [...new Set([...(m.meeting_alias_ids ?? []), oldId])] } : {}),
        ...(verified && !m.minutes_url ? { minutes_url: minutes, source_urls: [...new Set([...(m.source_urls ?? []), minutes])] } : {}),
      };
    }
    if (!m.public_body_id.startsWith("body-" + city + "-") && !m.id.startsWith("meeting-" + city + "-")) return m;
    const title = carsonCalendarName(m.title);
    const meeting_summary = m.meeting_summary && citySummary(m.meeting_summary, !!m.minutes_url);
    return title === m.title && meeting_summary === m.meeting_summary ? m : { ...m, title, meeting_summary };
  });
}
