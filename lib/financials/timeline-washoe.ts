import { checkbooks, compare, money, records, sum, type Runtime } from "./nevada-records";
import type { TimelineCase, TimelineEvent, TimelineSource } from "./timeline-types";

type Trail = typeof records.trails[number];
type Action = Trail["actions"][number];
type Invoice = typeof records.invoices[number];
type ReviewedLine = Action["lines"][number] | Invoice["lines"][number];

const ledger = { label: "Washoe checkbook (CSV)", url: checkbooks.washoe };
const portal = (url: string) => ({ label: "County contract record", url });
const file = (label: string, cid: number, fid: number, page = 1) => ({
  label, url: `https://washoe.cobblestone.software/public/ViewFile.aspx?fid=${fid}&cid=${cid}#page=${page}`,
});
const minutes = (a: Action) => ({ label: "Board minutes · " + a.ref, url: a.minutes });

function contributions(t: Trail): TimelineEvent[] {
  // "Exact" compares the filed name with the reviewed label, not a corporate ID.
  return t.receipts.filter(g => g.exact).map(g => {
    const r = records.reports[g.report];
    return {
      day: g.date, kind: "contribution", status: "documented", cents: g.cents,
      label: "Contribution reported by " + r.candidate + "’s campaign", recipient: r.candidate,
      reference: `Row ${g.row}, entry ${g.entry}`,
      description: `Filed as “${g.name}” for ${r.office}. ${r.period}.`,
      sources: [{ label: r.amended ? "Amended state filing" : "State filing", url: r.url }],
    };
  });
}

// Amounts cover only the matching lines of each document. A clearing reference
// identifies the accounting entry, not the invoice settled by that entry.
function postings(
  reviewed: ReviewedLine[],
  describe: (rows: ReviewedLine[], cents: number) => Pick<TimelineEvent, "label" | "description" | "status">,
  sources: TimelineSource[],
  lines = reviewed.map(l => ({ doc: l.doc, day: l.posted, cents: l.cents })),
): TimelineEvent[] {
  const baseline = Map.groupBy(reviewed, l => l.doc);
  return Array.from(Map.groupBy(lines, l => l.doc), ([doc, group]) => {
    const cents = sum(group);
    const matched = baseline.get(doc) ?? [];
    // A verified addition can share an existing document number but carries
    // no clearing fields. Never apply a baseline clearance to a larger group.
    const complete = matched.length === group.length;
    const first = matched[0];
    const confirmed = complete && first.clearing && first.cleared && matched.every(l =>
      l.clearing === first.clearing && l.cleared === first.cleared && l.cleared >= l.posted);
    const trace = confirmed
      ? `The ledger shows a clearing date of ${first.cleared} under reference ${first.clearing}.`
      : "Clearing details are unverified for this amount.";
    const detail = describe(complete ? matched : [], cents);
    return {
      kind: "payment", day: group.every(l => l.day === group[0].day) ? group[0].day : null,
      reference: "Document " + doc, cents, sources: [ledger, ...sources], ...detail,
      description: trace + " " + detail.description,
    };
  });
}

function boardAction(a: Action, possibleTotal?: number): TimelineEvent {
  // Riverbend's reviewed comparison amount is after change order 1. The board
  // voted on the original bid, recorded with the motion in minutes 25-0042.
  const riverbend = a.ref === "25-0042";
  const mover = riverbend ? "Commissioner Andriola" : a.mover;
  const second = riverbend ? "Commissioner Garcia" : a.seconder;
  const amount = riverbend ? 40_328_785 : a.amount;
  const limits = [
    a.ceiling && `A separate ${money(a.ceiling - amount)} contingency brought the project limit to ${money(a.ceiling)}.`,
    a.revised && `This increase brought the contract to ${money(a.revised)}.`,
    a.ref === "26-0113" && "The county also set aside $5.35 million for its own project costs.",
    possibleTotal !== undefined && `Later postings to related accounts total ${money(possibleTotal)}. The contract match is uncertain.`,
  ].filter(Boolean).join(" ");
  return {
    kind: "vote", status: "documented", day: a.day, cents: amount,
    label: (riverbend ? "Construction award" : a.kind) + " approved " + a.tally,
    reference: `${a.ref} · Item ${riverbend ? "11" : a.item}`,
    description: `${a.title}. ${mover} moved approval and ${second} seconded. ${limits}`.trim(),
    sources: [minutes(a), ...a.sources.filter(s => s.label === "Board file")],
  };
}

