// A stored poll uses an ISO timestamp. A calendar entry can already
// be a date string. Both represent the same UTC calendar day.
const week = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export function formatWeekLabel(value: string | null | undefined) {
  if (!value) return "Unknown";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? week.format(date) : "Unknown";
}
