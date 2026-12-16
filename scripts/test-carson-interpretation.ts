import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateInterpretation, prepareInterpretation, validateDraft, type Draft, type Evidence } from "./lib/carson-interpretation";

const motion = "MOTION: A supervisor moved to negotiate and return with a financing plan.";
const result = "RESULT: APPROVED (4-1-0)";
const staff = "Staff proposed a contract with a cap of $400 per account.";
const evidence: Evidence = {
  meetingId: "fixture", day: "2026-03-19", item: "2.a",
  pages: [
    { role: "staff", page: 9, id: "staff-9", text: staff + " Staff email info@example.gov", url: "https://example.gov/packet.pdf", sha256: "a".repeat(64) },
    { role: "minutes", page: 3, id: "minutes-3", text: "Public comment. Resident requests $900. (9:11:03) – " + motion, url: "https://example.gov/minutes.pdf", sha256: "b".repeat(64) },
    { role: "minutes", page: 4, id: "minutes-4", text: result + " AYES: Unpublished name", url: "https://example.gov/minutes.pdf", sha256: "b".repeat(64) },
  ],
};
const draft: Draft = { claims: [
  { kind: "money", text: "Staff proposed a $400 cap.", citations: [{ source: "staff-9", quote: staff }] },
  { kind: "decision", text: "The board approved negotiations, 4-1-0.", citations: [{source:"minutes-3", quote:motion}, {source:"minutes-4", quote:result}] },
] };
const withoutMinutes = { ...evidence, pages: evidence.pages.slice(0,1) };
const plan = prepareInterpretation(evidence);
assert.doesNotMatch(plan.request.input, /example.gov|\$900|Unpublished name|Public comment/);
assert.equal(plan.request.store, false);
assert.notEqual(prepareInterpretation(withoutMinutes).key, plan.key);
assert.notEqual(prepareInterpretation({ ...evidence, pages: evidence.pages.map(p => ({...p, sha256:"c".repeat(64)})) }).key, plan.key);
assert.deepEqual(validateDraft(evidence,draft), draft);
assert.throws(() => validateDraft(withoutMinutes, draft));
const [money, decision] = draft.claims;
for (const claim of [
  {...money, text:"The cost was $400 million."}, {...money, text:"The cost was $4,000."},
  {...money, text: "The board approved the $400 contract."},
  {...money, citations:[{source:"staff-9",quote:"An unrelated sentence."}]},
  {...money, citations:[{source:"minutes-3",quote:"Resident requests $900."}]},
  {...decision, text: "The board did not approve it, 4-1-0."},
  {...decision, text: "The board denied negotiations, 4-1-0."},
  {...decision, text: "The board approved negotiations, 5-0-0."},
  {...decision, citations:[decision.citations[1]]}, {...decision,kind:"correction"},
]) assert.throws(() => validateDraft(evidence, { claims: [claim] }));
const multiple = structuredClone(evidence);
multiple.pages[2].text += " (9:15:00) – " + motion + " " + result;
assert.throws(() => validateDraft(multiple,draft));

async function testRequests() {
  const dir = mkdtempSync(join(tmpdir(), "carson-pilot-"));
  let calls = 0;
  const fake = (status: string, type = "output_text"): typeof fetch => async (_url, init) => {
    calls++;
    assert.equal(init?.redirect, "error");
    return Response.json({status,output:[{type:"message",content:[{type,text:JSON.stringify(draft)}]}]});
  };
  try {
    await assert.rejects(generateInterpretation(evidence,dir,"",fake("completed")),/OPENAI_API_KEY/);
    const oversized = structuredClone(evidence);
    oversized.pages[0].text = "record ".repeat(8000);
    await assert.rejects(generateInterpretation(oversized,dir,"test",fake("completed")),/byte/);
    assert.equal(calls,0);
    await assert.rejects(generateInterpretation(evidence,dir,"test",fake("incomplete")),/incomplete/);
    await assert.rejects(generateInterpretation(evidence,dir,"test",fake("completed","refusal")),/Refused/);
    assert.deepEqual(await generateInterpretation(evidence,dir,"test",fake("completed")),draft);
    assert.deepEqual(await generateInterpretation(evidence,dir,"",fake("completed")),draft);
    assert.equal(calls,3);
    for (let i=0;i<7;i++) await generateInterpretation({...evidence,meetingId:"other-"+i},dir,"test",fake("completed"));
    await assert.rejects(generateInterpretation({...evidence,meetingId:"extra"},dir,"test",fake("completed")),/ten request slots/);
    assert.equal(calls,10);
  } finally { rmSync(dir,{recursive:true,force:true}); }
  console.log("Carson interpretation passed. Checked evidence scope, amounts, motions, refusals, caching and request limits without network access.");
}
void testRequests().catch(error => { console.error(error); process.exitCode=1; });
