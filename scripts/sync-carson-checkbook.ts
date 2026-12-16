// Public download linked on the city’s Open Expenditures "View and Download" page.
// The full export stays in the ignored worker directory. A later edition is
// saved separately and never silently substituted for a reviewed snapshot.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { checkbook, folder, source, ledgerFile } from "./lib/carson-checkbook";

async function sync() {
  mkdirSync(folder,{recursive:true,mode:0o700});
  const tmp=folder+"/"+process.pid+".partial";
  const local=process.argv.includes("--cached");
  if (!local) {
    const res=await fetch(source.url,{redirect:"error",signal:AbortSignal.timeout(300000)});
    assert(res.ok && res.body && res.headers.get("content-type")?.startsWith("text/csv"),"City ledger unavailable");
    const fd=openSync(tmp,"wx",0o600);
    const hash=createHash("sha256");
    let bytes=0;
    try {
      try {
        const reader=res.body.getReader();
        while(true) {
          const {done,value:chunk}=await reader.read();
          if(done) break;
          bytes+=chunk.length;
          assert(bytes<=300_000_000,"Recheck download size");
          hash.update(chunk);
          writeFileSync(fd,chunk);
        }
      } finally {closeSync(fd);}
      assert(bytes>0);
      const sha=hash.digest("hex");
      if (sha!==source.sha256) {
        renameSync(tmp,folder+"/"+sha+".candidate.csv");
        throw Error("New checkbook edition "+sha+" retained for review. The approved snapshot is unchanged.");
      }
      renameSync(tmp,ledgerFile);
    } finally {rmSync(tmp,{force:true});}
  }
  assert(existsSync(ledgerFile),"Missing reviewed ledger");
  console.log(checkbook().length,"verified checkbook lines",source.sha256);
}
sync().catch(e=>{console.error(e);process.exitCode=1});
