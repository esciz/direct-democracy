import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { dayAt, decode, validateNext } from "./store";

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
console.log("Checkpoint tests passed.");
