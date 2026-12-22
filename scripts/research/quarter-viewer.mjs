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
export async function oneNavigation(page, url, schedules=false) {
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
  // A public viewer challenge is not a malformed filing. Classify it without
  // following the iframe or retaining any resource, cookies or incident IDs.
  if (schedules && accepted && page.url()===url &&
      await page.locator('iframe[src*="/_Incapsula_Resource"]').count())throw Error("source_challenge");
  if (!accepted || blocked || response?.status()!==200 || page.url()!==url ||
      response.request().redirectedFrom() || page.frames().length!==1) throw Error("navigation");
  const bytes = await response.body();
  if (bytes.length > max || !/<\/html>\s*$/i.test(bytes.subarray(-2048).toString("utf8"))) throw Error("document");
  const out = await project(page,url,schedules);
  if (blocked || page.url()!==url || page.frames().length!==1) throw Error("navigation");
  return out;
}

// Keep only the fields used by quarter_form.py, copied from rendered table cells.
// Schedule projection is opt-in. The default intentionally omits all schedules.
export async function project(page,url,schedules=false) {
  viewerUrl(url);
  if(typeof schedules!=="boolean")throw Error("mode");
  const {html,links} = await page.evaluate(({source,schedules}) => {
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
      if(!before(tr))break;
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
    if(schedules){
      // Only paired date/amount cells leave this page. Omit party, description,
      // address, hidden controls, links and original attributes even in headers.
      const layout={
        Contributions:[6,1,2,"DATE OF CONTRIBUTION","AMOUNT OF CONTRIBUTION"],
        Commitments:[3,1,2,"DATE OF COMMITMENT","AMOUNT OF COMMITMENT"],
        InKindContributions:[7,1,3,"DATE OF IN KIND CONTRIBUTION","VALUE OR COST OF IN KIND CONTRIBUTION"],
        InKindCommitments:[3,1,2,"DATE OF IN KIND WRITTEN COMMITMENT","VALUE OF IN KIND WRITTEN COMMITMENT"],
        Expenses:[4,2,3,"DATE OF EXPENSE","AMOUNT OF EXPENSE"],
        InKindExpenses:[4,2,3,"DATE OF IN KIND EXPENSE","VALUE OR COST OF IN KIND EXPENSE"]
      };
      const cellsOf=(row,width)=>{
        const cells=Array.from(row.cells);
        need(visible(row) && cells.length===width && cells.every(c=>
          c.tagName==="TD" && c.colSpan===1 && c.rowSpan===1 && visible(c)));
        return cells;
      };
      const scalar=cell=>{
        const value=text(cell);
        need(value.length<=26 && cell.textContent.replace(/\s+/g," ").trim()===value);
        return value;
      };
      const values=cell=>{
        const children=cell.querySelectorAll("table");
        if(!children.length)return [scalar(cell)];
        const inner=children[0];
        need(children.length===1 && inner.parentElement===cell && visible(inner) && inner.rows.length &&
             Array.from(cell.childNodes).every(c=>c===inner || (c.nodeType===3 && !c.textContent.trim())));
        return Array.from(inner.rows,row=>scalar(cellsOf(row,1)[0]));
      };
      const found=new Set();
      for(const grid of document.querySelectorAll('table[id*="_dg" i]')){
        const m=/^ctl[0-9]+_mobj(\w+)_dg(\w+)$/.exec(grid.id);
        need(m && Object.hasOwn(layout,m[1]) && m[1].replace(/^InKind/,"")===m[2] && !found.has(m[1]) &&
             visible(grid) && !before(grid) && !end.contains(grid) && !grid.querySelector("script,input,template"));
        found.add(m[1]);
        const [width,di,ai,dateLabel,amountLabel]=layout[m[1]];
        const rows=Array.from(grid.rows);
        need(rows.length>=2 && rows[0].className==="CHeader");
        const header=cellsOf(rows[0],width);
        need(text(header[di])===dateLabel && text(header[ai])===amountLabel);
        const copy=output.body.appendChild(output.createElement("table"));
        copy.id="view_mobj"+m[1]+"_dg"+m[2];
        const body=copy.createTBody();
        const emit=(stamp,money,cls)=>{
          const row=body.appendChild(output.createElement("tr"));
          row.className=cls;
          for(let i=0;i<width;i++)add(row,i===di ? stamp : i===ai ? money : "");
        };
        emit(dateLabel,amountLabel,"CHeader");
        let emitted=false;
        for(const tr of rows.slice(1)){
          need(tr.className==="CUserData");
          const cells=cellsOf(tr,width);
          if(cells.every(c=>!c.textContent.trim() && !c.querySelector("table")))continue;
          const dates=values(cells[di]), amounts=values(cells[ai]);
          need(dates.length===amounts.length);
          // Use an index, not a Set. Repeated payments may be identical.
          for(let i=0;i<dates.length;i++){
            need(/^\d{1,2}\/\d{1,2}\/20\d\d$/.test(dates[i]) &&
              /^(?:-\$ ?|\$ ?-?)(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}$/.test(amounts[i]));
            emit(dates[i],amounts[i],"CUserData");
            emitted=true;
          }
        }
        if(!emitted)emit("","","CUserData");
      }
      need(found.size===Object.keys(layout).length);
    }
    return {html:output.documentElement.outerHTML,links};
  },{source:url,schedules});
  for(const href of links)viewerUrl(href);
  if(Buffer.byteLength(html)>(schedules?max:65536))throw Error("size");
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
  const schedules=process.argv.length===3 && process.argv[2]==="--schedules";
  if((process.argv.length!==2 && !schedules) || process.stdout.isTTY)throw Error("usage");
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
    html=await oneNavigation(await context.newPage(),url,schedules);
  }finally{
    await browser.close();
  }
  process.stdout.write(html);
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(error=>{
    process.exitCode=process.argv[2]==="--schedules" && error.message==="source_challenge" ? 3 :
      process.argv[2]==="--schedules" && error.message?.includes("invalid_form") ? 4 : 2;
  });
}
