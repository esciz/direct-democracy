import review from "@/data/seed/carson-timeline.json";
import { checkbooks, money, records, sum, type Runtime } from "./nevada-records";
import type { TimelineCase, TimelineEvent, TimelineSource } from "./timeline-types";

type Purchase = typeof records.payments[number];
type Posting = { doc: string; day: string; cents: number; invoice?: string };
const ledger: TimelineSource = { url: checkbooks.carson, label: "City checkbook (CSV)" };
const registers: Record<string, { issued: string; cleared: string | null; source: string }> = review.registers;
const minutes = (clip: number, doc: string) =>
  "https://carsoncity.granicus.com/MinutesViewer.php?view_id=2&clip_id=" + clip + "&doc_id=" + doc;
const page = (url: string, n: number, label: string): TimelineSource =>
  ({ url: url.split("#")[0] + "#page=" + n, label: label + " · p. " + n });

// A payment may span several invoices or accounting lines. Count only the
// lines in this case. A register can include unrelated lines on the same check.
function payments(lines: Posting[], describe: (doc: string) => string): TimelineEvent[] {
  return Array.from(Map.groupBy(lines, line => line.doc), ([doc, group]) => {
    const register = registers[doc];
    const invoices = [...new Set(group.flatMap(l => l.invoice ? [l.invoice] : []))];
    const days = [...new Set(group.map(l => l.day))].sort();
    const added = group.some(l => !l.invoice);
    return {
      kind: "payment", reference: "Check " + doc, day: days.length === 1 ? days[0] : null,
      label: "City posted a payment", cents: sum(group), status: added ? "possible" : "documented",
      description: [
        describe(doc),
        invoices.length > 0 && (invoices.length === 1 ? "Ledger invoice " : "Ledger invoices ") + invoices.join(", ") + ".",
        days.length > 1 && "Posting dates " + days.join(", ") + ".",
        register && "Check issued " + register.issued + (register.cleared ? " and cleared " + register.cleared : "") + ".",
        added && "Includes a new ledger match awaiting review.",
      ].filter(Boolean).join(" "),
      sources: register ? [ledger, { label: "Check register", url: register.source }] : [ledger],
    };
  });
}

const boardAyes = "The minutes name Mayor Bagwell and Supervisors Giomi, Horton, Schuette and White voting yes.";
const bills = [
  { day: "2024-10-17", doc: "903116490", period: "Sept 9 to Oct 4, 2024",
    url: minutes(2539, "8052491b-ab49-11ef-ab4b-005056a89546"), page: 3 },
  { day: "2025-11-20", doc: "911111291", period: "Oct 6 to Nov 7, 2025",
    url: minutes(2780, "ecbe3723-dd39-11f0-bb28-005056a89546"), page: 2 },
];

function fandango(): TimelineCase {
  const purposes: Record<string, string> = {
    "903107367": "Volunteer appreciation deposit",
    "903116490": "Dinner at Casino Fandango",
    "911111291": "Volunteer brunch",
  };
  return {
    id: "casino-fandango", company: "Casino Fandango", ref: "City vendor 000395",
    title: "Campaign support and sheriff’s office event bills",
    summary: "Lori Bagwell’s 2024 campaign lists $2,500 under the Casino Fandango name. The city recorded " + money(sum(review.fandango)) +
      " in payments under that name. Mayor Bagwell voted to ratify groups of bills that included the 2024 and 2025 checks. Neither vote selected the vendor.",
    gaps: [
      "The campaign sources give a cycle total. The contribution date and the legal identity behind the shared name remain unverified.",
      "We still need the event invoices and the records showing how the city chose the vendor.",
    ],
    archive: "/officials/current-official-818378e0f1978802#campaign-finance",
    events: [
      {
        kind: "contribution", day: null, status: "possible", recipient: "Lori Bagwell", cents: 250_000,
        label: "Lori Bagwell’s mayoral campaign · 2024 election cycle",
        description: "Transparency USA lists Casino Fandango among Bagwell’s contributors. Carson Now reports the same amount. Both sources are summaries of campaign records.",
        sources: [
          { label: "Transparency USA · 2024", url: "https://www.transparencyusa.org/nv/candidate/lori-bagwell?cycle=2024-election-cycle" },
          { label: "Carson Now · Oct 10, 2024", url: "https://www.carsonnow.org/10/10/2024/political-funds-campaign-contributions-reports-for-local-carson-city-candidates" },
          { label: "State filing index", url: "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/CEFDSearchUU/CandidateDetails.aspx?o=EEuaaLaLjSFiGv5kH9IIIw%253d%253d&y=2024" },
        ],
      },
      ...payments(review.fandango, doc => "Sheriff’s administration · " + purposes[doc] + "."),
      ...bills.map((bill): TimelineEvent => ({
        kind: "vote", day: bill.day, label: "Board ratified a group of bills 5–0",
        reference: "Consent item 8.a · Check " + bill.doc, status: "documented",
        description: "The board ratified the city manager’s payment approvals for " + bill.period +
          ". The register includes this check. " + boardAyes,
        sources: [
          page(bill.url, bill.page, "Consent motion"), ...(bill.page === 2 ? [page(bill.url, 3, "Named vote")] : []),
          { label: "Check in the packet", url: registers[bill.doc].source },
        ],
      })),
    ],
  };
}

