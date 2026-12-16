import assert from "node:assert/strict";
import { meetingMoney, costContext } from "../lib/public-meetings/meeting-money";
import { citySections, reviewedConsentPages, decisionTrails, matchCityItem, minutesAdoptions } from "./lib/carson-decisions";
import { groupProceedings, proceedingsWindow, type Proceedings } from "./lib/carson-proceedings";
import { withListingEvidence } from "../lib/events/carson-listings";
import type { PublicMeetingRecord as Meeting } from "../lib/public-meetings/types";

const scope: Proceedings = { body: "Board of Supervisors", pdfHash: "pdf", textHash: "text", documentId: "source",
  meetingId: "meeting", day: "2026-10-01", url: "https://example.gov/minutes", endPage: 1, filePages: 1, closingCheck: null, conflict: null };
// The local scan correction must fail closed for a new PDF, OCR revision,
// clipped heading or repeated occurrence, preserving amounts in every case.
const august = {...scope, day:"2026-08-06",
  pdfHash:"28e8ec0d5b74489297a23c487eb0377a69f6de2cf7b1114b1191e072c049f4d9",
  textHash:"b23dca2707ba3164fdc0a1cc5f5ad5afd16e31ce809419572dc06534928b080a",filePages:4,endPage:4};
const scan=["","| CONSENT AGENDA\nitems 9.a, 7\n9.b,",
  "\n9.¢ FOR POSSIBLE ACTION\nll.a FOR POSSIBLE ACTION\nMAYOR TO SIGN ANY\na\n",
  "\n12.a FOR POSSIBLE ACTION $22,552.98\n12.5 FOR POSSIBLE ACTION"];
const corrected=reviewedConsentPages({scope:august,pages:scan});
assert(corrected[3].includes("$22,552.98\n12.b FOR POSSIBLE ACTION"));
assert(scan[3].includes("12.5 FOR POSSIBLE ACTION"));
for (const change of [{pdfHash:"new"},{textHash:"new"},{day:"2026-08-07"},{body:"Board of Health"}] as const)
  assert.equal(reviewedConsentPages({scope:{...august,...change},pages:scan}),scan);
for (const last of ["",scan[3]+scan[3]]) {
  const altered=[...scan.slice(0,3),last];
  assert.equal(reviewedConsentPages({scope:august,pages:altered}),altered);
}
const header = "CARSON CITY BOARD OF SUPERVISORS Minutes of the October 1, 2026 Meeting Page 1\n";
const filler = "A regular meeting of the board was scheduled for this morning in the community center. The mayor called the meeting to order. The clerk noted the presence of a quorum. Public comment was opened and several neighbors spoke about the project and the schedule. The chair requested a report from the director on the proposed improvements and possible impact on residents.";
const close = "FOR POSSIBLE ACTION: TO ADJOURN The Mayor adjourned the meeting. The Minutes of the October 1, 2026, Carson City Board of Supervisors meeting are so approved.";
const page = [header, filler, close].join("\n");
const windowOf = (pages: string[], flags: number[] = []) => proceedingsWindow(pages, scope.day, [scope.body], flags);
assert.equal(windowOf([page, "Exhibit with another motion"], [2])?.endPage, 1);
assert(!windowOf([page], [1]));
assert(!windowOf([header + filler, "", page]));
assert(!windowOf([header + filler]));
assert(!windowOf([page.replace("October 1", "October 2")]));
assert(!proceedingsWindow([page], scope.day, ["School Board"], []));
assert.equal(windowOf([page.replace("2026, Carson", "2025, Carson")])?.conflict, "approval_date_conflict");
assert.equal(windowOf([page.replace("City Board of Supervisors", "City Board of Health")])?.conflict, "approval_body_conflict");
assert.equal(groupProceedings([scope.body, "Board of Health"], [scope]).issue, "missing_joint_body");
assert.equal(groupProceedings([scope.body], [scope, scope]).issue, "duplicate_body");
const title = "9.a FOR POSSIBLE ACTION: Discussion and possible action regarding neighborhood park repairs costing $25,000.";
const vote = "MOTION: Member Adams moved to approve the amendment as presented. The motion was seconded by Supervisor Baker and carried 4-1-0.\nRESULT: APPROVED (4-1-0)\nMOVER: Adams\nSECONDER: Baker";
const entry = title + "\n(9:19:00) – " + vote;
const match = (minutes: string, agenda = title, s = scope) => matchCityItem("9.a", agenda, citySections({ scope: s, pages: [minutes] }));
assert.equal(match(entry).motion?.tally, "4-1-0");
for (const changed of [
  entry.replace("carried 4", "carried 3"), entry.replaceAll("4-1", "5-1"),
  entry.replace("4-1-0", "1-4-0"), entry.replace("seconded", "not seconded"),
  entry.replace("APPROVED", "FAILED"), entry.replace("approve", "approve for $50,000"),
  entry.replace("repairs", "design"), entry.replace("$25,000", "$250.00"), entry.replace("costing", "not costing"),
  entry.replace("25,000.", "25,000. Subject to a second vote."), entry + "\n" + entry,
  entry.replace("MOTION:", "9.b FOR POSSIBLE ACTION: Other project\nMOTION:"), entry + "\n" + vote,
  entry.replace("MOTION:", "MOTON:"), entry.replace("APPROVED", "NOT APPROVED"),
]) assert(!match(changed).motion, changed);
assert(!match(entry, title, { ...scope, conflict: "approval_date_conflict" }).motion);
assert(!citySections({ scope: { ...scope, filePages: 2 }, pages: [page, entry] }).length);
const consent = "CONSENT AGENDA\n" + vote.replace("the amendment as presented", "the Consent Agenda consisting of items 8.a, 9.a, and 9.b, as presented") + "\n" + title + "\n" + title.replace("9.a", "9.b") + "\nEND OF CONSENT AGENDA";
const set = citySections({ scope, pages: [consent] });
assert.equal(set[0].motion?.type, "consent");
assert.equal(set[0].motion?.key, set[1].motion?.key);
assert(match(consent.replace("MOTION:", "MOTON:")).motion);
assert(!match(consent.replace("MOTION:", "MOTON:").replace("SECONDER", "MISSING")).motion);
assert.equal(match(consent.replace(", 9.a,", ",")).reason, "Consent list omits this item");
assert(!match(consent.replace("9.a,", "except 9.a,")).motion);
assert(!match(consent.replace("9.a,", "9.a deferred,")).motion);
const all = consent.replace(" consisting of items 8.a, 9.a, and 9.b, as", ", all as");
assert(!match(all).motion);
const pulled = all.replace("MOTION:", "The Board wished to pull. When none were forthcoming, she entertained a motion. MOTION:");
assert(match(pulled).motion);
assert(!match(pulled.replace("MOTION:", "A member pulled 9.a. MOTION:")).motion);
const adoption = "6. FOR POSSIBLE ACTION: APPROVAL OF MINUTES\n6.a September 3, 2026\n(8:17:25) " +
  vote.replace("the amendment", "the minutes of the September 3, 2026, Carson City Board of Supervisors meeting");
