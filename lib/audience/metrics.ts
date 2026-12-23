import { createHmac, randomBytes } from "node:crypto";

export type Audience = "members" | "guests";
export type Signal = "active" | "source";
export type Visitor = { group: Audience; token: string };
type Observation = { [digest: string]: 1 | 2 };
type Daily = { members: Observation; guests: Observation };
export type Ledger = { version: 1; key: string; started: string | null; days: Record<string, Daily> };

export const emptyLedger = (): Ledger => ({
  version: 1, key: randomBytes(32).toString("hex"), started: null, days: {},
});

const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" });
export function pacificDay(now: Date) { return calendar.format(now); }
// Work with local calendar labels as UTC midnights so DST never shifts a reporting day.
function offset(day: string, delta: number) {
  const stamp = new Date(day + "T00:00:00Z");
  stamp.setUTCDate(stamp.getUTCDate() + delta);
  return stamp.toISOString().slice(0, 10);
}
function assertLedger(data: Ledger) {
  if (data.version !== 1 || !/^[a-f0-9]{64}$/.test(data.key) ||
      !data.days || Array.isArray(data.days) || typeof data.days !== "object" ||
      (data.started === null ? Object.keys(data.days).length : offset(data.started, 0) !== data.started))
    throw Error("invalid_audience");
  for (const [day, row] of Object.entries(data.days)) {
    if (offset(day, 0) !== day || !data.started || day < data.started) throw Error("invalid_day");
    for (const group of [row.members, row.guests]) {
      if (!group || typeof group !== "object" || Array.isArray(group) ||
          Object.entries(group).some(([k, v]) => !/^[a-f0-9]{40}$/.test(k) || (v !== 1 && v !== 2)))
        throw Error("invalid_rollup");
    }
  }
}

export function record(data: Ledger, visitor: Visitor, signal: Signal, now: Date) {
  assertLedger(data);
  const today = pacificDay(now);
  // Concurrent requests around midnight can complete out of order.
  const newest = Object.keys(data.days).sort().pop() || today;
  const cutoff = offset(newest > today ? newest : today, -29);
  if (today < cutoff) return false;
  for (const date in data.days) if (date < cutoff) delete data.days[date];
  if (!data.started || today < data.started) data.started = today;
  const daily = data.days[today] ??= { members: {}, guests: {} };
  const group = daily[visitor.group];
  const code = createHmac("sha256", data.key).update(visitor.group + "/" + visitor.token).digest("hex").slice(0,40);
  const next = signal === "source" ? 2 : 1;
  if (group[code] >= next) return false;
  group[code] = next;
  return true;
}

export function summarize(data: Ledger, now: Date) {
  assertLedger(data);
  const through = pacificDay(now);
  const trend = Array.from({length:14}, (_, i) => {
    const day = offset(through, i - 13);
    const row = data.days[day];
    return {day, members:Object.keys(row?.members ?? {}).length, guests:Object.keys(row?.guests ?? {}).length};
  });
  const periods = [1, 7, 30].map(days => {
    const from = offset(through, 1 - days);
    function counts(group: Audience) {
      const unique = new Map<string,number>();
      const opened = new Set<string>();
      let activeDays = 0;
      for (const [day, row] of Object.entries(data.days)) {
        if (day < from || day > through) continue;
        for (const [id, state] of Object.entries(row[group])) {
          unique.set(id, (unique.get(id) ?? 0) + 1);
          activeDays++;
          if (state === 2) opened.add(id);
        }
      }
      return { active: unique.size, returning: [...unique.values()].filter(n => n >= 2).length,
        sourceOpeners: opened.size, activeDays };
    }
    return { days, from, members:counts("members"), guests:counts("guests") };
  });
  return { started:data.started, through, periods, trend };
}
