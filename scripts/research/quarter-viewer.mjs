/** One anonymous public document. Never log URLs, source pages or navigation errors. */
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";

const max = 8 * 1024 * 1024;
const report = /^https:\/\/www\.nvsos\.gov\/S[Oo]SCandidateServices\/AnonymousAccess\/ViewCCEReport\.aspx\?syn=((?:[A-Za-z0-9+/=]|%[A-Fa-f0-9]{2})+)$/;

export function viewerUrl(text) {
  const m = typeof text === "string" && text.length <= 256 && report.exec(text);
  if (!m || !/^[A-Za-z0-9+/]{22}==$/.test(decodeURIComponent(decodeURIComponent(m[1]))) ||
      new URL(text).href !== text) throw Error("bad_source");
  return text;
}

export function checkResponse(code, headers) {
  const values = name => headers.filter(x=>x.name.toLowerCase()===name).map(x=>x.value);
  const types = values("content-type"), sizes = values("content-length");
  if (code !== 200 || types.length !== 1 || !/^text\/html(?:\s*;|$)/i.test(types[0]) ||
      values("location").length || values("refresh").length || values("content-disposition").some(v=>/attachment/i.test(v)) ||
      sizes.length > 1 || sizes.some(n=>!/^\d+$/.test(n) || Number(n)<1 || Number(n)>max)) throw Error("response");
}

// Intercept at both stages so a rejected HTTP redirect cannot trigger a second request.
// All subresources and child documents stay blocked even if the source changes.
export async function oneNavigation(page, url) {
  viewerUrl(url);
  const session = await page.context().newCDPSession(page);
  const {frameTree} = await session.send("Page.getFrameTree");
  const frame = frameTree.frame.id;
  let started = false, accepted = false, blocked = false;
  session.on("Fetch.requestPaused", async event => {
    const {requestId, request, responseStatusCode, responseHeaders} = event;
    try {
      if (event.resourceType !== "Document" || event.frameId !== frame || request.method !== "GET" ||
          request.url !== url || event.redirectedRequestId || event.responseErrorReason) throw Error("request");
      if (responseStatusCode === undefined) {
        if (started) throw Error("repeat");
        started = true;
      } else {
        if (!started || accepted) throw Error("repeat");
        checkResponse(responseStatusCode,responseHeaders ?? []);
        accepted = true;
      }
      await session.send("Fetch.continueRequest",{requestId});
    } catch {
      if (event.resourceType === "Document") blocked = true;
      await session.send("Fetch.failRequest",{requestId,errorReason:"BlockedByClient"}).catch(()=>{});
    }
  });
  await session.send("Fetch.enable",{patterns:[
    {urlPattern:"*",requestStage:"Request"},
    {urlPattern:"*",resourceType:"Document",requestStage:"Response"}
  ]});
  const response = await page.goto(url,{timeout:15000,waitUntil:"load"});
  if (!accepted || blocked || response?.status()!==200 || page.url()!==url ||
      response.request().redirectedFrom() || page.frames().length!==1) throw Error("navigation");
  const bytes = await response.body();
  if (bytes.length > max || !/<\/html>\s*$/i.test(bytes.subarray(-2048).toString("utf8"))) throw Error("document");
  const out = await project(page,url);
  if (blocked || page.url()!==url || page.frames().length!==1) throw Error("navigation");
  return out;
}

