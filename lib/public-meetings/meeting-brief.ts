import { publishedWording, topicLabels } from "./brief-wording";
import { costContext, meetingMoney } from "./meeting-money";
import { getPublicMeetingItems } from "./public-record-eligibility";
import { summarizeText } from "./shared";
import type { PublicMeetingItemRecord } from "./types";

type DocumentKind = PublicMeetingItemRecord["source_document_type"];
type Evidence = Pick<PublicMeetingItemRecord, "source_text" | "title" | "item_number" | "item_type"> & Partial<Pick<PublicMeetingItemRecord, "parser_status" | "policy_area">>;
type Links = { agendaUrl?: string | null; minutesUrl?: string | null; packetUrl?: string | null };

const entities: Record<string, string> = {
  nbsp: " ", "#xa0": " ", "#160": " ", amp: "&", quot: '"', ldquo: '"', rdquo: '"',
  apos: "'", rsquo: "'", lsquo: "'", "#39": "'", ndash: "–", mdash: "—",
};

export function cleanMeetingText(value: string) {
  return value.replace(/&([a-z0-9#]+);/gi, (original, name: string) => entities[name.toLowerCase()] ?? original)
    .replace(/[\u00ad\u200b]/g, "").replace(/\s+/g, " ").trim();
}

function removeLabel(value: string, number: string | null) {
  const label = number?.replace(/[.)]$/, "");
  if (label && value.slice(0, label.length).toLowerCase() === label.toLowerCase() &&
    /^[.)]?\s+/.test(value.slice(label.length))) value = value.slice(label.length).replace(/^[.)]?\s+/, "");
  return value.replace(/^(?:TMP-\d+|[A-Z]{2}-\d{4}-\d{3,5})\s+/i, "")
    .replace(/^for discussion only:\s*(?:discussion (?:regarding|on)\s+)?/i, "")
    .replace(/\s+[-–—]\s*for (?:discussion only|possible action)[. ]*$/i, "")
    .replace(/^(?:discussion\/)?\(?for possible action\)?\s*[:–-]?\s*/i, "")
    .replace(/^(?:presentation,?\s+)?(?:discussion|consideration)(?:,? (?:and |for )?possible action) (?:on|regarding|concerning|to|re:)\s+/i, "")
    .replace(/^consideration and possible approval of /i, "approve ")
    .replace(/^(?:(?:action item|appearance|donation|contract|resolution|grant|ordinance|budget) )?recommendation to\s+/i, "")
    .replace(/\s*\(for possible action\)(?:\s+end (?:of )?consent agenda\b.*)?\s*$/i, "")
    .replace(/\s+\([^()]{0,180}@[a-z0-9.-]+[^()]{0,100}\).*$/i, "")
    .replace(/\s+(?:click here for staff report|for possible action not available|end of consent agenda)\b.*$/i, "")
    .replace(/\s+\(["“][A-Za-z][\w' -]{0,44}["”]\)/g, "")
    .trim();
}

function shorten(text: string, limit: number) {
  if (text.length <= limit) return text;
  // Never split a number, a legal identifier or a word to meet a card limit.
  const prefix = text.slice(0, limit).replace(/\s+\S*$/, "").replace(/[,;: ]+$/, "");
  return prefix.length < limit ? prefix + "…" : "";
}

function sentence(text: string) {
  const value = text.trim().replace(/[,;:]$/, "");
  return /[.!?…]$/.test(value) ? value : value + ".";
}

function lowerArticle(text: string) {
  return text.replace(/^(?:The|An?|Approve|Adopt|Accept|Deny|Review|Discuss|Authorize|Consider|Purchase|Award|Amend|Appoint|Increase|Reduce|Extend|Renew|Reject)\b/, word => word.toLowerCase());
}

