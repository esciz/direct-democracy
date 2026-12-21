import assert from "node:assert/strict";
import { projectMeetings } from "../lib/ai/meeting-index";
import { matchNewsAgendas, newsAgendas } from "../lib/news/news-agendas";
import { carsonCenter } from "../lib/news/featured";

const now = Date.parse("2026-12-21T03:30:00Z"); // Dec 20 in Nevada.
const article = { ...carsonCenter, category: "Development" };
const source = "https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=9999";
const city = { id: "city", name: "Board of Supervisors", jurisdiction: "Carson City, NV",
  level: "city", active: true, seed_source_id: "carson-city-board-of-supervisors" };
const meeting = { id: "meeting-registered", public_body_id: city.id, governing_body: city.name,
  title: city.name, jurisdiction: city.jurisdiction, meeting_date: "2026-12-20", ingestion_status: "parsed",
  agenda_url: source, review_status: "approved" };
const topic = { id: "item", meeting_id: meeting.id, title: "For Possible Action: Consider eBay’s data center proposal",
  item_number: "6.a", source_page: 3, source_url: source, source_document_type: "agenda",
  parser_status: "parsed", confidence_score: 0.95, source_text: "PRIVATE" };
function rows(event = {}, item = {}) {
  return projectMeetings({ events: [{ ...meeting, ...event }], bodies: [city], actions: [], votes: [],
    items: [{ ...topic, ...item }] }).calendar;
}
const history = rows({ meeting_date: "2026-12-19" });
const current = rows();
const moved = rows({ meeting_status: "rescheduled", meeting_date: "2027-01-06", id: "meeting-moved",
  agenda_url: source + "1" }, { meeting_id: "meeting-moved", source_url: source + "1" });
const links = matchNewsAgendas([article], [...moved, ...history, ...current, ...current], now).get(article.sourceUrl)!;
assert.deepEqual(links.map(e => e.date), ["2026-12-20", "2027-01-06"]);
assert.deepEqual(links[0], { kind: "agenda", date: "2026-12-20", href: "/events/meeting-registered",
  sourceUrl: source, title: topic.title, detail: "Board of Supervisors · Item 6.a · Page 3 · Listed for consideration" });
assert.match(links[1].detail, /Rescheduled/);
assert.doesNotMatch(JSON.stringify(links), /PRIVATE|approved|paid/i);
assert.equal(matchNewsAgendas([article], current, Date.parse("2026-12-21T08:00:00Z")).size, 0);
assert.equal(matchNewsAgendas([article], current, Date.parse(article.publishedAt) - 1).size, 0);
assert.throws(() => matchNewsAgendas([article], [], now), /agenda_index_unavailable/);

for (const blocked of [
  rows({ meeting_status: "cancelled" }), rows({ title: "Meeting postponed" }), rows({ private: true }),
  rows({ review_status: "pending" }), rows({ ingestion_status: "failed" }), rows({ agenda_url: null }),
  rows({ agenda_url: "https://invalid.test/agenda.pdf" }, { source_url: "https://invalid.test/agenda.pdf" }),
  rows({}, { source_url: source + "1" }), rows({}, { private: true }), rows({}, { item_type: "closed_session" }),
  rows({}, { confidence_score: 0.4 }), rows({}, { source_document_type: "minutes" }),
  rows({}, { parser_status: "needs_review" }), rows({}, { item_type: "public_comment" }),
  rows({ title: topic.title }, { title: "For possible action on road work" }),
  ...["Consider a data center near US 50 East", "Consider a data center at 8013 US 50 East for Ellis Partners",
    "Consider a special permit for eBay", "For possible action on a data center for FreeBay",
    "Approve minutes for the eBay data center meeting", "Presentation on eBay data center",
    "Withdrawn — Consider eBay data center", "No action on eBay data center public hearing",
    "Public comment on eBay data center hearing", "Consider eBay data center \u202Ehidden",
    "For possible action regarding the eBay data center, someone@example.org"].map(title => rows({}, { title })),
]) assert.equal(matchNewsAgendas([article], [...history, ...blocked], now).size, 0);

