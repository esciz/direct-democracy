// Review output only. Accept current file evidence from the same process that
// hashed the PDFs and sidecars. Never consume a previously saved audit as input.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { cleanMeetingText } from "../../lib/public-meetings/meeting-brief";
import { costContext, meetingMoney } from "../../lib/public-meetings/meeting-money";
import { popplerPages } from "../../lib/public-meetings/pdf-pages";
import type { FiscalReference } from "../../lib/public-meetings/carson-listings";
import type { PublicMeetingRecord as Meeting, PublicMeetingItemRecord as Item } from "../../lib/public-meetings/types";
import { agendaExcerpt, citySections, decisionTrails, matchCityItem, minutesAdoptions } from "./carson-decisions";
import { draftMinutes, fiscalCase, type ReadSource } from "./carson-packet-evidence";
import { spendingReview } from "./carson-spending";
import broadcasts from "../fixtures/carson-broadcast-notes.json";
import type { groupProceedings } from "./carson-proceedings";

type Listing = { id: string; day: string; body: string; past: boolean; records: string[]; completeMinutes: boolean;
  proceedings: ReturnType<typeof groupProceedings> };
type Audit = { today: string; generatedAt: string; listings: Listing[]; browseCoverage: { all: Record<string, number> } };
const pending: Record<string, [host: string, item: string, first: number, last: number]> = {
  "2026-11-02": ["2026-12-15","5.B",13,16],
  "2026-11-13": ["2026-12-17","6.a",7,9],
  "2026-11-19": ["2026-12-17","6.b",11,22],
};