const action = /^(?:approve|adopt|accept|deny|authorize|purchase|award|amend|appoint|increase|reduce|extend|renew|reject|allocate|transfer|issue|direct|establish|rescind|repeal|ratify|sell|lease|fund)\b/i;
const procedural = /^(?:public comment|call to order|roll call|adjourn|pledge|invocation|consent (?:agenda|calendar)|approval of (?:the )?(?:minutes|agenda)|staff reports?|board (?:member )?reports?|items? (?:removed|pulled)|announcements|opening remarks|public participation|citizen comments?|disclosures|welcom(?:e|ing)|general business|action items?|new business|old business|report of the chair)\b/i;
const substantive = /\$\s*-?\d|\b(?:vot(?:er|ing)|elections?|ballots?|budget|contract|grants?|agreements?|zoning|rezone|ordinance|resolution|settlement|purchas\w*|appointments?|appoint|tax(?:es)?|fees?|lease|bonds?|water|sewer|construction|permits?|housing|school|students?|teachers?|policy|regulations?|project|public hearing|proposal|transportation|bus routes?|amendment|land use|rates?|funding|salar(?:y|ies)|appropriation|revenue|licenses?|subdivision|development)\b/i;
const multipleItems = /(?:^|\s)\d{1,2}\.([a-z]|\d{1,2})\.?\s+(?:for possible action|public hearing|discussion (?:and|of)|consideration|approve|adopt|authorize)\b/i;
const narrative = /\b(?:moved to|seconded (?:by|the)|motion (?:was |has )?(?:passed|carried|failed)|called the meeting to order)\b/i;

export function meetingDocumentKind(item: PublicMeetingItemRecord, links: Links = {}): DocumentKind {
  if (item.source_document_type) return item.source_document_type;
  if (!item.source_url) return;
  const matches = ([["agenda", links.agendaUrl], ["minutes", links.minutesUrl], ["board_packet", links.packetUrl]] as const)
    .filter(([, url]) => url === item.source_url);
  return matches.length === 1 ? matches[0][0] : undefined;
}