function contracts(t: Trail): TimelineEvent[] {
  const record = portal(t.contract);
  if (t.id === "plenium") return [{
    day: "2026-02-10", kind: "contract", status: "documented", reference: "GMP 2",
    label: "Agreement for the second phase of construction",
    description: "The agreement names Plenium Builders, Inc. The campaign filings use the shorter name Plenium Builders. The contract implements the same limit the board approved.",
    sources: [record, file("Agreement · parties", 3283, 4486), file("Price schedule", 3283, 4486, 3)],
  }];
  const reference = "PO " + t.po;
  if (t.id === "snc") return [{
    day: "2025-07-25", kind: "contract", status: "documented", reference,
    label: "Pleasant Valley consulting agreement took effect", cents: 29_888_100,
    description: "This purchase order covers preconstruction consulting for Reach 3. The road award and construction package are separate.",
    sources: [record, file("Original agreement", 2782, 3848), file("Amendment naming PO", 2782, 4815)],
  }];
  if (t.id === "lepori") return [{
    day: "2025-01-27", kind: "contract", status: "documented", reference,
    label: "Riverbend construction agreement took effect",
    description: "The amendment confirms the original effective date. The county portal lists approval on January 14, while the board minutes record the vote on January 21.",
    sources: [record, file("Original effective date", 2302, 3215), minutes(t.actions[0])],
  }, {
    day: "2025-02-07", kind: "contract", status: "documented", reference,
    label: "County corrected the contractor name and revised the price", cents: t.actions[0].amount,
    description: "An amendment corrected Inc. to LLC. Change order 1 added $498.04 for a sign, bringing the contract to the amount shown.",
    sources: [file("Name correction", 2302, 3215), file("Change order 1", 2302, 3214)],
  }];
  return [];
}

function contractor(t: Trail, runtime: Runtime | null): TimelineCase {
  const events = contributions(t);
  const reviewed = t.actions.map(action => ({ action, ...compare(action, runtime) }));
  for (const { action, lines, total } of reviewed) {
    events.push(boardAction(action, reviewed.length > 1 ? total : undefined), ...postings(action.lines, matched => {
      const scope = matched.length ? [...new Set(matched.map(row => row.code))] : [];
      const codes = scope.length ? " · " + scope.join(", ") : "";
      return {
        label: "County posting · " + action.title, status: "possible",
        description: `Vendor ${action.vendor}${codes} · account ${action.account}. This does not establish payment against ${action.ref}.`,
      };
    }, [minutes(action), ...action.sources.filter(s => s.label !== "Board file")], lines));
  }
  events.push(...contracts(t));
  const base = {
    id: t.id, company: t.company, title: t.contractTitle, events,
    ref: t.actions.map(a => a.ref).join(" · "),
    archive: "/records?section=trails&q=" + encodeURIComponent(t.company),
  };
  const { total, docs } = reviewed[0];
  if (t.id === "plenium") return {
    ...base,
    summary: `Vice Chair Garcia moved approval of the remodel. Her campaign later reported $1,000 under the Plenium Builders name. The ${money(total)} posted across ${docs.length} documents may cover more than this phase.`,
    gaps: [
      "Payment applications are needed to separate earlier work from the second construction agreement.",
      "The filing omits the corporate suffix. A name and sequence of dates alone cannot establish influence.",
    ],
  };
  if (t.id === "lepori") return {
    ...base,
    summary: `Commissioner Garcia seconded the award. Her campaign reported $500 from the LLC the following year. The county posted ${money(total)} to related project codes, compared with a revised price of ${money(t.actions[0].amount)}.`,
    gaps: [
      "Final invoices and any further change orders would explain which charges belong to this purchase order.",
      "Another filing omits LLC and is excluded. The later receipts do not establish a link to the decision.",
    ],
  };
  return {
    ...base, title: "Street resurfacing and Pleasant Valley sewer work",
    summary: "Jon Killoran’s campaign reported $1,000 eleven days before three approvals. The minutes name Herman and Hill as mover and seconder. These records do not show Killoran participating in those votes.",
    gaps: [
      "The slurry seal account spans multiple years. Bid numbers are missing from the ledger.",
      "The sewer work needs separate payment applications for the two construction packages and the consulting amendment.",
    ],
  };
}

