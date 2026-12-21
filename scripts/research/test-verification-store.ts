import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { decodeAudit, transition } from "./verification-store";
import { dayAt } from "./store";

const start=Date.parse("2026-12-19T18:15:00Z");
const live={id:"a".repeat(64),createdAt:"2026-12-19T18:00:00Z"};
const snap={version:1,day:dayAt(new Date(start)),started:start,release:live.id,createdAt:live.createdAt,
  parent:null,report:"test",issues:[{key:"old"}],held:[],providers:{},sections:{}};
const pack=(patch:object)=>gzipSync(JSON.stringify({...snap,...patch}));
const first=pack({});
assert.ok(transition(null,first,live).includes(String(start)));
assert.throws(()=>decodeAudit(pack({issues:[{key:"a"},{key:"a"}]})));
assert.throws(()=>decodeAudit(pack({day:"2026-12-20"})));
assert.throws(()=>transition(first,pack({started:start+1}),live));
const parent=createHash("sha256").update(first).digest("hex");
const second=pack({parent,started:start+1});
assert.ok(transition(first,second,live));
assert.throws(()=>transition(first,second,{...live,id:"b".repeat(64)}));
assert.throws(()=>transition(first,pack({parent}),live));
const createdAt="2026-12-18T18:00:00Z";
assert.throws(()=>transition(first,pack({parent,started:start+1,createdAt}),{...live,createdAt}));
console.log("Private verification journal checks passed.");