const otherTown = { ...article, sourceUrl: "https://example.org/other", communityId: "reno" };
const caseNews = { ...article, sourceUrl: "https://example.org/case", title: "Carson City to weigh LU-2027-0147" };
const housing = { ...article, sourceUrl: "https://example.org/housing", title: "Housing proposed at Silver Ridge Apartments" };
const general = { ...article, sourceUrl: "https://example.org/general", title: "Public hearing for Carson City Apartments" };
const contract = { ...article, sourceUrl: "https://example.org/contract", title: "New bid for Carson City contract #25300362" };
const contractAgenda = rows({}, { title: "For possible action on Contract No. 25300362" });
assert.equal(matchNewsAgendas([contract], contractAgenda, now).get(contract.sourceUrl)?.length, 1);
for (const title of ["Consider Ordinance No. 25300362", "Consider Contract No. 25300362-01", "Approve $25300362"]) {
  assert.equal(matchNewsAgendas([contract], rows({}, { title }), now).size, 0);
}
const batch = [article, otherTown, caseNews, housing, general];
const related = matchNewsAgendas(batch, [
  ...current, ...rows({}, { title: "Public hearing on LU-2027-0147" }),
  ...rows({}, { title: "Consider development agreement for Silver Ridge Apartments" }),
  ...rows({}, { title: "Consider Carson City Apartments" }),
], now);
assert.deepEqual([...related.keys()], [article.sourceUrl, caseNews.sourceUrl, housing.sourceUrl]);
assert.equal(matchNewsAgendas(batch, rows({}, { title: "Consider Silver Ridge Street rezoning LU-2027-01472" }), now).size, 0);
assert.equal(matchNewsAgendas(batch, current.map(row => ({ ...row, jurisdiction: "Carson City School District, NV" })), now).size, 0);
assert.equal(matchNewsAgendas(batch, current.map(row => ({ ...row, jurisdiction: "Reno, NV" })), now).size, 0);

const washoeBody = { id: "county", name: "Washoe County Planning Commission", jurisdiction: "Washoe County, NV",
  level: "county", active: true, seed_source_id: "washoe-county-commission" };
const washoeUrl = "https://washoe-nv.legistar.com/View.ashx?M=A&ID=1405669&GUID=B4DC65F3-2BDB-49AF-9C16-B35E042FA729";
const county = { ...article, communityId: "washoe-county", sourceUrl: "https://example.org/zone",
  title: "Zoning questions in Washoe County", excerpt: "The proposed change concerns case WRZA26-0004." };
function countyMeeting(title: string) {
  return projectMeetings({
    events: [{...meeting, public_body_id: "county", jurisdiction: washoeBody.jurisdiction, title: washoeBody.name,
      governing_body: washoeBody.name, agenda_url: washoeUrl}],
    items: [{...topic, source_url: washoeUrl, title}], bodies: [washoeBody], actions: [], votes: [],
  }).calendar;
}
const zone = countyMeeting("Public Hearing: Master Plan Amendment Case Number WMPA26-0003 and Regulatory Zone Amendment Case Number WRZA26-0004");
const zoneLinks = matchNewsAgendas([county], zone, now).get(county.sourceUrl)!;
assert.equal(zoneLinks.length, 1);
assert.equal(zoneLinks[0].sourceUrl, washoeUrl);
assert.equal(zoneLinks[0].kind, "agenda");
for (const code of ["WMPA26-0003", "H26-0003VARI"]) {
  const caseStory = {...county,title:"County considers "+code,excerpt:undefined};
  assert.equal(matchNewsAgendas([caseStory],countyMeeting("Public hearing on "+code),now).size,1);
}
for (const text of ["Public hearing on WRZA26-00041", "Public hearing on WRZA26-0004-B", "Public hearing on WMPA26-0004",
    "Public hearing on 26-0004","No action on WRZA26-0004","Discussion only on WRZA26-0004"])
  assert.equal(matchNewsAgendas([county],countyMeeting(text),now).size,0);
for (const id of ["reno","sparks","carson-city"]) assert.equal(matchNewsAgendas([{...county,communityId:id}],zone,now).size,0);
assert.equal(matchNewsAgendas([county],rows({}, {title: "Public hearing on WRZA26-0004"}),now).size,0);

async function runtime() {
  const results = await newsAgendas([article], now);
  assert((results.get(article.sourceUrl) ?? []).every(e => e.date! >= "2026-12-20" && e.sourceUrl.startsWith("https://")));
  console.log("Agenda source, scope, item identity, local day, review, withdrawal and runtime checks passed.");
}
void runtime();
