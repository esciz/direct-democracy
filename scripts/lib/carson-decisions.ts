// Local draft matches only. Never produce a named vote or infer an item
// outcome from a nearby result, a title, an allocation or an attachment.
import { cleanMeetingText } from "../../lib/public-meetings/meeting-brief";
import { meetingMoney } from "../../lib/public-meetings/meeting-money";
import type { Proceedings } from "./carson-proceedings";

export type PageRecord = { scope: Proceedings; pages: string[] };
const first = (s: string) => s.replace(/\s+/g, " ").trim();
const normalize = (s: string) => cleanMeetingText(s).toLowerCase().replace(/[^a-z0-9]/g, "");
const within = (text: string, at: number) => text.slice(0, at).split("\f").length;
const stripHeader = (s: string) => s.replace(/\f\s*(?:CARSON CITY (?:BOARD OF (?:SUPERVISORS|HEALTH)|REDEVELOPMENT AUTHORITY)\s+Minutes of the [A-Z]+ \d+,?\s*20\d+ Meeting\s+Page \d+|Minutes\s+Carson City Planning Commission\s+[A-Z]+ \d+,?\s*20\d+)/gi, " ");
const marker = /^[ \t]*(?:(\d{1,2}\.[a-z])\.?(?=\s)|\d{1,2}\.\s+[A-Z]|(?:END OF (?:THE )?)?CONSENT AGENDA|ORDINANCES, RESOLUTIONS)/gim;
export type Motion = { key: string; first: number; last: number; tally: string; action: string; type: "separate" | "consent" | "recommendation" };
export type Section = { number: string; title: string; first: number; last: number; scope: Proceedings; motion?: Motion; consentReference?: Motion; reason?: string };

