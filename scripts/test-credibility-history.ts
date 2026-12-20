import assert from "node:assert/strict";
import { commitments } from "../lib/credibility/commitments";
import { compare, recordDigest, type Commitment } from "../lib/credibility/compare";
import { directory, historyPerson, statementHistory, verifiedPromise } from "../lib/credibility/directory";
import { officeRecords } from "../lib/credibility/records";
import { announcementPromises, announcementStatement } from "../lib/civic/project";
import { statementId } from "../lib/statements/subject";
import type { Announcement } from "../lib/candidates/announcements";

const fixtureDate = "2026-12-19";
const lookup = (id: string) => commitments.find(c => c.id === id)!;
assert.equal(new Set(directory.map(p => p.id)).size, directory.length);
assert.equal(new Set(commitments.map(c=>c.id)).size,commitments.length);
const all = commitments.map(c => {
  const p = directory.find(p => p.id === c.official.id)!;
  assert(p && p.office && c.source.startsWith("https://") && c.text && c.interpretation);
  const r = compare(c,p.office,officeRecords(p.office),fixtureDate);
  assert.notEqual(r.status,"review","A reviewed pin needs checking for " + c.id);
  assert(r.events.every((e,i) => e.date > c.date && e.date >= c.from && e.date <= c.through &&
    e.source.startsWith("https://") && (!i || r.events[i-1].date <= e.date)));
  assert(r.events.every(e => !e.automatic || e.direction === "context"));
  return r;
});
const result = (id: string) => all.find(r => r.claim.id === id)!;
assert.equal(result("roads").status,"met");
assert.equal(result("roads").events[1].kind,"Outcome");
assert.equal(result("tennis").status,"met");
assert(!result("tennis").events.some(e=>/bike park/i.test(e.title)));
assert.equal(result("identification").status,"mixed");
assert.equal(result("discipline").status,"action");
assert.equal(result("flooding").status,"context");
assert.equal(result("flooding").events[0].record?.vote,"No");
assert.equal(result("west-hills").events.at(-1)?.record?.vote,null);
assert.equal(result("west-hills").events.at(-1)?.record?.role,"Seconded");
const claim = lookup("quill");
const official = claim.official;
assert.equal(historyPerson("candidate","cmrwg71fk000jlnpcl1vyujfx")?.id,lookup("audits").official.id);
assert.equal(historyPerson("candidate","cmrwg70v70007lnpc1g6rvyga")?.office,undefined);
assert.equal(historyPerson("official","cmpzxd6as00gdln07jynkyiwo")?.id,official.id);
assert.equal(statementHistory("resident","abc"),"/citizens/abc?work=statements#work");
assert.equal(historyPerson("official","unreviewed"),undefined);
const source = officeRecords(official);
const pinned = source.find(r=>r.id===claim.votes[0].id)!;
const run = (c:Commitment, rows:typeof source) => compare(c,official,rows,fixtureDate);
assert.equal(run(claim,source).status,"action");
assert.equal(run(claim,source.filter(r=>r!==pinned)).status,"review");
assert.equal(run(claim,[...source,pinned]).status,"review");
for (const invalid of [{title:"different"},{vote:"No" as const},{date:"2026-09-01"},{source:"https://example.org/new"},{item:"17"}]) {
  const changed = run(claim,source.map(e=>e===pinned ? {...e,...invalid}:e));
  assert.equal(changed.status,"review");
  assert(!changed.events.some(e=>e.record?.id===pinned.id));
  assert.notEqual(changed.note,claim.interpretation);
}
for(const fields of [{name:"Other"},{id:"successor"},{officeTitle:"Other"},{jurisdictionName:"Other"}]) {
  const next = compare(claim,{...official,...fields},source,fixtureDate);
  assert.equal(next.status,"review");
  assert(!next.events.length);
}
const open = {...claim,votes:[],interpretation:"Review pending"};
const later = {...pinned,id:"new",date:"2026-11-05",vote:"No" as const};
assert.equal(run(open,[]).status,"open");
assert.equal(run(open,[later]).status,"context");
assert(run(open,[later]).events[0].automatic);
assert.equal(run(claim,[...source,later]).status,"action");
assert.equal(run({...claim,votes:[...claim.votes,{id:later.id,fingerprint:recordDigest(official,later),direction:"opposes"}]},[...source,later]).status,"mixed");
for (const date of ["2024-10-15",claim.date,"2024-11-12","2026-11-31","2026-12-30","2030-01-01"]) {
  assert(!run(open,[{...later,date}]).events.length);
}
const abstain = {...later,vote:"Abstained" as const};
assert.equal(run({...open,votes:[{id:later.id,fingerprint:recordDigest(official,abstain),direction:"opposes"}]},[abstain]).status,"review");

const a: Announcement = { id:"a",profileId:"citizen",accountId:"private-account",electionId:"race",electionDay:null,
  office:"Mayor",jurisdiction:"City",revision:"2026-10-12T18:02:00Z",statement:"I plan to run.",
  promises:[{id:"one",title:"Publish the budget",description:"Within 60 days."},{id:"two",title:"Hold a public forum",description:"Each month."}] };
const promises = announcementPromises(a,"Author");
assert.equal(new Set([announcementStatement(a,"Author"),...promises].map(statementId)).size,3);
assert(!JSON.stringify(promises).includes(a.accountId));
assert.notEqual(statementId(promises[0]),statementId(announcementPromises({...a,revision:"2026-10-12T18:04:00Z"},"Author")[0]));
const bridge = {...claim,memberStatementId:statementId(promises[0])};
assert.equal(verifiedPromise(promises[0],[bridge]),bridge);
assert.equal(verifiedPromise(promises[0],[bridge,bridge]),undefined);
assert.equal(verifiedPromise(promises[1],[bridge]),undefined);
assert.equal(verifiedPromise({...promises[0],authorId:"other"},[bridge]),undefined);
assert.equal(verifiedPromise({...promises[0],date:"2026-10-14T18:02:00Z"},[bridge]),undefined);
console.log("Credibility checks passed",all.map(r=>[r.claim.id,r.status,r.events.length]));
