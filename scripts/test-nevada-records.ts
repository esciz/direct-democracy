import assert from "node:assert/strict";
import "./test-timelines";
import { createHash } from "node:crypto";
import contributorReview from "../data/seed/nevada-contributor-notes.json";
import plateau from "../data/seed/carson-plateau-review.json";
import roleReview from "../data/seed/nevada-company-roles.json";
import indexReview from "../data/seed/nevada-filing-review.json";
import activity from "../data/seed/nevada-activity-watch.json";
import references from "../data/seed/nevada-meeting-references.json";
import grantReview from "../data/seed/carson-grant-review.json";
import watch from "../data/seed/carson-minutes-watch.json";
import summaries from "../data/seed/washoe-county-summaries.json";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { releaseArtifactAllowed, workerArtifactAllowed } from "../lib/dataops/artifact-policy";
import { paymentSeries } from "../lib/financials/register-series";
import { annualSpending, paymentRegister } from "../lib/financials/annual-spending";
import { compare, readRuntime, records, seedDigest, sum, type Runtime } from "../lib/financials/nevada-records";

import { reviewedFilings } from "../lib/financials/reviewed-filings";
import businessRecords from "../data/seed/nevada-business-evidence.json";
import city from "../data/seed/carson-draft-minutes.json";
import evidence from "../data/seed/nevada-records-coverage.json";

import { laterVendorEvidence } from "../lib/financials/carson-vendors";
import { reconcileCity } from "../lib/financials/carson-reconciliation";

const file = "data/generated/nevada-financial-records-runtime.json";
const [calendarOnly] = evidence.meetings.filter(m => m.date === references.washoe.date);
assert.equal(calendarOnly.date, "2026-04-29");
assert.equal(calendarOnly.status, "No documents");
assert.equal(calendarOnly.statements, null);
assert.ok(!calendarOnly.published && !calendarOnly.agenda && !calendarOnly.recording);
assert.ok(!records.votes.some(v => v.day === calendarOnly.date));
assert.equal(new URL(references.washoe.calendar).searchParams.get("ID"), "1409706");
for (const doc of Object.values(references.washoe.documents)) {
  assert.match(doc.url, /^https:\/\/www\.washoecounty\.gov\/treas\/.+\.(docx|pdf)$/);
  assert.match(doc.sha256, /^[a-f0-9]{64}$/);
}
assert.equal(references.carson.length, 10);
assert.equal(new Set(references.carson.map(r => r.clip + "-" + r.item)).size, 10);
for (const point of references.carson) {
  assert.ok(watch.pending.some(r => r.clip === point.clip));
  assert.ok(Number.isInteger(point.start) && point.start > 0);
}
assert.deepEqual(references.carson.filter(r => r.clip === 2882).map(r => [r.item, r.start]),
  [["25.a", 12301], ["26.a", 12479], ["30.a", 12564]]);
assert.ok(workerArtifactAllowed(file) && releaseArtifactAllowed(file));
const workflow = readFileSync(".github/workflows/civic-data-production.yml", "utf8");
const commands = ["dataops:checkpoint:restore", "dataops:runtime:compact", "python3 -B scripts/records/refresh.py",
  "scripts/test-nevada-records.ts --runtime", "npm run dataops:checkpoint\n", "dataops:release:prepare"];
assert.ok(workflow.includes("npm run dataops:release:verify && node --import tsx scripts/records/verify-live.ts"));
let previous = -1;
for (const command of commands) {
  const at = workflow.indexOf(command);
  assert.ok(at > previous, "Missing or out-of-order stage " + command);
  previous = at;
}
assert.equal(new Set(records.reports.map(r => r.url)).size, records.reports.length);
assert.equal(records.reports.length, 70);
assert.equal(records.indexes.length, 11);
assert.equal(evidence.asOf, records.asOf);
assert.deepEqual(businessRecords.map(r => r.key).sort(),
  ["circus", "insulation", "mcwhinney", "mei", "merlion", "nextera", "nugget", "steffen", "tamarack", "tripartners"]);
