import assert from "node:assert/strict";
import { distinctBrowseListings, linkCarsonListings, withListingEvidence } from "@/lib/events/carson-listings";
import { carsonListingMatches } from "@/lib/public-meetings/carson-listings";
import { observedSchoolNotices } from "@/lib/public-meetings/nevada-agency-sources";
import type { PublicMeetingRecord as Meeting, PublicMeetingSourceSeed } from "@/lib/public-meetings/types";
import type { CivicEvent } from "@/lib/events/types";
import current from "../data/seed/carson-school-calendar-observations.json";

// Freeze the historical fixture so a later refresh cannot change the six
// expected dates, their offsets or the time at which they became observable.
const observation={
  source:"https://www.carsoncityschools.com/our-district/school-board",
  observedOn:"2026-12-13",section:"Upcoming Board Meetings",title:"School Board Meeting",
  location:"Carson City Community Center, 851 E. William St., Carson City, NV 89701",
  starts:["2027-01-12T18:00:00-08:00","2027-01-26T18:00:00-08:00","2027-02-09T18:00:00-08:00",
    "2027-02-23T18:00:00-08:00","2027-03-09T18:00:00-08:00","2027-03-23T18:00:00-07:00"],
};

const seed = { id: "carson-city-school-district", name: "Carson City School District Board of Trustees",
  meetingIndexUrl: observation.source } as PublicMeetingSourceSeed;
const now = new Date("2026-12-14T02:00:00Z");
const asOf=new Date(current.observedOn+"T12:00:00Z");
assert.ok(Number.isFinite(asOf.getTime()));
assert.ok(current.starts.length>0);
assert.equal(observedSchoolNotices(seed,current,new Set(),asOf).length,current.starts.filter(t=>t.slice(0,10)>=current.observedOn).length);
assert.equal(observedSchoolNotices(seed,current,new Set(),new Date(asOf.getTime()-86400000)).length,0);
assert.equal(observedSchoolNotices(seed,{...observation,observedOn:"2026-12-14"},new Set(),now).length,0);
const observed = observedSchoolNotices(seed, observation, new Set(), now);
assert.equal(observed.length, 6);
assert.equal(observed[0].meetingDate, "2027-03-24T01:00:00.000Z");
assert.equal(observed[1].meetingDate, "2027-03-10T02:00:00.000Z");
assert.equal(observedSchoolNotices(seed, observation, new Set(["2027-01-12"]), now).length, 5);
assert.equal(observedSchoolNotices(seed, { ...observation, starts: ["2027-03-23T18:00:00-08:00"] }, new Set(), now).length, 0);
assert.equal(observedSchoolNotices(seed, observation, new Set(), new Date("2028-01-01")).length, 0);
const prefix = "body-carson-city-board-of-supervisors-";
const agenda = "https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=123";
const school = { id: "district", public_body_id: "body-carson-city-school-district-carson-city-school-district-board-of-trustees",
  title: "Carson City School District", meeting_date: "2026-11-11T02:00:00.000Z", meeting_time_known: true,
  packet_url: "https://drive.google.com/uc?export=download&id=abc", minutes_url: "minutes", source_urls: [observation.source] } as Meeting;
const city = { id: "city", public_body_id: prefix + "carson-city-school-board", title: "Carson City School Board",
  meeting_date: "2026-11-10T23:00:00.000Z", meeting_time_known: true, agenda_url: agenda, video_url: "video" } as Meeting;
const original = [school, city];
const pages = ["CARSON CITY SCHOOL DISTRICT Tuesday, November 10, 2026 SCHOOL BOARD MEETING CALL BOARD WORKSHOP TO ORDER – 3:00 P.M. CALL BOARD MEETING TO ORDER – 6:00 P.M.", "2. Agenda 3. Adjournment"];
const proof = (m: Meeting) => ({ hash: m.id, pages });
const match = (rows: Meeting[], read: (m: Meeting) => ReturnType<typeof proof> | null = proof) =>
  carsonListingMatches(rows, new Set([school.id]), read);
const results = match(original);
assert.equal(results.get(city.id)?.primaryId, school.id);
assert.equal(results.get(city.id)?.noticeStart, city.meeting_date);
assert.equal(match(original, m => m === city ? null : proof(m)).size, 0);
assert.equal(match(original, m => m === city ? { hash: m.id, pages: [pages[0], "Different. Adjournment"] } : proof(m)).size, 0);
assert.equal(match([city, { ...school, meeting_status: "cancelled" }]).size, 0);
assert.equal(match([city, { ...school, meeting_date: "2026-11-11T03:00:00.000Z" }]).size, 0);
assert.equal(match([...original, { ...city, id: "third" }]).size, 0);
const runtime = [school, { ...city, listing_match: results.get(city.id) }];
const annotated = withListingEvidence(original, runtime);
assert(annotated[1].listing_match);
assert(!withListingEvidence([{ ...school, packet_url: "changed" }, city], runtime)[1].listing_match);
const events = original.map(m => ({ id: m.id, startsAt: m.meeting_date, status: "completed", agendaUrl: m.agenda_url,
  videoUrl: m.video_url, minutesUrl: m.minutes_url, packetUrl: m.packet_url } as CivicEvent));
const linked = linkCarsonListings(events, annotated);
assert.equal(linked.length, 2);
assert.equal(linked[0].videoUrl, city.video_url);
assert.equal(linked[0].agendaUrl, city.agenda_url);
assert.equal(linked[0].minutesUrl, school.minutes_url);
assert.equal(linked[0].packetUrl, school.packet_url);
assert.equal(linked[0].startsAt, city.meeting_date);
assert.equal(distinctBrowseListings(linked).length, 1);
assert.equal(distinctBrowseListings(linked.slice(1))[0].id, city.id);
assert.equal(events[0].companionRecordId, undefined);

const main = { ...city, public_body_id: prefix + "board-of-supervisors", title: "Board of Supervisors - Regular meeting",
  meeting_type: "Regular meeting", packet_url: "packet", agenda_url: agenda.replace("clip_id", "event_id") };
const calendar = { ...main, id: "meeting-city-calendar-12", title: "Board of Supervisors", agenda_url: null, video_url: null,
  packet_url: null, source_urls: ["https://www.carsoncity.gov/Home/Components/Calendar/Event/12/14"] };
const notice = (m: Meeting) => ({ hash: m.id, pages: ["CARSON CITY CONSOLIDATED MUNICIPALITY NOTICE OF THE MEETING OF THE BOARD OF SUPERVISORS Day: Tuesday Date: November 10, 2026 Time: Beginning at 3:00 pm Location: city. Adjournment"] });
assert.equal(match([main, calendar], notice).get(calendar.id)?.kind, "city_calendar");
assert.equal(match([main, { ...calendar, meeting_date: school.meeting_date }], notice).size, 0);
assert.equal(match([main, { ...calendar, source_urls: [] }], notice).size, 0);
const first = { ...main, agenda_url: agenda, minutes_url: "approved" };
const second = { ...main, id: "part2", agenda_url: agenda + "4", video_url: "second" };
assert.equal(match([first, second], notice).get(second.id)?.kind, "recordings");
assert.equal(match([first, { ...second, packet_url: "other" }], notice).size, 0);
assert.equal(match([first, { ...second, minutes_url: "different" }], notice).size, 0);
console.log("Carson calendar dates, bulletin matches, recording pairs and direct event routes passed.");
