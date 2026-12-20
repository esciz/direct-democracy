export const trackedBoards = [
  { id: "carson-city-board-of-supervisors", communityId: "carson-city", name: "Carson City Board of Supervisors", match: /\bboard of supervisors\b/i },
  { id: "washoe-county-commission", communityId: "washoe-county", name: "Washoe County Commission", match: /\b(?:board of county commissioners|washoe county commission(?:ers)?)\b/i },
] as const;

const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });
export function nevadaDate(at: number) {
  const parts = localDate.formatToParts(at);
  return ["year", "month", "day"].map(k => parts.find(p => p.type === k)?.value).join("-");
}

type DatedMeeting = { meeting_date?: string | null; meeting_status?: string | null; meeting_time_known?: boolean | null };
export function isUpcoming(event: DatedMeeting, at: number) {
  const date = event.meeting_date;
  if (!date || !Number.isFinite(Date.parse(date)) || /^(?:cancelled|canceled|postponed)$/i.test(event.meeting_status ?? "")) return false;
  // A notice with no time remains discoverable for the entire local day.
  if (date.length === 10 || event.meeting_time_known === false) return date.slice(0, 10) >= nevadaDate(at);
  return Date.parse(date) >= at;
}

type Provider = { failures?: number; notes?: string | null; meetings_parsed?: number };
export function calendarEvidence(id: string, provider: Provider | undefined, upcoming: number, boardDates?: number) {
  const notes = provider?.notes ?? "";
  const denied = /\b(?:403|429)\b/.test(notes);
  const failed = !!provider?.failures || denied || /live commission calendar unavailable|school calendar unavailable|fetch failed/i.test(notes);
  const confirmedEmpty = id === "nv-taxation-public-meetings" && !upcoming && !provider?.failures &&
    (provider?.meetings_parsed ?? 0) > 0 && notes.includes("Official calendar explicitly reports no upcoming events at https://tax.nv.gov/calendar/.");
  const boardMissing = trackedBoards.some(b => b.id === id) && !boardDates;
  const retained = upcoming > 0 && !!provider && (failed || !provider.meetings_parsed);
  return { denied, failed, confirmedEmpty, boardMissing, retained };
}