const earlier = { ...scope, day: "2026-09-03", documentId: "previous" };
assert.equal(minutesAdoptions({ scope, pages: [adoption] }, [earlier])[0].priorId, earlier.documentId);
assert.equal(minutesAdoptions({ scope, pages: [adoption] }, [{ ...earlier, body: "Board of Health" }]).length, 0);
const row = { day: scope.day, id: "a", body: scope.body, text: "", motion: { ...match(entry).motion!, action: "introduce on first reading Bill No. 12" } };
const final = { ...row, day: "2026-11-01", id: "b", motion: { ...row.motion, action: "adopt on second reading Bill No. 12" } };
assert.deepEqual(decisionTrails([final, row])[0].ids, ["a","b"]);
assert.deepEqual(decisionTrails([row, final, { ...row, id: "c" }]), []);
assert.deepEqual(decisionTrails([row, { ...final, day: "2026-09-01" }]), []);
const money = "An increase of $579,993, resulting in a new total not-to-exceed contract amount of $3,177,308.";
assert.deepEqual(meetingMoney(money).map(x => x.role), ["Proposed increase","Revised ceiling"]);
assert.match(costContext(money)!, /includes the proposed increase/);
assert.doesNotMatch(costContext("An increase of $100. A separate new not-to-exceed amount of $600.") ?? "", /includes/);
assert.deepEqual(meetingMoney("$1.25 million, -$30, $-500.03 and $3K").map(x => x.cents), ["125000000","-3000","-50003","300000"]);
for (const invalid of ["$1,23", "$90.009", "$7.5.2", "$40O", "-$-5"]) assert.equal(meetingMoney(invalid)[0].cents, null);
assert.deepEqual(meetingMoney("hourly rate not to exceed $650, up to $100,000").map(x => x.role), ["Rate limit","Ceiling"]);
const original = { id: "x", source_urls: ["original"] } as Meeting;
const published = { ...original, minutes_documents: [{ body: "Test", url: "original", approvalConflict: false }] };
assert.equal(withListingEvidence([{ ...original, source_urls: ["replacement"] }], [published])[0].minutes_documents, undefined);
console.log("Passed minutes boundaries, consent, tallies, adoption, decision stages, dollar roles and stale link checks.");
