/** Offline only. Fulfil every navigation from a synthetic report in a disconnected context. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkResponse, isolatedBrowser, oneNavigation, viewerUrl } from "./quarter-viewer.mjs";

const service = "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn=";
const id = "A".repeat(20)+"%252b%252f%253d%253d";
const url = service + id;
const python = (code, input) => execFileSync("python3", ["-I","-B","-c",
  "import sys; sys.path.insert(0,sys.argv[1]); "+code,
  fileURLToPath(new URL("./quarters/",import.meta.url)), url],{input,encoding:"utf8",stdio:["pipe","pipe","pipe"]});
const html = python("from test_quarter_form import make_form; print(make_form())")
  .replace("Test%2BString%3D",id);
const cli = fileURLToPath(new URL("./quarter-viewer.mjs",import.meta.url));

assert.equal(viewerUrl(url),url);
assert.equal(viewerUrl(url.replace("/SOS","/SoS")),url.replace("/SOS","/SoS"));
for (const bad of [url+"#a",url+"&order=true",url+"\n",url+" ",url.replace("https:","http:"),
  url.replace("gov/","gov.invalid/"),url.replace("www.", "name@www."),url.replace("/SOS","/../SOS"),
  service+"A".repeat(21)+"==",service+"%3F".repeat(22)+"==",url.replace("%252b","%25252b")]){
  assert.throws(()=>viewerUrl(bad));
}
for (const bad of [url+"\n"+url, "https://example.invalid/login"])for(const args of [[],["--schedules"]]){
  const r=spawnSync(process.execPath,[cli,...args],{input:bad,encoding:"utf8",timeout:4000});
  assert.equal(r.status,2);
  assert.equal(r.stdout+r.stderr,"");
}
const type={name:"Content-Type",value:"text/html; charset=utf-8"};
checkResponse(200,[type]);
for(const status of [204,301,302,303,307,308,401,403,429,503])assert.throws(()=>checkResponse(status,[type]));
for(const h of [[],[type,type],[type,{name:"Content-Length",value:"999999999"}],
  [type,{name:"location",value:url}],[type,{name:"refresh",value:"1"}],
  [type,{name:"Content-Disposition",value:"attachment"}]])assert.throws(()=>checkResponse(200,h));

const browser=await isolatedBrowser();
try {
  async function render(body, options={}, schedules=false) {
    const ctx=await browser.newContext({offline:true,javaScriptEnabled:false,serviceWorkers:"block",acceptDownloads:false});
    const attempts=[];
    try{
      await ctx.route("**/*",async route=>{
        const request=route.request();
        attempts.push([request.method(),request.url()]);
        if (attempts.length!==1 || request.url()!==url) return route.abort();
        await route.fulfill({status:200,contentType:"text/html",body,...options});
      });
      const page=await ctx.newPage();
      return await oneNavigation(page,url,schedules);
    }finally{
      await ctx.close();
      assert.deepEqual(attempts,[["GET",url]]);
    }
  }
  const rendered=await render(html);
  assert.doesNotMatch(rendered,/excluded-|<script|hidden|address|phone|password|@/i);
  const verify="from quarter_form import parse_form; import json; print(json.dumps(parse_form(sys.stdin.buffer.read(),sys.argv[2]),sort_keys=True))";
  assert.deepEqual(JSON.parse(python(verify,rendered)),JSON.parse(python(verify,html)));

  const schedule=python("from test_schedule_form import build; print(build())")
    .replace("Test%2BString%3D",id);
  const verifySchedule="from schedule_form import parse_schedules; import json; print(json.dumps(parse_schedules(sys.stdin.buffer.read(),sys.argv[2]),sort_keys=True))";
  const scheduled=body=>render(body,{},true);
  await assert.rejects(scheduled('<html><body><iframe src="/_Incapsula_Resource?example"></iframe></body></html>'),/source_challenge/);

  // The sparse Actions checkout has no archived pages. On a full checkout,
  // exercise the same disconnected harness with the three public pinned forms.
  if(process.argv[2]==="--archive-fixtures"){
    let entries=0;
    for(let i=0;i<3;i++){
      const original=python("sys.path.insert(0,sys.argv[1]+'/..'); import hashlib, filing_audit as a; "+
        "pin=list(a.PINS)["+i+"]; raw=a.copy_path(a.ROOT,pin).read_bytes(); "+
        "assert hashlib.sha256(raw).hexdigest()==pin; sys.stdout.buffer.write(raw)")
        .replace(/(href="[^"]*ViewCCEReport\.aspx\?syn=)[^"]+"/,(_all,prefix)=>prefix+id+'"');
      const expected=python(verifySchedule,original);
      const projected=await scheduled(original);
      assert.ok(python(verifySchedule,projected)===expected,"archive projection changed");
      entries+=JSON.parse(expected).events.length;
    }
    assert.equal(entries,1297);
  }
  const shown=await scheduled(schedule);
  assert.doesNotMatch(shown,/excluded|<script|hidden|address|phone|password|@|CANDIDATE NAME|description|party/i);
  assert.doesNotMatch(await render(schedule),/CUserData|_dg|06\/11\/2025/);
  const decoded=JSON.parse(python(verifySchedule,shown));
  assert.deepEqual(decoded,JSON.parse(python(verifySchedule,schedule)));
  assert.equal(decoded.events.length,9);
  assert.equal(decoded.events.filter(([type,,n])=>type==="Monetary Contribution" && n===6517).length,2);
  const empty=python("from test_schedule_form import build; print(build(empty=True))")
    .replace("Test%2BString%3D",id);
  assert.deepEqual(JSON.parse(python(verifySchedule,await scheduled(empty))).events,[]);
  // One nested payment group longer than the historical 2,000-row threshold.
  const nested=values=>"<table>"+values.map(x=>"<tr><td>"+x+"</td></tr>").join("")+"</table>";
  const long=schedule.replace("<td>06/11/2025</td><td>$1.05</td>",
    "<td>"+nested(Array(2101).fill("06/11/2025"))+"</td><td>"+nested([...Array(2100).fill("$0.00"),"$1.05"])+"</td>");
  const projected=await scheduled(long);
  assert.ok(Buffer.byteLength(projected)>65536);
  const many=JSON.parse(python(verifySchedule,projected));
  assert.equal(many.events.length,2109);
  assert.deepEqual(many,JSON.parse(python(verifySchedule,long)));
  for(const [index,bad] of [
    html,
    schedule.replace("DATE OF CONTRIBUTION","OTHER"),
    schedule.replace("ctl04_mobjCommitments_dgCommitments","ctl04_mobjExpenses_dgExpenses"),
    schedule.replace("ctl04_mobjCommitments_dgCommitments","ctl04_mobjUnknown_dgUnknown"),
    schedule.replace('class="CUserData"','class="PageFooter"'),
    schedule.replace("<td>$1.05</td>","<td hidden>$1.05</td>"),
    schedule.replace("<td>$1.05</td>","<td colspan='2'>$1.05</td>"),
    schedule.replace("$1.05","$1.05<span hidden>hidden</span>"),
    schedule.replace("$1.05","excluded@example.invalid"),
    schedule.replace("<tr><td>$-5.00</td></tr>",""),
    schedule.replace("<td><table><tbody><tr><td>06/11/2025","<td>mixed<table><tbody><tr><td>06/11/2025"),
    schedule.replace("06/11/2025","06/11/2025 excluded"),
    schedule.replace("<body>",'<body><iframe src="about:blank"></iframe>')
  ].entries())await assert.rejects(scheduled(bad),"invalid schedule "+index);
  for (const markup of [
    html.replace("Ada Example",""),
    html.replace("Ada Example","Name@example.invalid"),
    html.replace("tdCandidateNameCell\"","tdCandidateNameCell\" hidden"),
    html.replaceAll("tdOfficeCell","tdWrongCell"),
    html.replace("FILED","UNFILED"),
    html.replace("checked=\"checked\"",""),
    html.replace("CONTRIBUTIONS SUMMARY","INCOMPLETE"),
    html.replace("<title>","<title>Access denied "),
    html.replace('href="View','href="https://outside.invalid/View'),
    html.replace("<body>",'<body><iframe src="about:blank"></iframe>'),
    html.replace("</html>","")
  ])await assert.rejects(render(markup));
  for(const options of [{status:403},{status:429},{status:302,headers:{location:"https://outside.invalid/"}},
    {contentType:"application/pdf"},{headers:{refresh:"0"}}])await assert.rejects(render(html,options));
  console.log("Offline private filing viewer checks passed.");
} finally {
  await browser.close();
}
