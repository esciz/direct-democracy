import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { confirm, dayAt, decode, validateNext } from "./store";

assert.equal(dayAt(new Date("2026-12-18T07:50:00Z")), "2026-12-17");
assert.equal(dayAt(new Date("2026-06-18T07:50:00Z")), "2026-06-18");
assert.throws(()=>decode(gzipSync("{}")));
const before=decode(gzipSync(JSON.stringify({ version:1, watches:{}, day:"2026-12-17", first:{}, signatures:{}, history:[{key:"a"}] })));
const day="2026-12-18";
const after={ ...before,day,release:"a".repeat(64),results:[{}],report:"test",history:[...before.history,{key:"b"}]};
validateNext(before,after,day);
assert.throws(()=>validateNext(after,after,day));
assert.throws(()=>validateNext(before,{...after,history:[]},day));
assert.throws(()=>validateNext(before,{...after,history:[{key:"c"}]},day));
assert.throws(()=>validateNext(before,{...after,results:[]},day));
async function delayedRead() {
  let attempts=0;
  await confirm(async()=>{
    attempts++;
    if (attempts===1) throw Error("temporary read failure");
    return attempts===3;
  },[0,0,0]);
  assert.equal(attempts,3);
  await assert.rejects(confirm(async()=>false,[0,0]),/readback_mismatch/);
  console.log("Checkpoint tests passed.");
}
delayedRead().catch(e=>{console.error(e);process.exitCode=1;});