function bill(invoice: Invoice, day: string, description: string, status: TimelineEvent["status"]): TimelineEvent {
  return {
    kind: "invoice", day, status, reference: invoice.invoice, cents: invoice.invoiceCents,
    label: invoice.title, description,
    sources: [portal(invoice.portal), ...invoice.sources.filter(s => s.url.includes("ViewFile.aspx"))],
  };
}

function axon(apd: Invoice, da: Invoice): TimelineCase {
  const vote = apd.sources.filter(s => s.url.includes("legistar.com"));
  return {
    id: "axon", company: apd.company, title: "Justice software and licenses", ref: "24-0783",
    archive: "/records?section=invoices&q=Axon",
    summary: "The county approved a ten-year limit covering four offices. One invoice has offsetting entries and the other names a different billing office. Neither establishes the amount ultimately paid.",
    events: [{
      day: "2024-11-19", kind: "vote", status: "documented", reference: "24-0783 · Item 23",
      label: "Board approved the contract amendment 5-0", cents: 3_224_336_744,
      description: "Vice Chair Herman moved approval and Commissioner Andriola seconded. The limit covers the Sheriff, District Attorney and two public defense offices over 120 months.",
      sources: vote,
    }, {
      day: "2025-07-01", kind: "contract", status: "documented", reference: "County record 2739",
      label: "Public defense license term began",
      description: "The county lists an annual charge through June 2026 and links the invoice to document 1926002526.",
      sources: [portal(apd.portal)],
    }, bill(apd, "2025-07-08", "The invoice and county record both identify document 1926002526.", "documented"),
    ...postings(apd.lines, (_, cents) => ({
      label: cents < 0 ? "Offsetting entry" : "County posted the invoice amount", status: "conflict",
      description: `The charge and offset net to ${money(sum(apd.lines))}. Whether a separate payment settled the invoice remains unclear.`,
    }), [portal(apd.portal), file("Invoice reference", 2739, 3790)]), {
      day: "2026-01-01", kind: "contract", status: "documented", reference: "County record 3644",
      label: "District Attorney license term began",
      description: "The portal assigns the 2026 license charge to the District Attorney under the 2024 agreement.",
      sources: [portal(da.portal)],
    }, bill(da, "2026-01-27", "The invoice bills the Sheriff and lists an amendment credit with a positive amount due. No single reviewed Axon entry matches this balance.", "conflict")],
    gaps: ["The county’s payment records need to identify any replacement payment and explain how the second bill was allocated."],
  };
}

function kone(invoice: Invoice): TimelineCase {
  return {
    id: "kone", company: invoice.company, title: "Elevator maintenance", ref: "41474350",
    archive: "/records?section=invoices&q=Kone",
    summary: "Two monthly postings match one invoice down to all five account allocations. Either could cover July. The records do not establish a duplicate payment.",
    events: [{
      kind: "contract", day: "2025-07-01", status: "documented", reference: "Contract 41474350",
      label: "Preventive maintenance term began",
      description: "The county lists a recurring service agreement. Repair calls and the later Parr modernization fall outside this review.",
      sources: [portal(invoice.portal), ...invoice.sources],
    }, bill(invoice, "2025-07-01", "The invoice covers July alone. Its allocation sheet splits the bill into twelve charges.", "documented"),
    ...postings(invoice.lines, () => ({
      label: "Possible match for July maintenance", status: "possible",
      description: "All five allocations match. The ledger lacks an invoice number, so clearance cannot identify which bill was paid.",
    }), invoice.sources)],
    gaps: ["A payment voucher identifying invoice " + invoice.invoice + " would distinguish the July and August postings."],
  };
}

export function washoeTimelines(runtime: Runtime | null): TimelineCase[] {
  const verified = runtime?.washoe.status === "verified" ? runtime : null;
  const cases = ["plenium", "snc", "lepori"].flatMap(id => {
    const trail = records.trails.find(t => t.id === id);
    return trail ? [contractor(trail, verified)] : [];
  });
  const invoice = (id: string) => records.invoices.find(i => i.invoice === id);
  const apd = invoice("INUS359703"), da = invoice("INUS418084"), elevator = invoice("871729997");
  if (apd && da) cases.push(axon(apd, da));
  if (elevator) cases.push(kone(elevator));
  return cases;
}
