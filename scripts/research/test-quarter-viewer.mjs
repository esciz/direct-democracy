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
for (const bad of [url+"\n"+url, "https://example.invalid/login"]){
  const r=spawnSync(process.execPath,[cli],{input:bad,encoding:"utf8",timeout:4000});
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
  async function render(body, options={}) {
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
      return await oneNavigation(page,url);
    }finally{
      await ctx.close();
      assert.deepEqual(attempts,[["GET",url]]);
    }
  }
  const rendered=await render(html);
  assert.doesNotMatch(rendered,/excluded-|<script|hidden|address|phone|password|@/i);
  const verify="from quarter_form import parse_form; import json; print(json.dumps(parse_form(sys.stdin.buffer.read(),sys.argv[2]),sort_keys=True))";
  assert.deepEqual(JSON.parse(python(verify,rendered)),JSON.parse(python(verify,html)));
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
