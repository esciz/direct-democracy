import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { emptyLedger, pacificDay, record, summarize, type Visitor } from "../lib/audience/metrics";
import { publicCivicPage } from "../lib/audience/pages";
import { acceptsRequest, audienceVisitor, consentTag } from "../lib/audience/policy";
import { createIdentitySessionToken } from "../lib/identity/session-tokens";

async function test() {
  const url = new URL("https://www.directyourdemocracy.com/api/audience");
  const normal = { origin: url.origin, "sec-fetch-site": "same-origin", "user-agent": "Mozilla/5.0", "x-dd-opt-in": "yes" };
  assert(acceptsRequest(url, new Headers(normal), "production"));
  assert(!acceptsRequest(url, new Headers(normal), "preview"));
  assert(!acceptsRequest(new URL(url + "?id=42"), new Headers(normal)));
  for (const [key, value] of [
    ["sec-gpc","1"], ["dnt","1"], ["purpose","prefetch"], ["next-router-prefetch","1"],
    ["sec-fetch-site","cross-site"], ["origin","null"], ["x-dd-opt-in","no"],
    ["user-agent","Googlebot/2.1"], ["user-agent","HeadlessChrome"],
  ]) assert(!acceptsRequest(url, new Headers({...normal, [key]:value})), key);
  for (const route of ["/","/events/example","/discussions","/legislation","/voting","/polls"])
    assert(publicCivicPage(route));
  for (const route of ["/privacy","/admin","/profile","/notifications","/voting/history","/voices/review",
    "/polls/create","/events/watch","/messages","/auth","/events-example"])
    assert(!publicCivicPage(route));

  const id = randomUUID();
  const guest: Visitor = { group:"guests", token:id };
  const member: Visitor = { group:"members", token:"account_test" };
  const session = createIdentitySessionToken();
  const tag = consentTag(session)!;
  assert.equal(tag.length, 36);
  const valid = { accountId:member.token, expiresAt:new Date(Date.now()+60000), suspicious:false, revokedAt:null,
    account:{ status:"active", disabledAt:null, role:"citizen", emailVerificationStatus:"verified",
      mustChangePassword:false, permissionGrants:[] } };
  const skipped = async () => { throw Error("unexpected lookup"); };
  assert.deepEqual(await audienceVisitor(undefined,false,id,skipped), guest);
  assert.deepEqual(await audienceVisitor("__public__",false,id,skipped), guest);
  for (const cookie of [session,"demo-admin","user_citizen_casey_rivera"]) {
    assert.equal(await audienceVisitor(cookie,false,id,skipped),null);
  }
  assert.equal(await audienceVisitor(undefined,false,tag,skipped),null);
  assert.equal(await audienceVisitor(undefined,true,id,skipped),null);
  assert.equal(await audienceVisitor(undefined,false,"not a real ID",skipped),null);
  assert.equal(await audienceVisitor(session,true,tag,skipped),null);
  assert.equal(await audienceVisitor(createIdentitySessionToken(),false,tag,skipped),null);
  assert.equal(await audienceVisitor(session,false,tag,async()=>null),null);
  assert.deepEqual(await audienceVisitor(session,false,tag,async()=>valid), member);
  for (const account of [{role:"platform_admin"},{role:"admin"},{role:"moderator"},{permissionGrants:[{}]},
    {mustChangePassword:true},{emailVerificationStatus:"unverified"},{disabledAt:new Date()},{status:"pending"}]) {
    assert.equal(await audienceVisitor(session,false,tag,async()=>({...valid,account:{...valid.account,...account}})),null);
  }
  for (const change of [{suspicious:true},{expiresAt:new Date(0)},{revokedAt:new Date()}])
    assert.equal(await audienceVisitor(session,false,tag,async()=>({...valid,...change})),null);

  const data = emptyLedger();
  const first = new Date("2026-11-01T06:59:59Z"), second = new Date("2026-11-01T07:00:01Z");
  assert.equal(pacificDay(first),"2026-10-31");
  assert.equal(pacificDay(second),"2026-11-01");
  assert.equal(summarize(data, first).started,null);
  assert(record(data,guest,"active",first));
  assert(!record(data,guest,"active",first));
  assert(record(data,guest,"source",first));
  assert(!record(data,guest,"active",first));
  assert(record(data,member,"active",first));
  assert(record(data,member,"source",second));
  assert(!record(data,member,"source",new Date("2026-11-02T07:59:00Z")));
  const report = summarize(data,second);
  assert.deepEqual(report.periods[0].guests,{active:0,returning:0,sourceOpeners:0,activeDays:0});
  assert.deepEqual(report.periods[1].guests,{active:1,returning:0,sourceOpeners:1,activeDays:1});
  assert.deepEqual(report.periods[2].members,{active:1,returning:1,sourceOpeners:1,activeDays:2});
  for (const token of [member.token,id]) assert(!JSON.stringify(data).includes(token));
  for (const token of [data.key,...Object.keys(data.days["2026-10-31"].members)])
    assert(!JSON.stringify(report).includes(token));
  const later = new Date("2026-11-30T14:00:00Z");
  assert.equal(summarize(data,later).periods[2].guests.active,0);
  assert(record(data,member,"active",later));
  assert(!record(data,member,"active",first));
  assert.deepEqual(Object.keys(data.days),["2026-11-01","2026-11-30"]);
  assert.equal(summarize(data,later).periods[1].members.returning,0);
  assert.equal(summarize(data,later).periods[2].members.returning,1);
  assert.throws(()=>summarize({...data,key:"bad"},later));
  console.log("Audience consent, exclusions, active dates, source clicks, repeat visits and retention passed");
}
test().catch(error=>{ console.error(error); process.exitCode=1; });