// Keep only the fields used by quarter_form.py, copied from rendered table cells.
// No form values, signatures, hidden controls, schedule rows or address fields.
export async function project(page,url) {
  viewerUrl(url);
  const {html,links} = await page.evaluate(source => {
    const need = value => { if (!value) throw Error("invalid_form"); };
    const visible = el => el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
      el.getClientRects().length > 0;
    const text = el => el.innerText.replace(/\s+/g," ").trim();
    const field = name => {
      const cells=document.querySelectorAll('[id$="_mobjReportSummary_'+name+'" i]');
      need(cells.length===1 && visible(cells[0]));
      return cells[0];
    };
    need(!document.querySelector('base,iframe,frame,object,embed,meta[http-equiv="refresh" i],input[type="password"]'));
    const title=document.title.match(/^20\d\d Contributions & Expenses Report #([1-4])( \(Amended\))?(?: - Secretary of State of Nevada)?$/);
    need(title && document.querySelectorAll("title").length===1);
    const end=field("trAffirmationsAndSignature");
    const before = node => !!(node.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING);
    const output=document.implementation.createHTMLDocument(document.title);
    const table=output.body.appendChild(output.createElement("table"));
    const add=(row,value,id="")=>{
      need(value.length <= 250 && !value.includes("@"));
      const cell=row.insertCell();
      if(id)cell.id="view_mobjReportSummary_"+id;
      cell.textContent=value;
      return cell;
    };
    const fields=table.insertRow();
    for(const id of ["tdCandidateNameCell","tdOfficeCell","tdDistrictCell"]){
      const cell=field(id);
      need(cell.tagName==="TD" && before(cell) && (text(cell)||id==="tdDistrictCell"));
      add(fields,text(cell),id);
    }
    const box=(td,control,id="")=>{
      need(visible(control) && control.type==="checkbox" && control.checked===control.defaultChecked);
      const copy=td.appendChild(output.createElement("input"));
      copy.type="checkbox";
      if(id)copy.id="view_mobjReportSummary_"+id;
      if(control.checked)copy.setAttribute("checked","");
    };
    const controls=table.insertRow();
    for(const name of ["chkCANDIDATE","chkAMENDED"]){
      const control=field(name);
      need(before(control) && control.checked===(name==="chkCANDIDATE"||!!title[2]));
      box(controls.insertCell(),control,name);
    }
    for(const control of document.querySelectorAll('input[id*="_mobjReportSummary_chk" i]:checked')){
      if(before(control))need(/_mobjReportSummary_chk(?:CANDIDATE|AMENDED)$/i.test(control.id));
    }
    const links=[];
    let stamp=false,filed=false,summary=false,expenses=false,selected=0,line=0;
    for(const tr of document.querySelectorAll("tr")){
      if(tr===end || end.contains(tr))break;
      if(tr.contains(end) || tr.querySelector("table"))continue;
      const cells=Array.from(tr.cells), values=cells.map(text);
      const label=values[0]||"";
      const body=values.join(" ").trim();
      if(!body)continue;
      if(stamp || label==="FILED"){
        need(visible(tr) && !filed && cells.length===1 && visible(cells[0]));
        if(stamp){
          need(/^[A-Z][a-z]{2} \d{1,2},? 20\d\d$/.test(label));
          filed=true;
        }
        stamp=!stamp;
        add(table.insertRow(),label);
      }else if(/^Report #/.test(body)){
        const controls=tr.querySelectorAll('input[type="checkbox"]');
        const anchors=tr.querySelectorAll("a");
        need(visible(tr) && controls.length===1 && anchors.length<=1 && !summary &&
             /^Report #[1-4] - Due .{1,40} Period: .{1,36} - .{1,36}$/.test(body));
        const row=table.insertRow();
        box(row.insertCell(),controls[0]);
        if(controls[0].checked){
          need(anchors.length===1 && body.startsWith("Report #"+title[1]+" "));
          selected++;
        }
        const destination=add(row,body);
        if(anchors.length){
          const raw=anchors[0].getAttribute("href");
          need(raw && visible(anchors[0]) && !/[\s\\#]/.test(raw));
          const href=new URL(raw,source).href;
          links.push(href);
          const a=output.createElement("a");
          a.href=href;
          a.textContent=body;
          destination.replaceChildren(a);
        }
      }else if(label==="CONTRIBUTIONS SUMMARY" || label==="EXPENSES SUMMARY" ||
               (summary && /^(?:[1-9]|1[0-2])\. /.test(label))){
        need(visible(tr) && cells.every(visible));
        if(label==="CONTRIBUTIONS SUMMARY"){
          need(!summary && cells.length===3 && values[1]==="This Period" && /^Cumulative\b/.test(values[2]));
          summary=true;
        }else if(label==="EXPENSES SUMMARY"){
          need(!expenses && line===8 && cells.length===1);
          expenses=true;
        }else{
          line++;
          need(label.startsWith(line+". ") && expenses===(line>=9) &&
               (cells.length===3 || (cells.length===4 && !values[1])) &&
               values.slice(-2).every(x=>/^\$ ?[\d,]+\.\d\d$/.test(x)));
        }
        const row=table.insertRow();
        for(const value of values)add(row,value);
      }
    }
    need(filed && selected===1 && expenses && line===12);
    add(table.insertRow(),"","trAffirmationsAndSignature");
    return {html:output.documentElement.outerHTML,links};
  },url);
  for(const href of links)viewerUrl(href);
  if(Buffer.byteLength(html)>65536)throw Error("size");
  return html;
}

export async function isolatedBrowser() {
  const executablePath=process.env.QUARTER_CHROME || undefined;
  if(executablePath && !path.isAbsolute(executablePath))throw Error("browser");
  const env=Object.fromEntries(["PATH","HOME","TMPDIR","LANG","LC_ALL","TZ"].flatMap(
    key=>process.env[key] ? [[key,process.env[key]]] : []));
  return chromium.launch({executablePath,headless:true,timeout:8000,env});
}

async function main() {
  if(process.argv.length!==2 || process.stdout.isTTY)throw Error("usage");
  let input="";
  for await(const chunk of process.stdin){
    input+=chunk.toString("utf8");
    if(input.length>258)throw Error("size");
  }
  const url=viewerUrl(input.replace(/\r?\n$/,""));
  const browser=await isolatedBrowser();
  let html;
  try {
    const context=await browser.newContext({javaScriptEnabled:false,serviceWorkers:"block",acceptDownloads:false});
    html=await oneNavigation(await context.newPage(),url);
  }finally{
    await browser.close();
  }
  process.stdout.write(html);
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(()=>{process.exitCode=2;});
}