assert.equal(new Set(businessRecords.map(r => r.name)).size, businessRecords.length);
const otherPrimary = new Map([
  ["mcwhinney", "https://cilovelandco.civicweb.net/document/480845/#page=6"],
  ["tripartners", "https://www.epa.gov/system/files/documents/2025-05/cwa-09-2025-0059-nv-tri-partners-damonte-ranch-commerce-center-cafo-2025-05-14.pdf#page=9"],
  ["nextera", "https://www.ndic.nd.gov/sites/www/files/documents/Clean-Sustainable-Energy-Authority/Grant-Rounds--Final-Reports/Proposals/Grant-Rounds-9-1/C-5-B-Spiritwood-Fertilizer-Project.pdf#page=3"],
  ["steffen", "https://hutchlegal.com/wp-content/uploads/2025/06/26-HUT-Bio-JOHN-STEFFEN.pdf#page=1"],
]);
for (const r of businessRecords) {
  assert.ok(records.gifts.some(g => g.name === r.name));
  assert.match(r.key, /^[a-z]+$/);
  assert.match(r.sha256, /^[a-f0-9]{64}$/);
  if (otherPrimary.has(r.key)) assert.equal(r.url, otherPrimary.get(r.key));
  else assert.match(r.url, /^https:\/\/www\.(gaming\.nv\.gov|nvcontractorsboard\.com)\/[^?#]+\.pdf#page=\d+$/);
  if (r.key === "tamarack") {
    assert.deepEqual(r.sources.map(s => s.url), [
      r.url.replace("#page=8", "#page=6"),
      "https://www.gaming.nv.gov/siteassets/content/about/agenda-disposition/prior-years/history-disposition-13322.pdf#page=6",
    ]);
  } else {
    for (const other of r.sources) assert.match(other.url, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\//);
  }
}
assert.doesNotMatch(JSON.stringify(businessRecords), /@|\.local\/|file:\/\/|needs_human_review|"address"/i);
assert.equal(new Set(evidence.profiles.map(p => p.id)).size, 21);
assert.deepEqual(new Set(evidence.profiles.map(p => p.candidate)), new Set(records.reports.map(r => r.candidate)));
const linked = evidence.profiles.flatMap(p => {
  const candidate = { name: p.ballotName, id: p.id, jurisdictionName: "Washoe County, Nevada",
    importedCandidate: { electionDate: "2026-06-09", officeTitle: p.office } };
  const link = reviewedFilings(candidate)!;
  assert.ok(link && link.name === p.candidate);
  assert.equal(reviewedFilings({ ...candidate, jurisdictionName: "Another county" }), null);
  assert.equal(reviewedFilings({ ...candidate, name: p.ballotName + " Jr" }), null);
  assert.equal(reviewedFilings({ ...candidate, id: "another" }), null);
  assert.equal(reviewedFilings({ ...candidate, importedCandidate: { ...candidate.importedCandidate, officeTitle: "Another office" } }), null);
  assert.equal(reviewedFilings({ ...candidate, importedCandidate: { ...candidate.importedCandidate, electionDate: "2024-11-05" } }), null);
  return link.quarters.flatMap(q => q.form ? [q.form] : []);
});
assert.equal(linked.length, 61);
assert.equal(new Set(linked.map(r => r.url)).size, 61);
assert.equal(linked.filter(r => r.scope === "Unspecified").length, 14);
assert.equal(linked.filter(r => r.scope === "Other office").length, 0);
assert.equal(evidence.schedules.length, records.reports.length);
assert.equal(evidence.meetings.filter(m => m.published).length, 27);
assert.equal(evidence.meetings.filter(m => m.statements === null).length, 3);
assert.equal(evidence.meetings.reduce((a,m) => a + (m.statements || 0), 0), 263);
assert.equal(evidence.agenda.length, 89);
assert.equal(evidence.agenda.filter(a => a.event).length, 80);
assert.equal(evidence.votes.flatMap(v => v.references).length, 15);
for (const vote of records.votes) {
  const rows = evidence.votes.filter(v => v.event === vote.event && v.day === vote.day);
  assert.equal(rows.length, 1);
  assert.equal(!!vote.minutesTally, !!rows[0].references.length);
  assert.equal(rows[0].panel, "https://washoe-nv.granicus.com/MetaViewer.php?meta_id=" + vote.event);
}
assert.equal(evidence.proceedings.length, 9);
assert.equal(evidence.proceedings.filter(p => p.later).length, 4);
for (const p of evidence.proceedings) {
  const original = evidence.agenda.filter(f => f.file === p.file && f.day === p.day);
  assert.ok(original.length === 1 && !original[0].event);
  if (p.later) {
    const later = records.votes.filter(v => v.event === p.later);
    assert.equal(later.length, 1);
    assert.ok(later[0].day > p.day);
  }
}
assert.equal(city.length, 3);
assert.equal(city.filter(m => m.final).flatMap(m => m.actions).length, 4);
assert.equal(city.flatMap(m => m.actions).length, 5);
for (const m of city) {
  assert.ok(m.day < m.agendaDay && m.clip !== m.agendaClip && m.url.includes("_Draft_Minutes__"));
  if (m.final) {
    assert.ok(m.final.source.startsWith("https://carsoncity.granicus.com/MinutesViewer.php?view_id=2&clip_id=" + m.clip + "&doc_id="));
    assert.ok(m.final.approved === m.agendaDay && m.actions.every(a => a.page <= m.final!.lastPage));
    assert.match(m.final.sha256, /^[a-f0-9]{64}$/);
    assert.notEqual(m.sha256, m.final.sha256);
  }
  assert.match(m.sha256, /^[a-f0-9]{64}$/);
  assert.ok(m.actions.every(a => m.ayes.includes(a.mover) && m.ayes.includes(a.second)));
  assert.ok(m.absent.every(person => !m.ayes.includes(person)));
}
const code = (url: string) => decodeURIComponent(decodeURIComponent(url.split("syn=")[1]));
assert.equal(evidence.versions.length, records.indexes.length);
assert.equal(evidence.versions.flatMap(v => v.excluded).length, 5);
for (const [i, item] of evidence.versions.entries()) {
  const chosen = records.indexes[i].forms.filter((_, j) => !item.excluded.includes(j)).map(code);
  const reports = records.reports.filter(r => r.candidate === item.candidate);
  assert.deepEqual(chosen.sort(), reports.map(r => code(r.url)).sort());
}
assert.equal(indexReview.commission.length, records.indexes.length);
assert.equal(activity.source, "https://nevadacampaigncontributions.com/data/candidates.json");
assert.equal(new Set(activity.profiles.map(p => p.id)).size, 5);
assert.equal(activity.profiles.length, 5);
for (const p of activity.profiles) {
  assert.ok(records.reports.some(r => r.candidate === p.candidate));
  assert.ok(p.profile.startsWith(p.id + "-") && /^[a-z0-9-]+$/.test(p.profile));
  if (p.id !== 24709 && p.id !== 24494) continue;
  const selected = records.reports.flatMap((r, i) => r.candidate === p.candidate ? [{ ...r, ...evidence.schedules[i] }] : []);
  const holt = p.id === 24709;
  assert.deepEqual([p.candidate, p.contributions, p.expenses, selected.length], holt ?
    ["Tammy Holt-Still", 7, 19, 2] : ["Katherine Yriarte", 30, 23, 3]);
  const totals = selected.reduce((a, r) => [a[0] + r.scheduled, a[1] + r.scheduledExpense,
    a[2] + r.raised - r.scheduled, a[3] + r.spent - r.scheduledExpense], [0, 0, 0, 0]);
  assert.deepEqual(totals.slice(0, 2), [p.receivedCents, p.spentCents]);
  assert.deepEqual(totals, holt ? [1581106, 1581106, 0, 0] : [1471115, 909934, 86500, 61065]);
  if (!holt) for (const r of selected.filter(r => r.period.includes("2026"))) {
    assert.deepEqual([r.raised - r.scheduled, r.spent - r.scheduledExpense], [r.small, r.smallExpense]);
  }
}
for (const [i, reviewed] of indexReview.commission.entries()) {
  const forms = records.indexes[i].forms.map(code).sort();
  assert.equal(evidence.versions[i].candidate, reviewed.candidate);
  assert.equal(forms.length, reviewed.forms);
  assert.equal(createHash("sha256").update(forms.join("|")).digest("hex"), reviewed.digest);
}
const contentCheck = indexReview.contentCheck;
assert.equal(contentCheck.reports, records.reports.length);
assert.equal(contentCheck.amended, records.reports.filter(r => r.amended).length);
assert.equal(contentCheck.candidates, new Set(records.reports.map(r => r.candidate)).size);
assert.equal(contentCheck.lines, 13 * records.reports.length);
assert.equal(Object.values(contentCheck.entries).reduce((a, b) => a + b, 0), 3055);
assert.equal(createHash("sha256").update(JSON.stringify([records.reports, evidence.schedules, records.gifts])).digest("hex"),
  contentCheck.publicDigest, "Recheck the selected filings before using the review date");
assert.equal(new Set(contributorReview.notes.map(n => n.name)).size, contributorReview.notes.length);
const companyDomains = new Set(["orion.nv.gov", "www.nvsos.gov", "search.sunbiz.org",
  "www.lpins.net", "washoe.cobblestone.software", "www.nvcontractorsboard.com"]);
for (const note of contributorReview.notes) {
  const receipts = records.gifts.filter(g => g.name === note.name);
  assert.ok(receipts.length && note.sources.length);
  assert.ok(!businessRecords.some(c => c.name === note.name));
  assert.ok(!roleReview.companies.some(c => c.labels.includes(note.name)));
  for (const link of note.sources) {
    const u = new URL(link.url);
    assert.ok(companyDomains.has(u.hostname) && u.protocol === "https:" && link.label.trim());
  }
  if (note.members) assert.equal(new Set(note.members).size, 19);
  if (note.reportHash) {
    assert.match(note.reportHash, /^[a-f0-9]{64}$/);
    assert.equal(receipts.length, 1);
    assert.equal(records.reports[receipts[0].report].office, "City of Sparks, Attorney");
    assert.ok(note.sources.some(s => s.url.startsWith("https://search.sunbiz.org/Inquiry/CorporationSearch/GetDocument?")));
  }
}
assert.equal(contributorReview.notes.filter(r => r.reportHash).length, 2);
assert.doesNotMatch(JSON.stringify(contributorReview), /@|\.local\/|file:\/\/|Witt|SWD INVESTMENTS|"address"/i);
assert.deepEqual(records.gifts.filter(g=>g.cents === 1_000_000).map(g =>
  [g.name, g.date, records.reports[g.report].scope]).sort(), [
  ["ResortStay Intl LLC", "2025-08-29", "Other office"], ["SWD INVESTMENTS LLC", "2026-04-15", "Washoe"]]);
assert.ok(watch.pending.some(r => r.clip === plateau.clip && r.day === plateau.meeting));
assert.equal(plateau.bid10 - plateau.bid8, 8134250);
assert.equal(plateau.limit - (plateau.bid10 - plateau.bid8), 865750);
assert.ok(plateau.possibleCheck.date < plateau.meeting && !plateau.possibleCheck.cleared);
assert.ok(plateau.sources.every(s => Object.hasOwn(plateau.documents, s.doc) && s.page > 0));
for (const doc of Object.values(plateau.documents)) {
  assert.ok(doc.url.startsWith("https://carsoncity.granicus.com/services/legistar/download/pdf/"));
  assert.match(doc.sha256, /^[a-f0-9]{64}$/);
}
const swd = records.gifts.filter(g => g.name === "SWD INVESTMENTS LLC");
assert.equal(swd.length, 1);
assert.equal(swd[0].cents, 1_000_000);
assert.equal(swd[0].date, "2026-04-15");
assert.equal(records.reports[swd[0].report].url, indexReview.swd.amended);
assert.ok(records.reports[swd[0].report].amended);
assert.ok(!records.reports.some(r => code(r.url) === code(indexReview.swd.original)));
for (const url of Object.values(indexReview.swd)) {
  assert.equal(new URL(url).origin, "https://www.nvsos.gov");
}
const labels = new Set<string>();
const linkedManagers = new Map<string, string>();
for (const c of roleReview.companies) {
  assert.match(c.id, /^NV\d{11}$/);
  assert.ok(c.updated <= roleReview.checked && c.officers.length > 0);
  if (c.officerDates) {
    assert.equal(c.officerDates.length, c.officers.length);
    assert.equal([...c.officerDates].sort().at(-1), c.updated);
  }
  for (const name of c.labels) {
    assert.ok(!labels.has(name) && name !== "SWD INVESTMENTS LLC");
    labels.add(name);
    assert.ok(records.gifts.some(g => g.name === name));
    const links = (records.filings as Record<string, string[]>)[name];
    assert.equal(links.length, c.next ? 2 : 1);
    for (const url of links) assert.ok(url.startsWith("https://orion.nv.gov/portal/public/#/public/nvsos/en/CaseXscreen?screen=Manage-Business&id="));
    if (c.next) {
      const next = roleReview.management.find(m => m.id === c.next);
      assert.ok(next && next.updated <= roleReview.checked);
      if (linkedManagers.has(c.next)) assert.equal(linkedManagers.get(c.next), links[1]);
      linkedManagers.set(c.next, links[1]);
    }
  }
}
assert.equal(labels.size, 19);
assert.equal(new Set(watch.pending.map(r => r.clip)).size, watch.pending.length);
for (const row of watch.pending) {
  assert.ok(!city.some(r => r.day === row.day));
  for (const u of row.documents) assert.ok(u.startsWith("https://carsoncity.granicus.com/MinutesViewer.php?view_id=2&clip_id=" + row.clip + "&doc_id="));
  if (row.doc !== undefined) assert.ok(row.documents[row.doc] && row.page);
  const later = row.laterVotes ?? [];
  for (const vote of later) {
    assert.ok(vote.report.day <= vote.minutes.day && vote.topic && vote.outcome);
    assert.ok(vote.minutes.url.startsWith("https://carsoncity.granicus.com/MinutesViewer.php?"));
  }
  for (const ref of [...(row.references ?? []), ...later.flatMap(v => [v.report, v.minutes])]) {
    assert.ok(ref.day > row.day && ref.day <= watch.checkedOn);
    assert.ok(Number.isInteger(ref.page) && ref.page > 0 && ref.label);
    assert.match(ref.sha256, /^[a-f0-9]{64}$/);
    const url = new URL(ref.url);
    if (url.origin === "https://carsoncity.granicus.com" && url.pathname.endsWith(".pdf")) {
      assert.match(url.pathname, /^\/services\/legistar\/download\/pdf\/\d+\/[\w.-]+\.pdf$/);
    } else if (url.origin === "https://carsoncity.granicus.com") {
      assert.equal(url.pathname, "/MinutesViewer.php");
      assert.ok(url.searchParams.get("doc_id"));
      assert.ok(Number(url.searchParams.get("clip_id")) > 0);
      assert.notEqual(url.searchParams.get("clip_id"), String(row.clip));
    } else {
      assert.equal(url.origin, "https://d2kbkoa27fdvtw.cloudfront.net");
      assert.match(url.pathname, /^\/carsoncity\/[a-f0-9]+\.pdf$/);
    }
  }
}
const workshop = watch.pending.find(r => r.day === "2026-02-20")!;
assert.equal(workshop.status, "Minutes pending");
assert.equal(workshop.documents.length, 0);
assert.deepEqual(workshop.laterVotes?.map(v => v.minutes.day), ["2026-06-18", "2026-08-20", "2026-06-04"]);
const grantVote = workshop.laterVotes?.find(v => v.resolution === grantReview.resolution);
assert.ok(grantVote && grantVote.minutes.sha256 === grantReview.documents.minutes.sha256);
assert.equal(grantVote.minutes.page, grantReview.documents.minutes.page);
assert.equal(grantReview.day, grantVote.minutes.day);
assert.equal(3 * (grantReview.competitiveCents + grantReview.qualityOfLifeCents), 124027500);
const checks = grantReview.checks;
assert.equal(new Set(checks.map(c => c.check)).size, 5);
assert.equal(new Set(checks.flatMap(c => c.invoices.map(i => i.invoice))).size, 6);
assert.equal(sum(checks.flatMap(c => c.invoices)), 13511040);
assert.equal(sum(checks.filter(c => c.cleared).flatMap(c => c.invoices)), 13300065);
for (const c of checks) {
  assert.ok(c.posted > grantReview.day && c.posted <= grantReview.ledgerThrough);
  assert.ok(sum(c.invoices) <= c.annualCents && c.invoices.every(i => i.cents > 0));
  if (c.cleared) {
    assert.ok(c.issued && c.posted <= c.issued && c.issued <= c.cleared);
    assert.ok(c.page && c.page > 0 && ["september", "october"].includes(c.register!));
  } else {
    assert.ok(!c.register && !c.issued && !c.page);
  }
}
for (const doc of Object.values(grantReview.documents)) {
  assert.match(doc.sha256, /^[0-9a-f]{64}$/);
  assert.match(doc.url, /^https:\/\/(?:carsoncity\.granicus\.com|d2kbkoa27fdvtw\.cloudfront\.net)\//);
}
const mayJoint = watch.pending.find(r => r.day === "2026-05-27")!;
assert.equal(mayJoint.status, "One body outstanding");
assert.equal(mayJoint.documents.length, 1);
assert.deepEqual(mayJoint.references?.map(r => [r.day, r.page]), [
  ["2026-07-02", 1], ["2026-07-02", 6], ["2026-06-24", 2],
]);
assert.match(mayJoint.note, /recommended .*6–0.*adopted Resolution 2026-R-20 .*4–0/);
assert.equal(new Set(summaries.notes.map(r => r.event)).size, summaries.notes.length);
for (const row of summaries.notes) {
  assert.ok(records.votes.some(r => r.event === row.event && r.day === row.day && r.minutesStatus === "Minutes pending"));
  assert.equal(new URL(summaries.dates[row.day as keyof typeof summaries.dates]).origin, "https://washoelife.washoecounty.gov");
}
for (const side of ["receipt", "expense"]) {
  const overlaps = evidence.schedules.map((s,i) => {
    const r = records.reports[i];
    const [total, listed, small] = side === "receipt" ? [r.raised,s.scheduled,s.small] : [r.spent,s.scheduledExpense,s.smallExpense];
    assert.ok(total === listed || total === listed + small);
    return listed + small - total;
  }).filter(n => n > 0);
  assert.deepEqual([overlaps.length, overlaps.reduce((a,b) => a + b,0)], side === "receipt" ? [13,1565437] : [16,370187]);
}
assert.doesNotMatch(JSON.stringify([evidence, city]), /@|\.local\/|file:\/\/|needs_human_review|"address"|"description"/i);
assert.equal(sum(records.gifts.filter(g => records.reports[g.report].scope === "Washoe")), 9927800);
assert.equal(sum(records.grants), 14230000);
assert.equal(records.votes.filter(v => v.minutesStatus === "Minutes pending" && !v.minutes && !v.minutesTally).length, 15);
for (const impact of records.impacts) {
  assert.equal(records.votes.filter(v => v.event === impact.event && v.day === impact.day).length, 1);
}

type Action = typeof records.trails[number]["actions"][number];
const baseline = readRuntime("data/seed/nevada-checkbook-review.json");
assert.ok(baseline && baseline.carson.data && baseline.washoe.data, "Checkbook review must match this approved seed");
assert.deepEqual(Object.values(baseline.washoe.data.grantLinks).map(r => r.doc), ["1927038944", "1927038948", "1927038949"]);
assert.equal(baseline.carson.data.latest, "2026-09-18");
assert.equal(baseline.washoe.data.latest, "2026-12-17");
const projects = records.trails.flatMap<Action>(t => t.actions);
assert.equal(new Set(projects.map(p => p.ref)).size, 5);
const receipts = records.trails.flatMap(t => t.receipts);
assert.equal(receipts.length, 7);
assert.equal(new Set(receipts.map(g => [g.report, g.row, g.entry].join("/"))).size, 7);
assert.ok(receipts.every(g => records.reports[g.report].scope === "Washoe"));
assert.deepEqual(records.trails.map(t => sum(t.receipts.filter(g => g.exact))), [300000, 100000, 125000]);
for (const p of projects) {
  assert.ok(p.lines.every(r => r.posted > p.day && r.vendor === p.vendor &&
    p.codes.includes(r.code) && p.account === r.account && r.clearing && r.cleared));
}
const byRef = (ref: string) => projects.find(p => p.ref === ref)!;
assert.equal(compare(byRef("26-0113"), null).docs.length, 18);
assert.equal(compare(byRef("26-0351"), null).total, 2307500);
assert.match(compare(byRef("26-0351"), null).detail, /8,675\.00 below the amendment/);
assert.match(compare(byRef("25-0042"), null).detail, /29,080\.14 above.*26,421\.82 below/);
assert.equal(sum(records.invoices.find(i => i.invoice === "INUS359703")!.lines), 0);
assert.equal(records.payments.find(p => p.project.startsWith("Solenis"))!.limit, 2255298);
for (const p of records.payments) assert.equal(sum(p.evidence), p.paid);
const projection = JSON.stringify(records);
assert.doesNotMatch(projection, /\.local\/|@|file:\/\/|needs_human_review|"address"|"terms"|"reading":.*draft interpretation/i);

function assertVerifiedSeries(runtime: Runtime) {
  const city = runtime.carson;
  if (city.reconciliation?.status === "verified") {
    const invoiceEvidence = reconcileCity(city.reconciliation,city.data);
    assert.ok(invoiceEvidence, "Carson City invoice reconciliation failed");
    const subset = invoiceEvidence.summary;
    assert.equal(subset.reviewed.cents,subset.issued.cents+subset.unconfirmed.cents+subset.cleared.cents);
    const changed = structuredClone(city.reconciliation);
    changed.data!.payments[0].invoices[0].cents++;
    assert.equal(reconcileCity(changed,city.data),null);
    const wrongCheck = structuredClone(city.reconciliation);
    wrongCheck.data!.payments[0].checkCents++;
    assert.equal(reconcileCity(wrongCheck,city.data),null);
    assert.equal(reconcileCity(city.reconciliation,{...city.data,rowsSha256:"a".repeat(64)}),null);
    const wrongId = structuredClone(city.reconciliation);
    wrongId.data!.grants[0].invoices[0].id = wrongId.data!.grants[1].invoices[0].id;
    assert.equal(reconcileCity(wrongId,city.data),null);
    const badRange = structuredClone(city.reconciliation);
    if (badRange.data?.sequence) {
      badRange.data.sequence.references++;
      assert.equal(reconcileCity(badRange,city.data),null);
    }
    const fake = structuredClone(city.reconciliation);
    fake.data!.grants[0].sourceUrl = "https://example.org/false";
    assert.equal(reconcileCity(fake,city.data),null);
  }
  const { register, data } = runtime.carson;
  if (register?.status === "verified" && register.series !== undefined) {
    assert.ok(data && paymentSeries(register, data.latest), "Carson payment register series failed reconciliation");
    if (register.vendorChecks) {
      const result=laterVendorEvidence(city);
      assert.ok(result);
      assert.equal(laterVendorEvidence({...city, data:{...city.data!,rowsSha256:"a".repeat(64)}}),null);
      assert.equal(result.summary.all.cents,result.summary.cleared.cents+result.summary.issued.cents);
      if (result.checks.length) for (const patch of [
        {check:"911119037"}, {vendorCode:"unknown"}, {registerPage:0}, {issued:data.latest},
        {cleared:"1900-01-01"}, {wholeCheckCents:-1}, {sha256:"0".repeat(64)}, {contact:"hidden"},
      ]) {
        const altered=structuredClone(city);
        Object.assign(altered.register!.vendorChecks![0],patch);
        assert.equal(laterVendorEvidence(altered),null);
      }
    }
  }
}

const tmp = mkdtempSync(join(tmpdir(), "records-read-"));
try {
  const path = join(tmp, "runtime.json");
  const ledger = { status: "verified" as const, data: { sha256: "0".repeat(64), checkedAt: "2026-12-18T01:30:00Z",
    rows: 207132, latest: "2026-12-17", grantLinks: {}, added: { "26-0351": [
      { day: "2026-12-17", doc: "123", cents: 45000, fingerprint: "a".repeat(64) }] } } };
  const runtime: Runtime = { schema: 1, seed: seedDigest, probes: {}, washoe: ledger, carson: { status: "held", data: null } };
  const saved = annualSpending("washoe", null);
  assert.equal(saved.annual.cents, 31284710487);
  assert.equal(saved.annual.noClearance, 2942150422);
  assert.equal(sum(saved.annual.groups), saved.annual.cents);
  assert.equal(annualSpending("carson", null).annual.cents, 13376070915);
  assert.deepEqual(annualSpending("washoe", runtime), saved);
  const supplement = structuredClone(runtime);
  supplement.carson.register = { status: "verified", data: {
    start: "2026-11-09", end: "2026-12-04", generated: "2026-12-07", meeting: "2026-12-17",
    checkedAt: "2026-12-20T07:00:00Z", sha256: "0".repeat(64), page: 2, count: 5,
    sourceUrl: "https://carsoncity.granicus.com/services/legistar/download/pdf/123/Ratify_the_Bills.pdf",
    statedCents: 3300, outstandingCents: 2000, clearedCents: 1250, voidCents: 50, voidCount: 1, earlyClearCount: 1, postdatedCount: 0,
  } };
  assert.equal(paymentRegister(supplement, "2026-09-18")?.clearedCents, 1250);
  assert.equal(paymentRegister(supplement, "2026-12-04"), null);
  assert.deepEqual(annualSpending("carson", supplement), annualSpending("carson", null));
  const cutoff = "2026-09-18";
  const latest = {
    ...supplement.carson.register.data!,
    staffUrl: "https://d2kbkoa27fdvtw.cloudfront.net/carsoncity/" + "a".repeat(32) + ".html",
  };
  const portion = {
    count: 1, clearedCount: 0, clearedCents: 0, outstandingCount: 1, outstandingCents: 550,
    voidCount: 0, voidCents: 0, earlyClearCount: 0, earlyClearCents: 0, postdatedCount: 0, ledgerOverlapCount: 0,
  };
  const full = {
    ...portion, count: 5, clearedCount: 2, clearedCents: 1250, outstandingCount: 2, outstandingCents: 2000,
    voidCount: 1, voidCents: 50, earlyClearCount: 1, earlyClearCents: 250,
  };
  const verified = {
    status: "verified" as const, attemptedAt: latest.checkedAt, data: latest,
    series: {
      ledgerThrough: cutoff, through: latest.end, checkedAt: latest.checkedAt,
      periods: [
        { ...latest, start: "2026-09-16", end: "2026-09-20", generated: "2026-09-21", meeting: "2026-09-24",
          sha256: "b".repeat(64), staffUrl: latest.staffUrl.replace("a".repeat(32), "b".repeat(32)),
          sourceUrl: latest.sourceUrl.replace("/123/", "/456/"), afterLedger: { ...portion } },
        { ...latest, afterLedger: { ...full } },
      ],
      afterLedger: { ...full, count: 6, outstandingCount: 3, outstandingCents: 2550 },
      gaps: [{ start: "2026-09-21", end: "2026-11-08" }],
    },
  };
  assert.equal(paymentSeries(undefined, cutoff), null);
  assert.equal(paymentSeries(supplement.carson.register, cutoff), null);
  assert.equal(paymentSeries(verified, cutoff)?.afterLedger.count, 6);
  assert.equal(paymentSeries(verified, "2026-09-19"), null);
  const held = { ...verified, status: "held" as const, attemptedAt: "2026-12-21T00:00:00Z" };
  assert.equal(paymentSeries(held, cutoff)?.held, true);
  assert.equal(paymentSeries(held, cutoff)?.checkedAt, latest.checkedAt);
  assert.equal(paymentSeries(held, "2026-09-19"), null);

  const withSeries = structuredClone(baseline);
  withSeries.carson.register = verified;
  assert.equal(paymentRegister(withSeries, cutoff), null);
  assert.deepEqual(annualSpending("carson", withSeries), annualSpending("carson", baseline));
  assertVerifiedSeries(withSeries);
  const reject = (change: (r: typeof verified) => void) => {
    const bad = structuredClone(verified);
    change(bad);
    assert.equal(paymentSeries(bad, cutoff), null);
    withSeries.carson.register = bad;
    assert.equal(paymentRegister(withSeries, cutoff), null);
    assert.throws(() => assertVerifiedSeries(withSeries), /register/);
  };
  reject(r => { r.series.through = cutoff; });
  reject(r => { r.series.periods[0].start = "2026-02-29"; });
  reject(r => { r.series.periods[0].generated = "2026-09-25"; });
  reject(r => { r.series.periods[0].end = r.series.periods[1].start; });
  reject(r => { r.series.periods.reverse(); });
  reject(r => { r.series.periods[0].checkedAt = "2026-12-21T00:00:00Z"; });
  reject(r => { r.series.gaps[0].start = "2026-09-22"; });
  reject(r => { r.series.gaps = []; });
  reject(r => { r.series.periods[0].sourceUrl = "https://example.org/Ratify.pdf"; });
  reject(r => { r.series.periods[0].staffUrl = r.data.staffUrl + "?redirect"; });
  reject(r => { r.series.periods[0].sha256 = "z".repeat(64); });
  for (const key of ["sha256", "staffUrl", "sourceUrl"] as const)
    reject(r => { r.series.periods[0][key] = r.data[key]; });
  reject(r => { r.data.page++; });
  reject(r => { r.series.periods[0].statedCents++; });
  reject(r => { r.series.afterLedger.outstandingCents++; });
  reject(r => { r.series.periods[0].afterLedger.ledgerOverlapCount = r.series.afterLedger.ledgerOverlapCount = 5; });
  reject(r => { r.series.periods[1].afterLedger.clearedCents--; r.series.afterLedger.clearedCents--; });
  reject(r => { r.series.periods[1].afterLedger.earlyClearCents = r.series.afterLedger.earlyClearCents = 1251; });
  reject(r => { r.series.periods[1].afterLedger.earlyClearCount = r.series.afterLedger.earlyClearCount = 3; });
  reject(r => { r.series.periods[0].afterLedger.outstandingCents = 0.5; r.series.afterLedger.outstandingCents = 2000.5; });
  reject(r => { r.series.periods[0].afterLedger.outstandingCents = -1; r.series.afterLedger.outstandingCents = 1999; });

  const overlap = structuredClone(verified);
  for (const subset of [overlap.series.periods[1].afterLedger, overlap.series.afterLedger]) {
    subset.count--;
    subset.outstandingCount--;
    subset.outstandingCents -= 600;
    subset.ledgerOverlapCount++;
  }
  assert.equal(paymentSeries(overlap, cutoff)?.afterLedger.count, 5);
  overlap.series.afterLedger.ledgerOverlapCount = overlap.series.periods[1].afterLedger.ledgerOverlapCount = 0;
  assert.equal(paymentSeries(overlap, cutoff), null);
  const archived = structuredClone(verified);
  archived.series.ledgerThrough = archived.series.through;
  archived.series.gaps = [];
  assert.equal(paymentSeries(archived, archived.series.through), null);
  for (const subset of [...archived.series.periods.map(p => p.afterLedger), archived.series.afterLedger]) {
    for (const k of Object.keys(subset) as (keyof typeof subset)[]) subset[k] = 0;
  }
  assert.equal(paymentSeries(archived, archived.series.through)?.afterLedger.count, 0);
  supplement.carson.register.status = "held";
  assert.equal(paymentRegister(supplement, "2026-09-18")?.held, true);
  supplement.carson.register.data!.statedCents++;
  assert.equal(paymentRegister(supplement, "2026-09-18"), null);
  supplement.carson.register.data!.statedCents--;
  supplement.carson.register.data!.sourceUrl = "https://example.com/other.pdf";
  assert.equal(paymentRegister(supplement, "2026-09-18"), null);
  const updated = structuredClone(runtime);
  const data = updated.washoe.data!;
  data.latest = "2026-12-19";
  data.annual = structuredClone(saved.annual);
  data.annual.cents++;
  // Unbalanced rows and held checkbooks must keep the dated summary.
  assert.deepEqual(annualSpending("washoe", updated), saved);
  data.annual.groups[0].cents++;
  assert.equal(annualSpending("washoe", updated).latest, data.latest);
  updated.washoe.status = "held";
  assert.deepEqual(annualSpending("washoe", updated), saved);
  updated.washoe.status = "verified";
  data.annual.year++;
  assert.deepEqual(annualSpending("washoe", updated), saved);
  writeFileSync(path, JSON.stringify(runtime));
  assert.ok(readRuntime(path));
  assert.equal(compare(byRef("26-0351"), readRuntime(path)).total, 2352500);
  writeFileSync(path, JSON.stringify({ ...runtime, seed: "other" }));
  assert.equal(readRuntime(path), null);
  ledger.data.added["26-0351"].push(ledger.data.added["26-0351"][0]);
  writeFileSync(path, JSON.stringify(runtime));
  assert.equal(readRuntime(path), null);
  writeFileSync(path, "{");
  assert.equal(readRuntime(path), null);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
if (process.argv.includes("--runtime")) {
  const runtime = readRuntime();
  assert.ok(runtime, "Generated comparison does not match this review");
  assertVerifiedSeries(runtime);
  if (runtime.carson.data && runtime.carson.data.latest > grantReview.ledgerThrough)
    console.warn("::warning::Newer city ledger postings need review for the FY 2027 grants.");
}
console.log("Nevada funding, board actions, payments, source boundaries and runtime checks passed.");
