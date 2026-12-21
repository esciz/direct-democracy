import { legistarFeedSource, type LegistarBoard } from "./legistar-calendar";
import type { WatchMeeting } from "./types";

export const body = "Board of County Commissioners";
export const prefix = "meeting-washoe-county-commission-";
export const calendar = "https://washoe-nv.legistar.com/Calendar.aspx";
// Board ID and GUID come from the department link on the public calendar.
// The JSON API uses a separate numeric namespace for the same board.
export const commission:LegistarBoard = {
  calendar,body,departmentId:"30765",departmentGuid:"4B8B322D-C2C5-48F3-899F-45F45D87C758",
};
export const speak = "https://washoe-nv.granicusideas.com/meetings";
export const past = speak + "?scope=past";
export const county = "https://washoelife.washoecounty.gov/category/washoe-county/board-of-county-commissioners/commission-agenda/";
export const rss = county + "feed/";
export const cdbg = "https://www.washoecounty.gov/mgrsoff/divisions/Community%20Reinvestment/cdbg-Notice.php";
// Nevada's county entity 228 lists the Commission (1471) and a separate
// Community Development Block Grant authority (4080) in SelectBodies.
export const washoeNoticeFeed = "https://notice.nv.gov/API/SelectNotices?id=1471";
export const washoeGrantFeed = "https://notice.nv.gov/API/SelectNotices?id=4080";
export const detailBase = "https://washoe-nv.legistar.com/MeetingDetail.aspx";
const detail = /^https:\/\/washoe-nv\.legistar\.com\/MeetingDetail\.aspx\?ID=(\d{1,12})&GUID=([0-9a-fA-F-]{36})$/;
export const api = "https://webapi.legistar.com/v1/washoe-nv/events";
export const validWashoeSource = (url: string) => [calendar, speak, past, rss, county, cdbg, api, washoeNoticeFeed, washoeGrantFeed].includes(url) ||
  legistarFeedSource(commission,url) || (detail.test(url) && uuid.test(detail.exec(url)![2]));

export function clock(value: string) {
  const m = /^([1-9]|1[0-2]):([0-5]\d)\s*([ap])\.?m\.?$/i.exec(value);
  return m ? String(+m[1] % 12 + (m[3].toLowerCase() === "p" ? 12 : 0)).padStart(2,"0") + ":" + m[2] : undefined;
}

const countyNotice = /^https:\/\/washoelife\.washoecounty\.gov\/washoe-county\/(?:board-of-county-commissioners\/(?:commission-agenda\/)?)?(?:notice-of-)?(?:upcoming|cancell?ed)-(?:special-|(?:budget-)?workshop-)?board-of-county-commissioners-[a-z0-9-]{1,150}\/$/;
const slug = /^(\d{1,10})-board-of-county-commissioners-on-(20\d\d-\d\d-\d\d)-([1-9]|1[0-2])-(\d\d)-(am|pm)(?:-[a-z0-9-]{1,160})?$/;
export const speakerIdentity = (url: string) => url.startsWith(speak + "/") ? slug.exec(url.slice(speak.length+1)) : null;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function legistarId(href: string, modes: string[]) {
  if (!/^https:\/\/washoe-nv\.legistar\.com\/View\.ashx\?[A-Za-z0-9=&-]+$/.test(href)) return;
  const q = new URL(href).searchParams;
  if (q.size !== 3 || [...q.keys()].some(k => !["ID","M","GUID"].includes(k)) ||
      !modes.includes(q.get("M") ?? "") || !uuid.test(q.get("GUID") ?? "")) return;
  const id = q.get("ID") ?? "";
  if (/^\d{1,12}$/.test(id)) return id;
}

// Only the county's specific e-comment meeting can supply agenda text.
// A news notice, archived video, staff attachment or calendar does not.
export function validWashoe(m: WatchMeeting): boolean {
  if (m.body !== body || !Array.isArray(m.items) || typeof m.url !== "string" ||
      !/^20\d\d-\d\d-\d\d$/.test(m.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time ?? "")) return false;
  const key = speakerIdentity(m.url);
  if (key) {
    if (m.id !== prefix + "speakup-" + key[1] || m.day !== key[2] || m.time !== clock(key[3]+":"+key[4]+key[5])) return false;
    if (m.commentClose !== undefined && (!/^20\d\d-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(m.commentClose) ||
        m.commentClose > m.day+"T"+m.time)) return false;
    if (m.agendaUrl === undefined) return !m.items.length;
    if (m.agendaUrl !== m.url + "/agenda_items" || m.status === "cancelled") return false;
    const base = m.agendaUrl + "/";
    return m.items.every(i => typeof i?.href === "string" && i.href.startsWith(base) &&
      /^[a-f0-9]{24}-[a-z0-9-]{1,160}$/.test(i.href.slice(base.length)) &&
      /^\d{1,3}(?:\.[A-Za-z0-9]{1,4}){0,5}$/.test(i.item ?? ""));
  }
  if (m.commentClose !== undefined) return false;
  if (m.url===washoeNoticeFeed || m.url===washoeGrantFeed) {
    const key=/^washoe-nevada-(1471|4080)-[1-9]\d{0,11}$/.exec(m.id);
    return !!key && m.url===(key[1]==="1471"?washoeNoticeFeed:washoeGrantFeed) &&
      !m.items.length && m.label===undefined && m.agendaUrl===undefined &&
      ["listed","rescheduled","cancelled"].includes(m.status);
  }
  const record=detail.exec(m.url);
  if (m.url === calendar || record) {
    const id = m.id.slice((prefix + "legistar-").length);
    if (record && (record[1] !== id || !uuid.test(record[2]))) return false;
    if (m.agendaUrl && record && (!URL.canParse(m.agendaUrl) ||
        new URL(m.agendaUrl).searchParams.get("GUID")?.toUpperCase() !== record[2].toUpperCase())) return false;
    if (m.items.length && (!m.agendaUrl || !record || !m.items.every(i=>!i.href && /^\d{1,3}(?:\.[A-Za-z0-9]{1,4}){0,5}$/.test(i.item ?? "")))) return false;
    return m.id === prefix + "legistar-" + id && /^\d{1,12}$/.test(id) &&
      (m.agendaUrl === undefined || (m.status !== "cancelled" && legistarId(m.agendaUrl, ["A","AADA"]) === id));
  }
  return !m.items.length && (m.url === cdbg || countyNotice.test(m.url)) && m.agendaUrl === undefined &&
    m.id === noticeId(m.day, m.time!);
}

export const noticeId = (day: string, time: string) => prefix + "notice-" + day.replace(/-/g,"") + "-" + time.replace(":","");