type Contract = {
  id: string; company: string; date: string; original: number; url: string;
  first: string; firstPage: number; item: string; change: string; reason: string; exhibit: TimelineSource;
};
const boardPacket = "https://d3n9y02raazwpg.cloudfront.net/carsoncity/d3052014-a84f-11ef-ab4b-005056a89546-9eacd081-8cb0-4b77-8ee9-9db9b8d926b3-1753979790.pdf";
const transportPacket = "https://d3n9y02raazwpg.cloudfront.net/carsoncity/e45e824a-ac3c-11ef-ab4b-005056a89546-9d6aaddd-e738-4e0e-9288-52aa96f0a98c-1754610206.pdf";
const contracts: Record<string, Contract> = {
  "25300205": {
    id: "lumos", company: "Lumos & Associates, Inc.", date: "2024-08-14", original: 17_870_000,
    url: minutes(2501, "092c30d2-79ce-11ef-9b71-005056a89546"), first: "5-C", firstPage: 5,
    item: "5-A", change: "2025-08-13", reason: "Additional soil and underground utility investigations",
    exhibit: page(transportPacket, 17, "Proposed amendment"),
  },
  "25300120": {
    id: "scs-engineers", company: "SCS Engineers", date: "2024-07-18", original: 32_334_500,
    url: minutes(2485, "fda2dcb0-5b56-11ef-bafe-005056a89546"), first: "12.h", firstPage: 6,
    item: "12.f", change: "2025-08-07", reason: "A second phase of groundwater and soil studies",
    exhibit: page(boardPacket, 363, "Proposed amendment"),
  },
  "25300016": {
    id: "sunstate", company: "Sunstate Companies, LLC", date: "2024-06-20", original: 10_621_300,
    url: minutes(2465, "6d3b880b-490b-11ef-8c72-005056a89546"), first: "13.c", firstPage: 5,
    item: "12.c", change: "2025-08-07", reason: "Extending maintenance through June 30, 2026",
    exhibit: page(boardPacket, 205, "Proposed amendment"),
  },
};

function contractVotes(p: Purchase, c: Contract): TimelineEvent[] {
  const rtc = c.id === "lumos";
  const body = rtc ? "Regional Transportation Commission" : "Board of Supervisors";
  const motion = rtc ? "The Regional Transportation Commission recorded the tally without a named roll call." :
    "The board voted on the consent agenda as a group. " + boardAyes;
  return [
    {
      day: c.date, kind: "vote", status: "documented", cents: c.original, reference: body + " · Item " + c.first,
      label: "Original contract approved 5–0", description: "The vote set the original limit for contract " + p.contract + ". " + motion,
      sources: [page(c.url, c.firstPage, "Contract item"), ...(rtc ? [] : [page(c.url, 2, "Consent vote")])],
    },
    {
      day: c.change, kind: "vote", status: "documented", cents: p.limit - c.original, reference: body + " · Item " + c.item,
      label: "Increase approved 5–0", description: c.reason + " raised the total limit to " + money(p.limit) + ". " +
        (c.id === "scs-engineers" ? "The minutes identify Stearns, Conrad and Schmidt, Consulting Engineers, Inc. as SCS Engineers. " : "") + motion,
      sources: [{ label: "Amendment in minutes", url: p.approval }, ...(rtc ? [] : [page(p.approval, 2, "Consent vote")]), c.exhibit],
    },
  ];
}