export function meetingCitation(item: Pick<PublicMeetingItemRecord, "source_page" | "source_url">) {
  try {
    const url = new URL(item.source_url ?? "");
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    const page = item.source_page;
    if (page && Number.isSafeInteger(page) && page > 0 && (!url.hash || /^#page=\d+$/i.test(url.hash))) url.hash = "page=" + page;
    return url.href;
  } catch { return null; }
}

// These are phrases from one item, never a computed cost or a tax estimate.
// Include the scope of each figure so annual and term amounts stay distinct.
export function moneyReferences(text: string) {
  const pattern = /(?:\b(?:total |aggregate )?(?:amount )?(?:not[- ]to[- ]exceed(?: amount of)?|up to|maximum of|estimated (?:cost of|at)|approximately|increase of|decrease of|savings of|match of|grant of|donation of|budget of|amount of|from|to)\s+)?-?\$\s*-?\d+(?:,\d+)*(?:\.\d+)?(?:\s+(?:thousand|million|billion)|[kmb]\b)?(?:\s+(?:per (?:fiscal year|year|month|day|hour|student|unit)|annually|monthly|(?:for|over|during) (?:a |the )?(?:term of (?:the )?)(?:agreement|contract|\d+ years?)|over \d+ years?))?/gi;
  return [...new Set([...text.matchAll(pattern)].map(match => {
    const amount = match[0];
    // Keep a short stated use when the item separates recurring charges
    // from a contract cap. Stop before the next amount or a new sentence.
    if (!/ per (?:fiscal year|year|month)| for the term of the (?:agreement|contract)/i.test(amount)) return amount;
    const rest = text.slice(match.index! + amount.length);
    const use = rest.match(/^ for [^$.;]{5,125}?(?=, (?:and |for a total |up to |\$)|[.;]|$)/i)?.[0];
    return use ? amount + use : amount;
  }))];
}

function residentQuestion(text: string) {
  if (/\b(?:cancel|reschedule)\b.+\bmeetings?\b/i.test(text)) return "When would the public have its next chance to speak to the board?";
  if (/\brecess (?:policy|regulation)\b/i.test(text)) return "How much recess would students get each day, and which grades would the rule cover?";
  if (/\bvoter registration|\belection management\b/i.test(text)) return "Who maintains the voter records, and what costs does each agency cover?";
  if (/\b(?:rezon\w*|zoning|land use|subdivision|easement)\b/i.test(text)) return "What could be built or changed here, and how would neighbors be affected?";
  if (/\b(?:rates?|fees?|taxes|tax)\b/i.test(text)) return "Who would pay, and how does the proposed amount compare with the current one?";
  if (/\bgrant\b/i.test(text)) return "Is a local match required, and who covers costs when the grant ends?";
  if (/\b(?:water|sewer|stormwater)\b/i.test(text)) return "Which homes or businesses would see service changes during the work?";
  if (/\b(?:contract|purchase|procurement|bids?)\b/i.test(text)) return "What is included in the price, and how was the vendor selected?";
  if (/\b(?:appointment|appoint)\b/i.test(text)) return "What authority comes with the position, and when does the term end?";
  if (/\b(?:school|student|teacher|classroom)s?\b/i.test(text)) return "Which schools and students would see a change, and when?";
  if (/\b(?:settlement|claim)\b/i.test(text)) return "What would the agreement resolve, and which fund would pay for it?";
  if (/\b(?:funds?|budget|appropriation|expenditures?)\b/i.test(text)) return "Which services would receive funding, and what would change from the current budget?";
  if (/\b(?:ordinance|regulation|policy|resolution)\b/i.test(text)) return "What would change under the proposed rules, and when would they take effect?";
  return null;
}

function plainSubject(value: string) {
  return value
    .replace(/^discussion (?:and presentation )?(?:on|regarding) /i, "")
    .replace(/^purchase authority for /i, "obtain permission to buy ")
    .replace(/^authorization to purchase /i, "buy ")
    .replace(/^authorization to /i, "")
    .replace(/^(?:the )?approval of /i, "approve ")
    .replace(/^a proposed contract with /i, "a contract with ")
    .replace(/^an interlocal agreement between /i, "an agreement between ")
    .replace(/^contract no\.\s*[\w-]+ (?:for|between) /i, (part) => /between/i.test(part) ? "a contract between " : "a contract for ")
    .replace(/\bfor the implementation of\b/gi, "to implement")
    .replace(/\bin the amount of\b/gi, "for")
    .replace(/\bnot[- ]to[- ]exceed(?: amount of)?\b/gi, "up to")
    .replace(/\s+for a total (?:amount )?up to\b/gi, " for up to")
    .replace(/\b(?:an? )?(?:amount )?up to\b/gi, "up to")
    .replace(/\bto effectuate\b/gi, "to carry out");
}

export type MeetingBrief = {
  category: string;
  headline: string;
  simplified: boolean;
  label: "Proposal" | "Discussion only" | "Agenda" | "Minutes" | "Packet" | "Meeting material";
  summary: string;
  detail: string | null;
  amounts: string[];
  amountRoles?: string[];
  costNote?: string | null;
  question: string | null;
  score: number;
};

export function meetingPassage(source: string) {
  const window = summarizeText(source, 1200);
  return cleanMeetingText(window.endsWith("...") ? shorten(window, window.length - 3) : window);
}

/** Extract a topic from one bounded passage. Never use a meeting-wide summary,
 * a vote result, a neighboring item or a guessed dollar total to fill a gap. */
export function describeMeetingItem(item: Evidence, kind?: DocumentKind): MeetingBrief | null {
  // The same evidence window is available on compact deployments and workers.
  // Older unsplit packets contain contracts, exhibits and prior minutes.
  // Only the bounded front agenda or a verified parse can supply a highlight.
  if (kind === "board_packet" && item.parser_status !== "source_excerpt" && item.parser_status !== "parsed") return null;
  if (item.item_type === "public_comment") return null;
  const passage = meetingPassage(item.source_text);
  const text = removeLabel(passage, item.item_number);
  const heading = removeLabel(cleanMeetingText(summarizeText(item.title, 280)), item.item_number);
  if (!text || !heading || item.item_type === "closed_session" || procedural.test(heading) || procedural.test(text)
    || /^(?:public hearings?(?: and action)?(?: items?)?|unclassified departments?|department reports?|public hearing: action items)[.:\s]*$/i.test(heading)
    || /\b(?:this period is for|unclassified department heads?|may be acted upon|audience members|will be heard at this time)\b/i.test(text)
    || /^(?:closed session|executive session|needs review|not available|page \d+|--|https?:|\W*$)/i.test(heading)
    || /@|https?:|\b(?:unsubscribe|from:|subject:|sent:|page \d+ of \d+|click here|skip to main content)\b/i.test(text)
    || multipleItems.test(text) || (kind !== "minutes" && narrative.test(text))
    || /(?:^|\s)(?:[0-9]+[.)]|[A-Z]\.\d+)\s+(?:for possible action|discussion and possible action|approve |authorize )/i.test(text)) return null;
  const minutes = kind === "minutes";
  const wording = publishedWording(passage, item.item_number, kind);
  // For agendas with a verified presenter column the parser removes that
  // column only in the heading. Do not reinsert those names into the proposal.
  const useHeading = /[-–—]\s*for (?:discussion only|possible action)\b/i.test(passage) &&
    !heading.includes("...") && !heading.includes("…") && heading.length > 25;
  const subject = minutes || useHeading ? heading : text;
  if (!wording && (subject.length < 13 || !(substantive.test(subject) || action.test(subject)) || !/[a-z]{3}/i.test(subject)
    || !/^[A-Z0-9(“"']/i.test(subject) || /^(?:and|but|or|we|I|he|she|that|so|have|because|they|it|this is|you)\s/i.test(subject))) return null;
  // The first sentence is the topic. Never split decimal amounts, initials,
  // company suffixes or identifiers such as "No. 345" at an internal period.
  const parts = subject.split(/(?<!\b(?:No|Inc|Co|Dr|St|Mr|Ms|Mrs|Jr|Ltd|v|vs|et|[A-Z])\.)(?<=[a-z0-9)]\.)\s+(?=[A-Z])/);
  const topic = minutes ? heading.split(/\s+(?:\(\d+:\d+:\d+\)|MOTION:|[–-] (?:Mr|Ms|Chair|Mayor)\b)/i)[0] : parts[0];
  if (!wording && (topic.length < 12 || narrative.test(topic) || /(?:\b(?:a|an|of|and|for|at|by|the|to|in|regarding|from|with)|[-:,])$/i.test(topic))) return null;
  const plain = minutes ? topic : plainSubject(topic);
  const explicitAction = (action.test(plain) || /^(?:buy|obtain permission)\b/i.test(plain)) && !minutes &&
    !/\b(?:discussion only|no action|information only|non-action)\b/i.test(passage);
  const discussion = (kind === "agenda" || kind === "board_packet") && /\b(?:for discussion only|for information only|no action will be taken)\b/i.test(passage);
  const proposal = !discussion && ((kind === "agenda" && explicitAction) ||
    (wording && (kind === "board_packet" || kind === "agenda") && /for possible action/i.test(passage)));
  const label = minutes ? "Minutes" : discussion ? "Discussion only" : proposal ? "Proposal" : kind === "agenda" ? "Agenda" : kind === "board_packet" ? "Packet" : "Meeting material";
  const prefix = minutes ? "The minutes cover " : proposal ? "The proposal is to " :
    discussion ? "For discussion — " : explicitAction ? "The item asks whether to " : kind === "agenda" ? "On the agenda — " : "The item covers ";
  let summary = sentence(shorten(prefix + lowerArticle(plain), 285));
  if (summary.endsWith("…")) {
    // Avoid a card ending halfway through the price or a subordinate clause.
    const clause = summary.match(/^(.{70,240}?),(?: (?:for (?:an? |up to |the |\$)|including |with |subject to |effective |located |resulting in ))/i);
    if (clause && !/\b(?:except|unless|excluding|conditional|only if|subject to)\b/i.test(plain)) summary = sentence(clause[1]);
  }
  const sharing = plain.match(/^an agreement between (.+?) and (.+?) concerning the management and cost sharing of (.+?)(?:,|$)/i);
  if (sharing && kind === "agenda") {
    summary = sentence(shorten(sharing[1].replace(/^the /, "The ") + " and " + sharing[2] +
      " would share the cost of managing " + sharing[3], 285));
  }
  const contract = plain.match(/^a contract with (.{2,90}?) to (implement .{5,120}?), (an? |including )(.{5,135}?)(?:, and related|, for the |, including |$)/i);
  if (contract && kind === "agenda" && plain.length > 260) {
    const purpose = contract[4].match(/^(.+?) (?:software|service|technology|management) (?:program |platform )?system$/i);
    const description = purpose ? " for " + purpose[1] : ", " + contract[3] + contract[4];
    summary = sentence(shorten("A proposed contract with " + contract[1] + " would " + contract[2] + description, 285));
  }
  const amounts = minutes ? [] : moneyReferences(text);
  const timing = text.match(/\beffective upon approval through [A-Z][a-z]+ \d{1,2}, 20\d\d\b/i)?.[0];
  const detail = !minutes ? (timing && !summary.includes(timing)
    ? "The proposed term would run from approval through " + timing.split(/through /i)[1] + "."
    : parts.slice(1).find(part => part.length >= 24 && part.length < 285 && /\b(?:purpose|provide|would|will|cost|fiscal|funding|grant|effective|deadline|residents|students|project|services|expected|fees|located)\b/i.test(part) && /[.!?]$/.test(part))) : null;
  if (amounts.length > 5) return null;
  if (minutes && /^(?:approve|review|appoint|authorize|award|consider|adopt|discuss)\b/i.test(topic)) {
    summary = sentence(shorten("Topic in the minutes — " + topic, 285));
  }
  const question = minutes ? null : residentQuestion(useHeading ? heading : text);
  const money = amounts.length ? meetingMoney(text) : [];
  const roles = amounts.length === money.length && money.every((r, i) => amounts[i].includes(r.amount))
    ? money.map(r => r.role) : undefined;
  return {
    label, ...(wording ? { category: wording.category, headline: wording.headline } : topicLabels(topic, item.policy_area)),
    simplified: !!wording,
    summary: wording?.explanation ?? summary,
    detail: wording ? null : detail ?? null,
    amounts, question: wording ? null : question,
    ...(amounts.length ? { amountRoles: roles, costNote: costContext(text) } : {}),
    score: Number(!!wording) + Number(!!question) + Number(!!amounts.length) * 2 + Number(proposal) + Number(/\b(?:voter|election|ballot|public hearing|housing|schools?|zoning|tax|fees?)\b/i.test(topic)) * 2,
  };
}

export function meetingItemSummaryFields(item: Evidence, kind: DocumentKind) {
  const brief = describeMeetingItem(item, kind);
  return {
    one_sentence_summary: brief?.summary ?? item.title,
    plain_english_explanation: brief ? [brief.summary, brief.detail].filter(Boolean).join(" ") : item.title,
    why_it_matters: brief?.question ?? "Check the source for the scope of this item and any recorded action.",
  };
}

export function meetingHighlights(items: PublicMeetingItemRecord[], links: Links = {}) {
  const seen = new Set<string>();
  const eligible = getPublicMeetingItems(items);
  const exact = new Set(eligible.filter(item => item.parser_status === "source_excerpt").map(item => item.source_url));
  return eligible.flatMap(item => {
    if (item.parser_status === "partially_parsed" && exact.has(item.source_url)) return [];
    if (!meetingCitation(item)) return [];
    const brief = describeMeetingItem(item, meetingDocumentKind(item, links));
    if (!brief || seen.has(brief.summary)) return [];
    seen.add(brief.summary);
    return [{ item, brief }];
  }).sort((a, b) => b.brief.score - a.brief.score);
}

// The same school agenda can be published by both the city and the district.
// Collapse only verbatim excerpts within one listing. Preserve every source,
// deep link, and separately parsed action. Minutes remain independent.
export function groupMeetingExcerpts(items: PublicMeetingItemRecord[], links: Links = {}) {
  const first = new Map<string, PublicMeetingItemRecord>();
  const copies = new Map<string, PublicMeetingItemRecord[]>();
  const topics = items.filter(item => {
    const kind = meetingDocumentKind(item, links);
    if (item.parser_status !== "source_excerpt" || !item.item_number || !item.source_text ||
      (kind !== "agenda" && kind !== "board_packet") || !meetingCitation(item)) return true;
    const key = JSON.stringify([item.meeting_id, item.item_number, cleanMeetingText(item.source_text)]);
    const prior = first.get(key);
    if (!prior) {
      first.set(key, item);
      return true;
    }
    copies.set(prior.id, [...(copies.get(prior.id) ?? []), item]);
    return false;
  });
  return { topics, copies };
}
