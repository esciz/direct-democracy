import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { changeCollection, readCollection } from "@/lib/participation/storage";
import { isTopic, type SourceTopic } from "./source-topics";

type Document = { reference: string; url: string; note: string };
type Decision = { at: string; reviewer: string } & (
  | { status: "published"; finding: Document }
  | { status: "dismissed" | "withdrawn" }
);
export type Suggestion = {
  id: string; submitted: string; original: Document; decision?: Decision;
  withdrawn?: Decision;
};
type Inbox = {
  items: Suggestion[];
  throttle?: { day: string; salt: string; events: { at: number; key: string }[] };
};
export const emptyInbox = (): Inbox => ({ items: [] });
export class IntakeError extends Error {}
function key(topic: SourceTopic) {
  if (!isTopic(topic)) throw new IntakeError("topic");
  return "record-sources-v1-" + topic;
}

// A link is a lead, never a fetch instruction. No preview, crawler or import
// runs on submitted URLs. Only a reviewer-supplied source can become public.
export function publicDocumentUrl(raw: string) {
  if (raw.length > 1500 || !/^https:\/\//i.test(raw) || /[\s\\\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname;
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        isIP(host) || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ||
        /\.(?:localhost|local|internal|invalid|test|onion|lan|home|arpa)$/.test(host) ||
        [...url.searchParams.keys()].some(k=>/^(?:access_token|token|password|signature|x-amz-signature|sig|api_key|session)$/i.test(k))) return null;
    return url.href.length <= 1500 ? url.href : null;
  } catch { return null; }
}
function field(form: FormData, name: string) {
  const all = form.getAll(name);
  return all.length === 1 && typeof all[0] === "string" ? all[0].trim() : "";
}
function text(value: string, max: number, min: number, code: string) {
  const compact = value.replace(/\s+/g," ");
  if (compact.length < min || compact.length > max ||
      /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(compact)) throw new IntakeError(code);
  return compact;
}
function documentFrom(form: FormData): Document {
  const reference = text(field(form,"reference"),140,2,"reference");
  const url = publicDocumentUrl(field(form,"url"));
  if (!url) throw new IntakeError("url");
  return { reference, url, note: text(field(form,"note"),600,10,"note") };
}
export function readSuggestion(form: FormData) {
  const topic = field(form, "topic");
  if (!isTopic(topic) || form.getAll("website").some(v=>v!=="")) throw new IntakeError("topic");
  return { topic, original: documentFrom(form) };
}

export function addSuggestion(inbox: Inbox, input: ReturnType<typeof readSuggestion>, network: string, now = Date.now()) {
  const submitted = new Date(now).toISOString();
  const day = submitted.slice(0,10);
  const window = inbox.throttle?.day === day ? inbox.throttle :
    { day, salt: randomBytes(32).toString("hex"), events: [] };
  window.events = window.events.filter(event => event.at > now-3_600_000);
  const key = createHmac("sha256",window.salt).update(isIP(network) ? network : "unknown").digest("hex");
  if (window.events.length >= 60 || window.events.filter(e=>e.key===key).length >= 8) throw new IntakeError("limit");
  window.events.push({at:now,key});
  inbox.throttle = window;
  const { original } = input;
  // Identical pending reports get the same acknowledgment without disclosing
  // a private case ID or losing a different explanation on the same page.
  const duplicate = inbox.items.some(item=> !item.decision &&
    item.original.url===original.url && item.original.reference.toLowerCase()===original.reference.toLowerCase() &&
    item.original.note===original.note);
  if (!duplicate) inbox.items.push({id:randomUUID(),submitted,original});
}
export function submitSource(input: ReturnType<typeof readSuggestion>, network: string) {
  return changeCollection(key(input.topic),emptyInbox,inbox=>addSuggestion(inbox,input,network));
}

export function decide(inbox: Inbox, form: FormData, reviewer: string) {
  const item = inbox.items.find(r=>r.id===field(form,"id"));
  if (!item || !reviewer) throw new IntakeError("missing");
  const status = field(form,"status");
  const stamp = { at:new Date().toISOString(), reviewer };
  if (status==="withdrawn" && item.decision?.status==="published" && !item.withdrawn) {
    item.withdrawn={...stamp,status};
  } else if (item.decision) {
    throw new IntakeError("stale");
  } else if (status==="published" && field(form,"verified")==="yes") {
    item.decision={...stamp,status,finding:documentFrom(form)};
  } else if (status==="dismissed") {
    item.decision={...stamp,status};
  } else throw new IntakeError("invalid");
}
export function reviewSource(topic: SourceTopic, form: FormData, reviewer: string) {
  return changeCollection(key(topic),emptyInbox,inbox=>decide(inbox,form,reviewer));
}
export async function privateSuggestions(topic: SourceTopic) {
  const data = await readCollection(key(topic),emptyInbox);
  return data.items;
}
export function projectFindings(items: Suggestion[]) {
  return items.flatMap(item=>{
    const decision = item.decision;
    if (item.withdrawn || decision?.status !== "published") return [];
    const {reference,url,note} = decision.finding;
    if (!url || publicDocumentUrl(url)!==url) return [];
    return [{reference,url,note,date:decision.at.slice(0,10)}];
  }).reverse();
}
export async function publicFindings(topic: SourceTopic) {
  return projectFindings(await privateSuggestions(topic));
}