function otherVotes(p: Purchase, tyler: boolean): TimelineEvent[] {
  if (tyler) return [
    {
      day: "2026-01-31", kind: "invoice", label: "Annual software invoice", reference: "Invoice CI100-00252376",
      status: "documented", cents: p.paid, description: "Tyler billed for 31 license and support items covering March 5, 2026 through March 4, 2027.",
      sources: [page(p.detail, 150, "Invoice"), page(p.detail, 152, "Total")],
    },
    {
      day: "2026-04-16", kind: "vote", label: "Software purchase limit approved 5–0", reference: "Board of Supervisors · Consent item 11.b",
      status: "documented", cents: p.limit, description: "The board authorized annual licenses and support for the city’s finance system. " + boardAyes,
      sources: [page(p.approval, 4, "Named vote"), page(p.approval, 5, "Purchase"), page(p.detail, 148, "Staff report")],
    },
  ];
  return [
    {
      day: "2026-07-01", kind: "contract", label: "Chemical purchase order reported", status: "conflict",
      description: "Staff give July 1 as the order date. The staff explanation says " + money(p.paid) + " while the agenda lists " + money(p.limit) + ".",
      sources: [page(p.detail, 217, "Agenda amount"), page(p.detail, 218, "Staff explanation")],
    },
    {
      day: "2026-08-06", kind: "vote", label: "Board ratified the July order 5–0", status: "conflict", cents: p.limit,
      reference: "Board of Supervisors · Consent item 12.a",
      description: "This minutes figure counts toward the $150,000 annual limit for water treatment chemicals. The two July checks had already cleared. " + boardAyes,
      sources: [page(p.approval, 2, "Named vote"), page(p.approval, 4, "Ratification"), page(p.detail, 218, "Staff explanation")],
    },
  ];
}

function project(p: Purchase, runtime: Runtime | null): TimelineCase[] {
  const contract = contracts[p.contract];
  const tyler = p.vendor === "002057";
  if (!contract && !tyler && p.vendor !== "001896") return [];
  const extra = runtime?.carson.status === "verified" ? runtime.carson.data?.added[p.project] ?? [] : [];
  const lines = [...p.evidence, ...extra];
  const value = money(sum(lines));
  return [{
    id: contract?.id ?? (tyler ? "tyler-technologies" : "solenis"),
    company: contract?.company ?? (tyler ? "Tyler Technologies, Inc." : "Solenis, LLC"),
    title: contract?.id === "scs-engineers" ? "Landfill expansion engineering" :
      tyler ? "Annual software support" : contract ? p.project : "July water treatment chemicals",
    ref: contract ? "Contract " + p.contract : tyler ? "Invoice CI100-00252376" : "July 2026 order",
    summary: (contract ? "The city recorded " + value + " against the revised " + money(p.limit) +
      " limit. Payments reflect this project’s share of each check." :
      tyler ? "The invoice and cleared check agree at " + value + ", seven cents below the approved limit." :
      "Two checks total " + value + ", matching the staff explanation and exceeding the minutes figure by $3,000.") +
      (extra.length ? " The total includes " + money(sum(extra)) + " in new matches awaiting review." : ""),
    archive: "/records?section=payments&q=" + encodeURIComponent(p.project),
    gaps: [
      contract ? "The ledger identifies this contract. Supplier invoices are still needed to verify the work billed." :
        tyler ? "The ledger and supplier use different invoice IDs. The match relies on the vendor, purpose, account and exact amount." :
        "The original purchase order and invoices are needed to resolve the $3,000 discrepancy.",
      "No campaign contribution from this vendor has been verified in the records reviewed.",
    ],
    events: [
      ...(contract ? contractVotes(p, contract) : otherVotes(p, tyler)),
      ...payments(lines, () => contract ? "Amount assigned to contract " + p.contract + "." :
        tyler ? "The city divided this invoice between two accounts on one check." : "The ledger lists a Praestol chemical delivery."),
    ],
  }];
}

export function carsonTimelines(runtime: Runtime | null): TimelineCase[] {
  return [fandango(), ...records.payments.flatMap(p => project(p, runtime))];
}
