import assert from "node:assert/strict";
import { blank, draftRequest } from "../lib/records/request-draft";
import { choices, isIncident, levels, offices, requestHref, startingPoint, types, type Kind } from "../lib/records/request-routes";
import { topicIds } from "../lib/records/source-topics";

const sample = { ...blank, location: "Test corner", date: "2026-02-17", time: "2–3 pm" };
const sheriff = draftRequest("video", "Local", "carson-sheriff", sample);
assert.deepEqual(sheriff.problems, []);
assert.equal(sheriff.office?.email, "ccsorecords@carsoncity.gov");
assert.match(sheriff.body, /Nevada Public Records Act/);
assert.match(sheriff.body, /body-worn camera video and accompanying audio/);
assert.match(sheriff.body, /preserve the requested recordings/);
assert.match(sheriff.body, /wait for my approval/);
assert.match(sheriff.body, /redactions/);
assert.doesNotMatch(sheriff.body, /FOIA|dash camera|incident report/);
const byCase = { ...blank, reference: "Example-112", dashcam: true, report: true };
const washoe = draftRequest("video", "Local", "washoe-sheriff", byCase);
assert.deepEqual(washoe.problems, []);
assert.match(washoe.body, /Example-112/);
assert.match(washoe.body, /incident report/);
assert.match(washoe.body, /dash camera/);
assert.equal(new URL(washoe.office!.portal!).hostname, "sheriff-washoecounty.govqa.us");
assert.ok(draftRequest("video","Local","carson-sheriff",{...sample, time:" ", reference:" "}).problems.length);
assert.ok(draftRequest("video","Local","carson-sheriff",{...sample,date:"2026-02-30"}).problems.length);
assert.ok(draftRequest("report","State","nv-dps",blank).problems.length);
assert.ok(draftRequest("video","Federal","federal",byCase).problems.length);
for (const id of ["carson-city","washoe-county","nv-dps","__proto__","https://example.org"]) {
  const invalid = draftRequest("video", "Local", id, sample);
  assert.ok(invalid.problems.length && !invalid.office);
}
assert.equal(new Set(offices.map(o=>o.id)).size, offices.length);
for (const office of offices) {
  for (const url of [office.source, office.portal]) {
    if (!url) continue;
    assert.equal(new URL(url).protocol,"https:");
    assert.doesNotMatch(url,/session|\/\(S\(|token=|mailto:/i);
  }
}
for (const kind of Object.keys(types) as Kind[]) for (const level of levels) {
  const list = choices(level, kind);
  assert.ok(list.some(o=>o.scope==="directory"));
  for (const o of list) {
    const request = draftRequest(kind, level, o.id, { ...byCase, description:"Test record", agency:"Example agency" });
    assert.deepEqual(request.problems, []);
    if (isIncident(kind)) assert.notEqual(o.scope, "general");
    else assert.doesNotMatch(request.body, /Example-112|dash camera|incident report/);
    if (o.scope === "directory") {
      assert.match(request.body,/Example agency/);
      assert.doesNotMatch(request.body,/Nevada/);
    }
    assert.equal(request.body.includes("Freedom of Information Act"),level === "Federal");
  }
}
const info = { ...blank, description:"meeting", date:"2026-01-15",through:"2026-01-14" };
assert.ok(draftRequest("meetings","Local","washoe-county",info).problems.length);
assert.ok(draftRequest("other","State","nv-sos",{...blank,description:"  "}).problems.length);
const order = draftRequest("other","State","nv-business",info);
assert.doesNotMatch(order.body,/Public Records Act/);
assert.equal(order.office?.email,undefined);
for (const topic of topicIds) {
  const start = startingPoint(topic);
  assert.ok(!start.officeId || offices.some(o => o.id === start.officeId && choices(o.level,start.kind).includes(o)));
  assert.equal(requestHref(topic),"/records/request?topic="+topic);
  assert.equal(startingPoint(topic, "123456789&topic=nevada-businesses").description,"");
  assert.equal(startingPoint(topic, ["123456789"]).description,"");
  if (topic !== "carson-payments") assert.equal(startingPoint(topic, "123456789").description,"");
}
const prefill = startingPoint("carson-payments","911119444");
const invoice = draftRequest(prefill.kind,"Local",prefill.officeId,{...blank,description:prefill.description});
assert.deepEqual(invoice.problems, []);
assert.equal(invoice.office?.email,"recordrequests@carsoncity.gov");
assert.match(invoice.body,/Carson City check 911119444/);
console.log("Public records drafts, agency routes and contextual request links passed.");