function pairedMotion(raw: string, offset: number, joined: string, scope: Proceedings, consent = false): Motion | undefined {
  // Early 2026 consent templates print MOTON. Require the complete
  // recorded vote block and an explicit item list for that variant.
  const motions = [...raw.matchAll(/\bMOTI?ON\s*:\s*/gi)];
  const results = [...raw.matchAll(/\bRESULT\s*:\s*/gi)];
  if (motions.length !== 1 || results.length !== 1 || results[0].index < motions[0].index) return;
  const at = motions[0].index, end = results[0].index;
  if (/\b\d{1,2}\.[a-z]\.?\s+FOR (?:POSSIBLE ACTION|DISCUSSION ONLY)/i.test(raw.slice(0, at).replace(/^\s*\d{1,2}\.[a-z]\.?/i, ""))) return;
  const motion = first(stripHeader(raw.slice(at, end)));
  if (/^MOTON/i.test(motion) && (!consent || !/consent agenda (?:consisting of )?items? \d+\.[a-z]/i.test(motion) ||
      !/MOVER:\s*\S+[^:]{0,110}SECONDER:\s*\S+/i.test(first(raw.slice(end))))) return;
  const verdict = raw.slice(end).match(/^RESULT\s*:\s*APPROVED\s*\(\s*(\d+)\s*[-–]\s*(\d+)\s*[-–]\s*(\d+)\s*\)/i);
  if (!verdict || motion.length > 1750 || !/\bseconded\b/i.test(motion) || (motion.match(/\bmoved to\b/gi)?.length !== 1) ||
      /\b(?:withdrawn|died|failed|no motion|not seconded|reconsidered)\b/i.test(motion)) return;
  const tally = verdict.slice(1).join("-");
  const counts = verdict.slice(1).map(Number);
  const carried = [...motion.matchAll(/\b(?:carried|(?:the )?motion passed)\s+(\d+)\s*[-–]\s*(\d+)\s*[-–]\s*(\d+)\b/gi)];
  if (carried.length !== 1 || carried[0].slice(1).join("-") !== tally || counts[0] <= counts[1] ||
      counts.reduce((a, b) => a + b) > (scope.body === "Board of Supervisors" || scope.body === "Redevelopment Authority" ? 5 : 7)) return;
  const action = motion.match(/\bmoved to\s+(.+?)(?=\.[”"]?\s+(?:The motion|This motion|Supervisor|Vice Chair|Chair|Commissioner|Mayor|Member)|\s+and (?:the motion )?was seconded)/i)?.[1];
  if (!action || /\bmoved to\b|\bseconded\b|\|/i.test(action) || /consent agenda/i.test(action) !== consent) return;
  return { key: scope.documentId + ":" + (at + offset), first: within(joined, at + offset),
    last: within(joined, end + offset), tally, action,
    type: consent ? "consent" : /\brecommend\b/i.test(action) ? "recommendation" : "separate" };
}

function consentMotion(text: string, scope: Proceedings) {
  const opens = [...text.matchAll(/^[ \t]*CONSENT AGENDA[ \t]*$/gim)];
  const closes = [...text.matchAll(/^[ \t]*END OF (?:THE )?CONSENT AGENDA[ \t]*$/gim)];
  if (opens.length !== 1 || closes.length !== 1 || opens[0].index >= closes[0].index) return;
  const from = opens[0].index, to = closes[0].index;
  const block = text.slice(from, to);
  const firstHeading = [...block.matchAll(marker)].find(m => m[1]);
  if (!firstHeading) return;
  const preface = block.slice(0, firstHeading.index);
  const approval = pairedMotion(preface, from, text, scope, true);
  if (!approval || !/^approve the consent agenda\b/i.test(approval.action) ||
    /\b(?:except|excluding|minus|removed|without|other than|with the exception|pulled|exempt|exclude|but|save|omit|omitting|held)\b/i.test(approval.action) ||
    /\bMOTI?ON\s*:/i.test(block.slice(firstHeading.index))) return;
  const listed = approval.action.match(/^approve the consent agenda (?:consisting of )?items? (.+)$/i)?.[1];
  const all = /^approve the consent agenda,? all as presented$/i.test(approval.action) &&
    /wished to pull(?: from the consent agenda)?\.\s*When none were forthcoming/i.test(first(preface)) && !/\b(?:pulled|removed|excluded|omitted|withdrawn)\b/i.test(block);
  if (!listed && !all) return;
  const numbers = new Set(listed?.toLowerCase().match(/\b\d{1,2}\.[a-z]\b/g) ?? []);
  if (listed) {
    const extra = listed.replace(/(?:which (?:contains|includes) |including )resolution no\. 20\d\d-\s*R[\s-]*\d+/gi, "")
      .replace(/\b\d{1,2}\.[a-z]\b|(?:all )?as presented|\b(?:and|items?)\b|[,\s]/gi, "");
    if (extra || !numbers.size) return;
    const pulled = first(preface).matchAll(/\b(?:item (\d+\.[a-z]) (?:would be |was )?pulled|pull (?:consent agenda )?item (\d+\.[a-z]))\b/gi);
    for (const p of pulled) if (numbers.has((p[1] ?? p[2]).toLowerCase())) return;
  }
  return { from, to, approval, all, numbers };
}

// August 6 is a scan. The posted pages 2–4 show an uninterrupted list,
// 9.c, 11.a and 12.b. Keep the OCR sidecar and all money as printed.
// Never extend the correction to another board, PDF, page or text revision.
export function reviewedConsentPages({scope,pages}:PageRecord) {
  if (scope.day!=="2026-08-06" || scope.body!=="Board of Supervisors" || scope.conflict ||
    scope.pdfHash!=="28e8ec0d5b74489297a23c487eb0377a69f6de2cf7b1114b1191e072c049f4d9" ||
    scope.textHash!=="b23dca2707ba3164fdc0a1cc5f5ad5afd16e31ce809419572dc06534928b080a") return pages;
  const edits:[number,string,string][]=[
    [2,"| CONSENT AGENDA\n","  CONSENT AGENDA\n"],
    [2,"items 9.a, 7\n9.b,","items 9.a,  \n9.b,"],
    [3,"\n9.¢ FOR POSSIBLE ACTION","\n9.c FOR POSSIBLE ACTION"],
    [3,"\nll.a FOR POSSIBLE ACTION","\n11.a FOR POSSIBLE ACTION"],
    [3,"MAYOR TO SIGN ANY\na\n","MAYOR TO SIGN ANY\n \n"],
    [4,"\n12.5 FOR POSSIBLE ACTION","\n12.b FOR POSSIBLE ACTION"],
  ];
  const copy=pages.slice();
  for(const [n,from,to] of edits) {
    if(copy[n-1]?.split(from).length!==2) return pages;
    copy[n-1]=copy[n-1].replace(from,to);
  }
  return copy;
}

export function citySections({ scope, pages }: PageRecord): Section[] {
  if (scope.body === "School Board" || scope.conflict || pages.length !== scope.filePages || scope.endPage > pages.length) return [];
  const text = reviewedConsentPages({scope,pages}).slice(0, scope.endPage).join("\n\f\n");
  const consent = consentMotion(text, scope);
  const headers = [...text.matchAll(marker)];
  const sections: Section[] = [];
  for (const [n, head] of headers.entries()) {
    if (!head[1]) continue;
    const start = head.index, end = headers[n + 1]?.index ?? text.length;
    const raw = text.slice(start, end);
    const number = head[1].toLowerCase();
    const heading = raw.split(/\(\d{1,2}:\d\d:\d{1,2}\)|\bMOTION:|\bRESULT:/i)[0];
    const title = first(stripHeader(heading));
    const base = { number, title, first: within(text, start), last: within(text, start + heading.trimEnd().length), scope };
    if (!/\b(?:possible action|discussion only|non-action)\b/i.test(title.slice(0, 115))) {
      sections.push({ ...base, reason: "Unclear heading" });
      continue;
    }
    const grouped = consent && start > consent.from && start < consent.to;
    const chosen = grouped ? (consent!.all || consent!.numbers.has(number) ? consent!.approval : undefined)
      : pairedMotion(raw, start, text, scope);
    const discussion = /discussion only|non-action/i.test(title.slice(0, 115));
    const reason = discussion ? "Discussion" : chosen ? undefined : grouped ? "Consent list omits this item" :
      /\b(?:pulled|removed|withdrawn|postponed|no motion)\b/i.test(raw) ? "Check deferral or withdrawal" : "Review motion and tally";
    sections.push({ ...base, motion: reason ? undefined : chosen, consentReference: grouped && !chosen ? consent!.approval : undefined, reason });
  }
  return sections;
}

export function agendaExcerpt(text: string) {
  return cleanMeetingText(text).replace(/\([^()]*@[^)]*\).*/i, "")
    .replace(/\s+(?:Click Here for Staff Report|\(?End of Consent Agenda\)?).*/i, "").trim();
}

// Do not join headings by number alone or attach an outcome if the
// agenda and minutes disagree on the amount.
export function matchCityItem(number: string, text: string, sections: Section[]) {
  const found = sections.filter(s => s.number === number.toLowerCase());
  if (found.length !== 1) return { reason: found.length ? "Ambiguous heading" : "No unique minutes heading" };
  const section = found[0];
  const trim = (s: string) => normalize(s).replace(/^\d+[a-z]/, "")
    .replace(/^(?:forpossibleaction|fordiscussiononly)/, "")
    .replace(/^(?:discussionandpossibleaction|discussionandpresentation|discussion)(?:on|regarding)?/, "");
  const agenda = agendaExcerpt(text);
  const one = trim(agenda), two = trim(section.title.replace(/\s+Page \d+$/i, ""));
  if (one.length < 24 || two !== one || /(?:\.\.\.|…)$/.test(agenda))
    return { reason: "Check wording", section };
  const exactMoney = (s: string) => meetingMoney(s).map(m => m.cents);
  const amounts = exactMoney(agenda);
  if (amounts.includes(null) || (agenda.match(/\$/g)?.length ?? 0) !== amounts.length ||
      (section.title.match(/\$/g)?.length ?? 0) !== amounts.length ||
      JSON.stringify(amounts) !== JSON.stringify(exactMoney(section.title)))
    return { reason: "Check financial figures", section };
  if (section.motion?.action.includes("$") &&
      (section.motion.action.match(/\$/g)?.length !== exactMoney(section.motion.action).length ||
      exactMoney(section.motion.action).some(v => v == null || !amounts.includes(v))))
    return { section, reason: "Motion adds or changes a figure" };
  return { section, reason: section.reason, motion: section.motion };
}


// An adoption is evidence about a prior meeting, never a repair to its PDF.
// Keep the adoption's own caveat visible if its approval line is inconsistent.
export function minutesAdoptions({ scope, pages }: PageRecord, earlier: Proceedings[]) {
  if (scope.body === "School Board" || pages.length !== scope.filePages) return [];
  const text = pages.slice(0, scope.endPage).join("\n\f\n");
  const headers = [...text.matchAll(marker)];
  return headers.flatMap((head, i) => {
    if (!head[1]) return [];
    const start = head.index;
    const raw = text.slice(start, headers[i + 1]?.index ?? text.length);
    const previous = headers[i - 1];
    if (!previous || !/APPROVAL OF MINUTES/i.test(text.slice(previous.index, start))) return [];
    const motion = pairedMotion(raw, start, text, scope);
    if (!motion || !/^approve the (?:minutes of|Carson City)/i.test(motion.action) ||
        !/minutes/i.test(motion.action) || !/as (?:presented|corrected|amended)/i.test(motion.action) ||
        !normalize(motion.action).includes("carsoncity" + normalize(scope.body))) return [];
    const day = first(raw).match(/^\d+\.[a-z]\.?\s+([a-z]+ \d{1,2},? 20\d{2})\s*\(/i)?.[1];
    if (!day || !normalize(motion.action).includes(normalize(day)) || motion.action.match(/\b20\d\d\b/g)?.length !== 1) return [];
    const targets = earlier.filter(r => r.body === scope.body && r.day < scope.day &&
      normalize(new Date(r.day + "T12:00:00Z").toLocaleDateString("en-US", {
        month: "long", year: "numeric", day: "numeric", timeZone: "UTC",
      })) === normalize(day));
    if (targets.length !== 1) return [];
    return [{ priorId: targets[0].documentId, day: scope.day, number: head[1], body: scope.body, url: scope.url,
      documentId: scope.documentId, conflict: scope.conflict, motion }];
  });
}

type TrailItem = { id: string; day: string; body: string; text: string; motion?: Motion };

// Same docket or bill number, one chronologically consistent stage per day.
// A recommendation and first reading remain separate decisions.
export function decisionTrails(rows: TrailItem[]) {
  const linked = new Map<string, TrailItem[]>();
  for (const r of rows) {
    if (!r.motion || r.motion.type === "consent") continue;
    const identifiers = new Set([
      ...[...(r.text + " " + r.motion.action).matchAll(/\b(?:AB|SUB|ZA|MPA|LU|SUP|SUV)-20\d{2}-\s*\d{4}\b/gi)]
        .map(m => m[0].toUpperCase().replace(/\s/g, "")),
      ...[...r.motion.action.matchAll(/\bBill No\.\s*(\d+)\b/gi)].map(m => "Bill " + m[1]),
    ]);
    for (const code of identifiers) {
      const group = linked.get(code) ?? [];
      group.push(r);
      linked.set(code, group);
    }
  }
  const trails: { codes: string[]; ids: string[] }[] = [];
  for (const [code, entries] of linked) {
    if (entries.length < 2 || new Set(entries.map(r => r.day)).size !== entries.length) continue;
    const sequence = entries.sort((a, b) => a.day.localeCompare(b.day));
    if (code.startsWith("Bill ")) {
      if (sequence.length !== 2 || !sequence.every(r => r.body === "Board of Supervisors" && r.day.slice(0,4) === entries[0].day.slice(0,4)) ||
          !/first reading/i.test(sequence[0].motion!.action) || !/adopt on second reading/i.test(sequence[1].motion!.action)) continue;
    } else if (sequence[0].body !== "Planning Commission" || sequence[0].motion!.type !== "recommendation" ||
               !sequence.slice(1).every(r => r.body === "Board of Supervisors")) continue;
    const ids = entries.map(e => e.id);
    const existing = trails.find(t => ids.every(id => t.ids.includes(id)));
    if (existing) existing.codes.push(code);
    else trails.push({ codes: [code], ids });
  }
  // A docket sometimes covers a recommendation followed by both readings.
  // Fold its redundant two-step bill link into that longer sequence.
  return trails.filter(t => {
    const longer = trails.find(other => other.ids.length > t.ids.length && t.ids.every(id => other.ids.includes(id)));
    if (longer) longer.codes.push(...t.codes);
    return !longer;
  });
}