export function writeLedger(audit: Audit, meetings: Meeting[], items: Map<string, Item[]>, read: ReadSource) {
  const owner = new Map(meetings.map(m => [m.id, m]));
  const scopes = audit.listings.filter(l => l.past).flatMap(l => l.proceedings.records);
  const checked = scopes.map(scope => {
    const doc = read(owner.get(scope.meetingId)!, "minutes", scope.url);
    assert(doc && doc.documentId === scope.documentId && doc.textHash === scope.textHash && doc.hash === scope.pdfHash, scope.url);
    const pages = popplerPages(doc.content, scope.filePages);
    assert(pages);
    return { scope, pages };
  });
  const byId = new Map(checked.map(c => [c.scope.documentId, c]));
  const adoptions = checked.flatMap(c => minutesAdoptions(c, scopes));
  const listings = audit.listings.map(l => {
    const m = owner.get(l.id)!;
    const info = pending[l.day];
    const host = info && l.past && !l.proceedings.records.length &&
      audit.listings.find(h => h.day === info[0] && h.body === l.body && h.proceedings.expected.length === 1);
    const packet = host && owner.get(host.id);
    const draft = packet ? draftMinutes(l.day, l.proceedings.expected[0], ...info, read(packet, "packet", packet.packet_url)) : undefined;
    // Captions are review leads. Isolate them entirely from motion matching,
    // vote totals and the count of written proceedings.
    const note = broadcasts.find(n => n.day === l.day &&
      m.video_url === "https://carsoncity.granicus.com/MediaPlayer.php?view_id=2&clip_id=" + n.clip);
    let broadcast;
    if (note && l.past && read(m, "agenda", m.agenda_url)?.hash === note.agendaHash) {
      assert(/^[\w-]{11}$/.test(note.video));
      const seconds = (s: string) => s.split(":").reduce((n, value) => n * 60 + Number(value), 0);
      assert(seconds(note.from) > 0 && seconds(note.through) > seconds(note.from));
      broadcast = { ...note, url: "https://www.youtube.com/watch?v=" + note.video + "&t=" + seconds(note.from) + "s" };
    }
    // Only borrow a recording from an agenda-verified school pair. Some
    // district packets own the browse result while the city owns the player.
    const videos = l.body === "School Board" && l.records.length === 2 ? l.records.flatMap(id => {
      const r = owner.get(id);
      const clip = r?.agenda_url?.match(/^https:\/\/carsoncity\.granicus\.com\/AgendaViewer\.php\?view_id=2&clip_id=(\d+)$/)?.[1];
      return clip && r?.video_url === "https://carsoncity.granicus.com/MediaPlayer.php?view_id=2&clip_id=" + clip
        ? [r.video_url] : [];
    }) : [];
    return { ...l, draft, broadcast, title: m.title, url: m.agenda_url ?? m.packet_url ?? m.video_url,
      video: m.video_url ?? (videos.length === 1 ? videos[0] : null) };
  });

  const rows = listings.filter(l => l.body !== "School Board").flatMap(l => {
    const m = owner.get(l.id)!;
    const agenda = read(m, "agenda", m.agenda_url);
    const packet = l.body === "Supervisors" && ["2026-05-21", "2026-10-01", "2026-10-15", "2026-11-05"].includes(l.day)
      ? read(m, "packet", m.packet_url) : undefined;
    const records = l.past && l.proceedings.issue !== "duplicate_body" ? l.proceedings.records : [];
    const sections = records.flatMap(r => citySections(byId.get(r.documentId)!));
    const targets = (items.get(l.id) ?? []).filter(i => i.source_document_type !== "minutes" && /^\d{1,2}\.[a-z]$/i.test(i.item_number ?? ""));
    const text = cleanMeetingText(agenda?.content ?? "");
    const slots = Map.groupBy(targets, i => i.item_number!.toLowerCase());
    return targets.map(item => {
      const number = item.item_number!.toLowerCase();
      const excerpt = agendaExcerpt(item.source_text);
      const current = agenda && item.source_document_type === "agenda" && item.parser_status === "source_excerpt" &&
        item.source_url === agenda.url && item.source_document_hash === agenda.hash && excerpt.toLowerCase().startsWith(number + " ") &&
        text.includes(excerpt) && slots.get(number)?.length === 1;
      const amounts = current ? meetingMoney(excerpt) : [];
      const result = current ? matchCityItem(number, item.source_text, sections) : undefined;
      const section = result?.section;
      const motion = result?.motion;
      const reason = !current ? "Recheck source excerpt" : !l.past ? "Meeting pending" :
        !records.length ? l.draft ? "Packet draft only" : "Minutes pending" :
        !section && l.proceedings.issue ? "Incomplete or conflicting board records" : result?.reason;
      const status = motion ? motion.type : reason === "Discussion" ? "discussion" :
        !l.past || !l.proceedings.records.length ? "pending" : "hold";
      const fiscal = current && packet ? fiscalCase(l.day, number, packet, amounts) : undefined;
      // Keep the joint agenda label when a missing or conflicting board
      // record leaves the actual item owner uncertain.
      const body = section?.scope.body ?? (l.proceedings.expected.length > 1 ? l.proceedings.expected.join(" + ") : l.body);
      return {
        id: item.id, listingId: l.id, day: l.day, number, body,
        text: current ? excerpt : "Open the original record to verify this item.",
        url: current ? agenda.url : l.url, agendaHash: current ? agenda.hash : undefined, agendaTextHash: current ? agenda.textHash : undefined,
        minutes: section && { documentId: section.scope.documentId, url: section.scope.url, first: section.first, last: section.last },
        motion, reason, status, amounts, fiscal, consentReference: section?.consentReference, note: current ? costContext(excerpt) : null,
      };
    });
  });
  const matched = rows.filter(r => r.motion);
  const motions = new Map(matched.map(r => [r.motion!.key, r.motion!]));
  const trails = decisionTrails(rows);
  const summary = { ...audit.browseCoverage.all, trails: trails.length,
    packetDrafts: listings.filter(l => l.draft).length,
    adoptions: adoptions.filter(a => !a.conflict).length, caveatedAdoptions: adoptions.filter(a => a.conflict).length,
    items: rows.length, matched: matched.length, motions: motions.size,
    consentItems: matched.filter(r => r.status === "consent").length, consentMotions: [...motions.values()].filter(m => m.type === "consent").length,
    recommendations: matched.filter(r => r.status === "recommendation").length, discussions: rows.filter(r => r.status === "discussion").length,
    pending: rows.filter(r => r.status === "pending").length, hold: rows.filter(r => r.status === "hold").length,
    moneyMatches: matched.filter(r => r.amounts.length).length, fiscalReports: rows.filter(r => r.fiscal).length,
  };
  assert.equal(rows.length, summary.matched + summary.discussions + summary.pending + summary.hold);
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  // Reconcile independent staff and agenda figures in integer cents. There is
  // no sum of all tagged amounts. Only these identified relationships qualify.
  const at = (date: string, number: string) => {
    const hit = rows.filter(r => r.day === "2026-" + date && r.number === number && r.fiscal);
    assert.equal(hit.length, 1, "Recheck fiscal source " + date + " " + number);
    return hit[0];
  };
  const cents = (r: typeof rows[number]) => r.amounts.map(a => {
    assert(a.cents);
    return BigInt(a.cents);
  });
  for (const n of ["11.a","11.b"]) {
    const excluded = at("10-15", n);
    assert(!excluded.motion && excluded.consentReference?.key === at("10-15","11.c").motion?.key,
      "Reconcile the October 15 written motion and broadcast");
  }
  const recommendation = at("05-21","26.a"), authorization = at("05-21","30.a");
  assert.deepEqual(cents(recommendation), cents(authorization));
  assert.deepEqual(cents(authorization), [BigInt(693880300)]);
  assert(authorization.motion?.tally === "4-1-0" && authorization.motion.action.includes("2026-R-10"));
  const quill = ["15.a","15.b","15.c"].map(n => at("10-01", n));
  assert(quill.every((r, i) => r.text.includes(["20300294","25300022","25300256"][i]) && /Quill Water Treatment Plant/i.test(r.text) &&
    r.amounts.length === 2 && r.amounts[0].role === "Proposed increase" && r.amounts[1].role === "Revised ceiling" &&
    r.motion?.tally === "4-1-0" && r.motion.type === "separate" && /^approve .*as presented/i.test(r.motion.action)));
  assert.equal(new Set(quill.map(r => r.motion!.key)).size, 3);
  const increases = quill.map(r => cents(r)[0]);
  const change = increases.reduce((total, value) => total + value);
  assert.deepEqual(increases, [57999300,58000000,32118000].map(BigInt));
  assert.equal(change, BigInt(148117300));
  const project = { ids: quill.map(r => r.id), increaseCents: String(change), contingencyCents: String(increases[1]) };
  const [subtotal, base, alternate, reserve, limit] = cents(at("11-05", "9.a"));
  assert(base + alternate === subtotal && subtotal + reserve === limit && limit === BigInt(159921130 + 38259600));
  const [materials, installation, labor, margin] = cents(at("10-15", "11.c"));
  assert(labor + margin === installation && materials + installation === BigInt(122526884));
  const [award, extra, total] = cents(at("11-05", "9.b"));
  assert(award + extra === total && total - BigInt(27500000) === BigInt(2090000));
  const [, firstRate, firstLimit, , secondRate, fullLimit] = cents(at("11-05", "7.a"));
  assert(firstRate * BigInt(8) === firstLimit && firstLimit + secondRate * BigInt(12) === fullLimit);
  const [decrease, remaining, repeated] = cents(at("10-01", "10.a"));
  assert(decrease === repeated && remaining + decrease === BigInt(15700000));
  const spending = spendingReview(rows, listings, owner, read);
  const output = { spending, project, asOf: audit.today, generatedAt: audit.generatedAt, reviewStatus: "needs_human_review", summary, listings, rows, adoptions, trails };
  const folder = ".local/carson-minutes";
  mkdirSync(folder, { recursive: true });
  const html = readFileSync("scripts/fixtures/carson-ledger.html", "utf8")
    .replace("/*ACCOUNTS*/", () => readFileSync("scripts/fixtures/carson-spending.js", "utf8"))
    .replace("/*PAYMENTS*/", () => readFileSync("scripts/fixtures/carson-payments.js", "utf8"))
    .replace("/*LEDGER*/", () => JSON.stringify(output).replaceAll("<", "\\u003c"));
  // Each record states its accounting basis. A blank means no matched
  // schedule. Negative final-minus-actual is over budget on this line.
  const annual = spending.packets.find(p => p.day === "2026-12-17")!;
  const june = spending.packets.find(p => p.day === "2026-06-18")!;
  const csvText = (lines: (string|number|null|undefined)[][]) => lines
    .map(line => line.map(x => typeof x === "string" ? '"' + x.replaceAll('"', '""') + '"' : x ?? "").join(",")).join("\r\n") + "\r\n";
  const csv = csvText([["period_end","fund","measure","original_budget_usd","june_amended_usd","final_budget_usd","actual_usd",
    "final_minus_actual_usd","source","amendment_source"], ...[...spending.budget.funds,...spending.budget.services].flatMap(f => {
    const record = ["2026-06-30",f.name,"basis" in f ? f.basis + " operating expenses" : "Governmental expenditures",
      "original" in f ? f.original : undefined,f.amendment?.budget,f.budget,f.actual,f.variance,annual.url + "#page=" + f.page,
      f.amendment && june.url + "#page=" + f.amendment.page];
    if (!("capital" in f) || !f.capital) return [record];
    return [record, ["2026-06-30",f.name,"Cash paid for capital assets",null,null,f.capital.budget,f.capital.actual,
      f.capital.variance,annual.url + "#page=" + (f.page + 1),null]];
  })]);
  const { construction, payments } = spending;
  const packetUrl=(day:string)=>spending.packets.find(d=>d.day===day)!.url;
  const fromItem=(id:string)=>{
    const item=rows.find(r=>r.id===id)!;
    return item.minutes!.url+"#page="+item.motion!.first;
  };
  const {tyler,solenis,priorSolenis}=payments;
  const samples=[
    ...payments.contracts.map(p=>({p,title:p.title,basis:p.basis,contract:p.award.contract,
      vote:p.award.url+"#page="+p.award.first,invoice:"",evidence:""})),
    ...payments.projects.map(p=>{
      const c=construction.contracts.find(r=>r.contract===p.schedule)!;
      return {p,title:c.title,basis:p.basis,contract:"",vote:c.award?c.award.url+"#page="+c.award.first:"",
        invoice:"",evidence:annual.url+"#page=310"};
    }),
    {p:tyler,title:tyler.title,basis:tyler.basis,contract:"",vote:fromItem(tyler.rowId),invoice:tyler.invoice.id,
      evidence:packetUrl("2026-04-16")+"#page=150"},
    {p:priorSolenis,title:priorSolenis.title,basis:priorSolenis.basis,contract:"",vote:fromItem(priorSolenis.rowId),invoice:"",evidence:""},
    ...[solenis,solenis.later].map(p=>({p,title:p===solenis?solenis.title:"Solenis · later FY2027 purchase",
      basis:p===solenis?solenis.basis:"supplier_and_fiscal_account",contract:"",vote:fromItem(solenis.rowId),invoice:"",
      evidence:packetUrl("2026-08-06")+"#page=218"})),
  ];
  // Use one row per distribution. Never repeat a payment total on each line.
  const lines=csvText([["review_case","link_basis","contract_in_ledger","supplier","vendor_id","payment_check_number",
    "ledger_invoice_id","supplier_invoice_reference","distribution_id","ledger_date","fiscal_year","account",
    "ledger_description","signed_paid_line_usd","other_lines_on_check","register_comparison","issued","clear_date_at_cutoff",
    "register_source","approval_source","additional_evidence","public_download","download_sha256"],
    ...samples.flatMap(s=>s.p.payments.flatMap(p=>p.lines.map(line=>[
      s.title,s.basis,s.contract,s.p.name,s.p.vendor,p.id,line.invoice,s.invoice,line.key,line.day,line.fy,line.account,
      line.description,(line.cents/100).toFixed(2),p.mixed?"yes":"no",p.register?.state??"outside reviewed registers",
      p.register?.issued,p.register?.cleared,p.register?packetUrl(p.register.reportDay)+"#page="+p.register.page:"",
      s.vote,s.evidence,payments.source.url,payments.source.sha256,
    ])))]);
  const differentTotals=csvText([["register_meeting","payment_check_number","type","issued","clear_date_at_cutoff",
    "ledger_invoice_ids","register_usd","ledger_usd","register_less_ledger_usd","register_source","public_download","download_sha256"],
    ...payments.differences.map(d=>[d.reportDay,d.id,d.type,d.issued,d.cleared,d.invoices.join(" | "),
      (d.registerCents/100).toFixed(2),(d.ledgerCents/100).toFixed(2),(d.deltaCents/100).toFixed(2),
      packetUrl(d.reportDay)+"#page="+d.page,payments.source.url,payments.source.sha256])]);
  const periodCsv=csvText([["meeting","entries","exact_matches","matched_usd","of_which_cleared_at_cutoff_usd",
    "different","different_register_usd","different_ledger_usd","no_number_match","void","register_source"],
    ...payments.periods.map(p=>[p.day,p.total,p.matched,(p.matchedCents/100).toFixed(2),(p.clearedCents/100).toFixed(2),
      p.differences,(p.differentRegisterCents/100).toFixed(2),(p.differentLedgerCents/100).toFixed(2),p.absent,p.voids,
      packetUrl(p.day)+"#page="+spending.reports.find(r=>r.day===p.day)!.first])]);
  const purchases = csvText([["program","fy2026_original_limit_usd","fy2026_reported_spent_usd","cutoff",
    "fy2026_spending_and_encumbrances_upper_bound_usd","fy2027_separate_limit_usd","fy2026_minutes","spending_source",
    "fy2027_minutes","qualification"],...spending.purchases.map(p=>{
    const row = rows.find(r=>r.id===p.rowId)!;
    const source = spending.packets.find(d=>d.day===p.day)!;
    return [p.title,p.limitCents/100,p.actualCents===null?null:p.actualCents/100,p.cutoff,
      p.combinedUpperCents===null?null:p.combinedUpperCents/100,p.nextLimitCents/100,p.vote.url+"#page="+p.vote.first,
      source.url+"#page="+p.detail,row.minutes!.url+"#page="+row.motion!.first,p.note];
  })]);
  const contracts = csvText([["as_of","project","supplier","schedule_contract","award_contract","award_date","body","item",
    "original_limit_usd","schedule_bid_usd","work_completed_usd","remaining_commitment_usd","contract_paid_usd","comparison",
    "note","schedule_source","award_source"],...construction.contracts.map(c=>[
      construction.day,c.title,c.vendor,c.contract,c.award?.contract,c.award?.day,c.award?.board,c.award?.item,
      c.award && (c.award.limitCents/100).toFixed(2),c.bid,c.completed,c.remaining,c.contractPaidCents,c.basis,
      c.note,annual.url + "#page=" + construction.page,c.award && c.award.url+"#page="+c.award.first])]);
  for (const [file, content] of [["funds.csv", csv], ["payment-lines.csv", lines], ["register-comparison.csv", periodCsv], ["different-totals.csv", differentTotals], ["construction.csv", contracts], ["purchases.csv", purchases], ["ledger.json", JSON.stringify(output, null, 2) + "\n"], ["index.html", html],
      ["spending.html", html.replace('data-start="cost"', 'data-start="spending"')],
      ["payments.html",html.replace('data-start="cost"', 'data-start="spending" data-filter="contracts"')]]) {
    const path = folder + "/" + file;
    const tmp = path + "." + process.pid + ".tmp";
    writeFileSync(tmp, content);
    renameSync(tmp, path);
  }
  // The runtime receives only verifiable page locations. No draft decision,
  // commentary, vote or inferred cost becomes a public fact through this file.
  const references: FiscalReference[] = rows.flatMap(r => r.fiscal && r.agendaHash && r.url ? [{ id: r.id, meetingId: r.listingId, number: r.number, day: r.day,
    hash: r.fiscal.hash, url: r.fiscal.url, agendaHash: r.agendaHash, agenda: r.url, page: r.fiscal.last }] : []);
  function financialPages(row: typeof rows[number], page: number, related: FiscalReference["related"]) {
    const packet = spending.packets.find(p => p.day === row.day);
    assert(packet && row.agendaHash && row.url);
    references.push({ id: row.id, meetingId: row.listingId, number: row.number, day: row.day, hash: packet.hash,
      url: packet.url, agendaHash: row.agendaHash, agenda: row.url, page, related });
  }
  financialPages(rows.find(r=>r.id===tyler.rowId)!,149,[{page:150,label:"Invoice"},{page:152,label:"Invoice total"}]);
  financialPages(rows.find(r=>r.id===solenis.rowId)!,217,[{page:218,label:"Order amount"},{page:219,label:"Price letter"}]);
  for (const p of spending.purchases) {
    financialPages(rows.find(r => r.id === p.rowId)!, p.staff, [
      { page:p.detail, label:p.actualCents===null ? "Spending and commitments" : "FY2026 spending" },
    ]);
  }
  for (const report of spending.reports) {
    financialPages(rows.find(r => r.id === report.rowId)!, report.staff, [{ page: report.last, label: "Payment register" }]);
  }
  financialPages(rows.find(r => r.day === "2026-12-17" && r.number === "17.a")!, 202, [
    { page: 284, label: "Governmental funds" }, { page: 303, label: "Budget notes" },
    { page: 310, label: "Construction commitments" },
    { page: 346, label: "General Fund" }, { page: 347, label: "Grant Fund" },
    { page: 393, label: "911 Surcharge Fund" }, { page: 432, label: "Water cash flows" },
  ]);
  financialPages(rows.find(r => r.day === "2026-06-18" && r.number === "22.c")!, 1569, [
    { page: 1577, label: "General Fund" }, { page: 1582, label: "Grant Fund" },
  ]);
  const refs = "data/generated/carson-fiscal-pages.json";
  const staging = refs + "." + process.pid + ".tmp";
  writeFileSync(staging, JSON.stringify(references, null, 2) + "\n");
  renameSync(staging, refs);
  console.log({ ledger: folder, ...summary });
  return output;
}
export type Ledger = ReturnType<typeof writeLedger>;
