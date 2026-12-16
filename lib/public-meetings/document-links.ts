import { civicEventDay } from "@/lib/events/lifecycle";
import { nevadaMeetingDate } from "./nevada-agency-sources";
import { normalizeWhitespace, stripHtml } from "./shared";

type LinkedRole = "agenda" | "minutes" | "packet" | "staff_report" | "attachment" | "result_page";
type LinkedDocument = { sourceUrl: string; documentType: LinkedRole; itemNumber?: string };
type Anchor = { href: string; label: string };

function publicUrl(value: string, base?: URL): URL | null {
  try {
    const url = new URL(value.replace(/&(?:amp|#0*38|#x0*26);/gi, "&"), base);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    url.hash = "";
    return url;
  } catch { return null; }
}

/** Accessible Agenda (AADA) is an alternate agenda format, not an agenda packet. */
export function legistarMeetingDocuments(links: Anchor[], source: string, meetingId: string) {
  const base = publicUrl(source);
  let agendaUrl: string | null = null;
  let accessibleUrl: string | null = null;
  let minutesUrl: string | null = null;
  let packetUrl: string | null = null;
  if (base?.hostname.endsWith(".legistar.com") && /^\d+$/.test(meetingId)) {
    for (const { href, label } of links) {
      const url = publicUrl(href, base);
      if (!url || url.origin !== base.origin || !/^\/View\.ashx$/i.test(url.pathname)
        || url.searchParams.getAll("ID").length !== 1 || url.searchParams.get("ID") !== meetingId
        || url.searchParams.getAll("M").length !== 1) continue;
      const mode = url.searchParams.get("M")?.toUpperCase();
      if (mode === "A") agendaUrl = url.href;
      else if (mode === "AADA") accessibleUrl = url.href;
      else if (mode === "M") minutesUrl = url.href;
      else if (/^(?:agenda\s+)?packet$/i.test(label) && mode && !["IC", "AO", "F"].includes(mode)) packetUrl = url.href;
    }
  }
  return { agendaUrl: agendaUrl ?? accessibleUrl, accessibleUrl, minutesUrl, packetUrl };
}

function attribute(tag: string, name: string) {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`, "i"));
  return match?.[1] ?? match?.[2] ?? "";
}

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export const VIEWER_LINK_LIMIT = 40;

const carsonAgenda = (base: URL) => base.hostname === "carsoncity.granicus.com" && /^\/AgendaViewer\.php$/i.test(base.pathname)
  && ["clip_id", "event_id"].some(key => /^\d+$/.test(base.searchParams.get(key) ?? ""));
const schoolAgenda = (base: URL) => /^(ccsd|washoeschools)\.community\.diligentoneplatform\.com$/.test(base.hostname) && /^\/document\/\d+\/?$/.test(base.pathname);

/** Only providers with published item-number semantics qualify for direct item links. */
export function publicItemDocument(agenda: string, target: string) {
  const base = publicUrl(agenda);
  const url = publicUrl(target);
  if (!base || !url || url.search || url.href !== target) return null;
  if (carsonAgenda(base) && url.hostname === "d2kbkoa27fdvtw.cloudfront.net" && /^\/carsoncity\/[a-f\d]{32,64}\.(?:pdf|docx)$/i.test(url.pathname)) {
    return { label: /\.docx$/i.test(url.pathname) ? "Staff report (Word)" : "Staff report", url: target };
  }
  if (schoolAgenda(base) && url.origin === base.origin && url.pathname.startsWith("/document/") && uuid.test(url.pathname.slice("/document/".length))) {
    return { label: "Supporting document", url: target };
  }
  return null;
}

/**
 * One hop from an identified, hash-checked public meeting page. Never crawl
 * arbitrary links, run scripts, or promote a prior meeting's minutes attached
 * for approval into an outcome for the current meeting.
 */
export function linkedMeetingDocuments(sourceUrl: string, meetingDate: string | null, html: string, options: { includeWordLinks?: boolean } = {}) {
  const found = new Map<string, LinkedDocument>();
  const base = publicUrl(sourceUrl);
  const day = meetingDate && civicEventDay(meetingDate);
  if (!base || !day) return { records: [], truncated: 0 };
  const legistar = base.hostname.endsWith(".legistar.com");
  const granicus = carsonAgenda(base);
  const school = schoolAgenda(base);
  const legislature = base.hostname === "www.leg.state.nv.us" && /^\/App\/InterimCommittee\/REL\/Interim\d+\/Meeting\/\d+\/?$/i.test(base.pathname);
  const wordpress = base.hostname === "www.cityofcaliente.com" && /agenda\/?$/i.test(base.pathname) && nevadaMeetingDate(base.pathname) === day;
  if (!legistar && !granicus && !school && !legislature && !wordpress) return { records: [], truncated: 0 };
  const add = (url: URL, documentType: LinkedRole, itemNumber?: string) => {
    const existing = found.get(url.href);
    if (!existing) found.set(url.href, { sourceUrl: url.href, documentType, itemNumber });
    else if (existing.itemNumber !== itemNumber) existing.itemNumber = undefined;
  };
  const content = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  // These two sites publish a PDF inside a viewer. Only accept the viewer's
  // explicit file, never menu links, guessed download URLs or a date mismatch.
  if (legislature || wordpress) {
    for (const [tag] of content.matchAll(/<(?:iframe|object|embed)\b[^>]{1,4096}>/gi)) {
      const raw = attribute(tag, "src") || attribute(tag, "data");
      const viewer = raw && publicUrl(raw, base);
      if (!viewer || viewer.origin !== base.origin) continue;
      if (legislature && /^\/App\/InterimCommittee\/REL\/Interim\d+\/PDF\/Viewer$/i.test(viewer.pathname)
        && viewer.searchParams.getAll("file").length === 1) {
        const file = publicUrl(viewer.searchParams.get("file")!, base);
        if (!file || file.origin !== base.origin || !/^\/App\/InterimCommittee\/REL\/Document\/\d+\/[^/]+\.pdf$/i.test(file.pathname) || file.search) continue;
        const agenda = /^true$/i.test(viewer.searchParams.get("isAgendaDocument") ?? "");
        const minutes = /^true$/i.test(viewer.searchParams.get("isMinutesDocument") ?? "");
        if (agenda !== minutes) add(file, agenda ? "agenda" : "minutes");
      }
      if (wordpress && /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[^/]*agenda[^/]*\.pdf$/i.test(viewer.pathname)
        && nevadaMeetingDate(viewer.pathname.split("/").at(-1)!) === day) add(viewer, "agenda");
    }
  } else {
    const anchors: Anchor[] = [];
    let headingNumber: string | undefined;
    const meetingId = base.searchParams.get("ID") ?? "";
    const detail = legistar && /^\/MeetingDetail\.aspx$/i.test(base.pathname) && /^\d+$/.test(meetingId);
    const accessible = legistar && /^\/View\.ashx$/i.test(base.pathname) && base.searchParams.get("M") === "AADA" && /^\d+$/.test(meetingId);
    const tags = granicus ? /<(h[1-6]|a)\b([^>]{0,4096})>([\s\S]{0,8192}?)<\/\1\s*>/gi : /<(a)\b([^>]{0,4096})>([\s\S]{0,8192}?)<\/\1\s*>/gi;
    for (const match of content.matchAll(tags)) {
      const label = normalizeWhitespace(stripHtml(match[3]));
      if (match[1].toLowerCase() !== "a") {
        headingNumber = label.match(/^(\d{1,3}(?:\.[a-z\d]{1,3})*)[.)]?(?:\s|$)/i)?.[1];
        continue;
      }
      const href = attribute(match[2], "href");
      const url = href && publicUrl(href, base);
      if (!url || !label || /\b(?:draft|minutes|public comments?|speakers? list|closed session|confidential)\b/i.test(label) && !(detail && /^minutes$/i.test(label))) continue;
      // Link Word staff reports in the reader. Never feed them into PDF extraction.
      if (granicus && !options.includeWordLinks && /\.docx$/i.test(url.pathname)) continue;
      if (granicus && /\bstaff report\b/i.test(label) && publicItemDocument(sourceUrl, url.href)) add(url, "staff_report", headingNumber);
      if (url.origin !== base.origin) continue;
      if (detail && /^\/View\.ashx$/i.test(url.pathname)) {
        anchors.push({ href: url.href, label });
        const mode = url.searchParams.get("M");
        if (mode === "E1" && url.searchParams.get("ID") === meetingId && /^action summary$/i.test(label)) add(url, "result_page");
        if (mode === "AO" && /^\d+$/.test(url.searchParams.get("ID") ?? "") && uuid.test(url.searchParams.get("GUID") ?? "")
          && /\b(?:staff report|agreement|contract|amendment|bid|fiscal impact)\b/i.test(label)) {
          add(url, /staff report/i.test(label) ? "staff_report" : "attachment", label.match(/\bitem\s+(\d+[a-z\d.]*)\b/i)?.[1]);
        }
      }
      if (accessible && /^\/gateway\.aspx$/i.test(url.pathname) && url.searchParams.get("M") === "F"
        && uuid.test((url.searchParams.get("ID") ?? "").replace(/\.pdf$/i, "")) && /\bstaff report\b/i.test(label)) add(url, "staff_report");
      if (school && /\.pdf$/i.test(label) && publicItemDocument(sourceUrl, url.href)) {
        const ref = label.match(/\bRef\.\s*(\d+\.\d+)\b/i)?.[1];
        const printedDay = nevadaMeetingDate(label.replace(/&[^;]{1,32};/g, " "));
        if (printedDay && printedDay !== day) continue;
        if (ref || /\b(?:contract|agreement|fiscal impact|bid tabulation|staff report)\b/i.test(label)) {
          add(url, /staff report/i.test(label) ? "staff_report" : "attachment", ref);
        }
      }
    }
    if (detail) {
      const documents = legistarMeetingDocuments(anchors, sourceUrl, meetingId);
      if (documents.agendaUrl) add(new URL(documents.agendaUrl), "agenda");
      if (documents.minutesUrl) add(new URL(documents.minutesUrl), "minutes");
      if (documents.packetUrl) add(new URL(documents.packetUrl), "packet");
    }
  }
  const priority: Record<LinkedRole, number> = { agenda: 0, minutes: 0, packet: 0, result_page: 1, staff_report: 2, attachment: 3 };
  const rows = [...found.values()].sort((a, b) => priority[a.documentType] - priority[b.documentType]);
  return { records: rows.slice(0, VIEWER_LINK_LIMIT), truncated: Math.max(0, rows.length - VIEWER_LINK_LIMIT) };
}
