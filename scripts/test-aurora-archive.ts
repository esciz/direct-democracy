import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readPinned, compareBulk, scheduledBulk } from "./records/aurora-archive";
import { auroraReview, bulkSummary, projectBulk } from "@/lib/financials/aurora-summary";

const hash=(b: Buffer) => createHash("sha256").update(b).digest("hex");
async function test() {
  assert.deepEqual(await scheduledBulk(false,""),{status:"not_configured"});
  assert.deepEqual(await scheduledBulk(false,"a".repeat(64)),{status:"unavailable"});
  await assert.rejects(readPinned("not-a-digest"),/fingerprint/);
  const bytes=Buffer.from("synthetic archive");
  const read=async (key:string) => {
    assert.equal(key,"civic-data/objects/"+hash(bytes));
    return {statusCode:200, stream:new ReadableStream({start(controller) {
      controller.enqueue(bytes);controller.close();
    }})};
  };
  assert.deepEqual(await readPinned(hash(bytes),read),bytes);
  await assert.rejects(readPinned(hash(bytes),async()=>null),/unavailable/);
  await assert.rejects(readPinned("b".repeat(64),async()=>read("civic-data/objects/"+hash(bytes))),/changed/);
  await assert.rejects(compareBulk(bytes),/rejected/);
  for (const format of ["fixed","csv"]) {
    // Exercise the real ZIP boundary. Use only fabricated transaction data.
    const fixture=spawnSync("python3",["-B","-c",[
      "from test_aurora_bulk import BulkTests",
      "import sys",
      "t=BulkTests()",
      "t.setUp()",
      "try:",
      format==="fixed" ? " t.write(t.fixed())":" t.write(t.csv_files())",
      " sys.stdout.buffer.write(t.archive.read_bytes())",
      "finally: t.doCleanups()",
    ].join("\n")],{cwd:"scripts/records"});
    assert.equal(fixture.status,0);
    const result=await compareBulk(fixture.stdout);
    assert.equal(result.status,"checked");
    assert.equal(result.format,format);
    assert.equal(result.archiveSha256,hash(fixture.stdout));
    assert.equal(result.checked,auroraReview.reports.length);
    assert.equal(result.checked,result.unmatched);
    assert.doesNotMatch(JSON.stringify(result),/example|private|234567|address|https:/i);
    assert.throws(()=>bulkSummary({...result,ambiguous:1}));
    assert.throws(()=>bulkSummary({...result,formsSha256:"b".repeat(64)}));
    assert.throws(()=>projectBulk({...result,schema:1,year:auroraReview.year,results:{}},result.archiveSha256));
  }
  console.log("Aurora private archive tests passed for byte binding, both layouts, offline mode and redaction.");
}
test().catch(e=>{console.error(e);process.exitCode=1;});
