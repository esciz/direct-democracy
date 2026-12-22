import type { SourceTopic } from "./source-topics";

export const types = {
  video: "Body camera footage",
  report: "Police reports",
  spending: "Contracts & invoices",
  meetings: "Minutes & votes",
  email: "Emails & messages",
  other: "Other records",
} as const;
export type Kind = keyof typeof types;
export const isIncident = (kind: Kind) => kind === "video" || kind === "report";
export const levels = ["Local", "State", "Federal"] as const;
export type Level = typeof levels[number];

// Official instructions are kept alongside direct portals so people can check
// the handoff independently. No destination is constructed from a form field.
export type Office = {
  id: string;
  level: Level;
  name: string;
  scope: "police" | "general" | "directory";
  state?: "NV";
  source: string;
  portal?: string;
  email?: string;
  help: string;
};

const carson = "https://www.carsoncity.gov/services/public-records-requests";
const secretary = "https://nvsos.gov/index.aspx?page=1307";
export const cameraLaw = "https://www.leg.state.nv.us/NRS/NRS-289.html#NRS289Sec830";
export const offices: readonly Office[] = [
  {
    id: "carson-sheriff", name: "Carson City Sheriff’s Office", level: "Local", state: "NV", scope: "police",
    source: carson, email: "ccsorecords@carsoncity.gov",
    help: "Use the Sheriff’s records address. Video research can involve fees.",
  },
  {
    id: "washoe-sheriff", name: "Washoe County Sheriff’s Office", level: "Local", state: "NV", scope: "police",
    source: "https://www.washoesheriff.com/administrative_bureau/administrative-services-division/records/records-section.php",
    portal: "https://sheriff-washoecounty.govqa.us/WEBAPP/_rs/supporthome.aspx?lp=1",
    help: "Use the Sheriff’s portal for deputies’ records. Reno and Sparks have separate police departments. For help, contact Records at 775-328-3023.",
  },
  {
    id: "reno-police", name: "Reno Police Department", level: "Local", state: "NV", scope: "police",
    source: "https://www.reno.gov/police/bureaus/support-services-bureau/records-section/index.php",
    portal: "https://reno.govqa.us/WEBAPP/_rs/",
    help: "Choose police records in the city portal. Reno lists 911 and dispatch requests separately. Police Records can help at 775-657-4639.",
  },
  {
    id: "sparks-police", name: "Sparks Police Department", level: "Local", state: "NV", scope: "police",
    source: "https://www.sparksnv.gov/police/i_want_to/obtain_copy_of_police_report.php",
    help: "Start with Police Records. For video, confirm the request process with staff at 775-353-2279, option 4.",
  },
  {
    id: "carson-city", name: "Carson City Clerk-Recorder", level: "Local", state: "NV", scope: "general",
    source: carson, email: "recordrequests@carsoncity.gov",
    help: "Use the city’s general records instructions. Courts and the Sheriff’s Office have separate contacts.",
  },
  {
    id: "washoe-county", name: "Washoe County", level: "Local", state: "NV", scope: "general",
    source: "https://www.washoecounty.gov/311/public-records-request.php",
    help: "Check the county’s contract search or use its general records form for other county business.",
  },
  {
    id: "other-local", name: "Another local agency", level: "Local", scope: "directory",
    source: "https://www.usa.gov/local-governments",
    help: "Find your city, county or town. Look for the department’s public records page or contact the clerk to confirm who holds the records.",
  },
  {
    id: "nv-dps", name: "Nevada Department of Public Safety", level: "State", state: "NV", scope: "police",
    source: "https://www.dps.nv.gov/records-req/", portal: "https://nevadadps.govqa.us/WEBAPP/_rs/SupportHome.aspx",
    help: "For Highway Patrol footage, name that division in your request. Crash reports can have a separate process. DPS Records is at 775-684-4953.",
  },
  {
    id: "nv-sos", name: "Nevada Secretary of State", level: "State", state: "NV", scope: "general",
    source: secretary, email: "sosrecords@sos.nv.gov",
    help: "For elections and campaign filings, check the public search first. Business entity copies have a separate ordering process.",
  },
  {
    id: "nv-business", name: "Nevada Secretary of State, Commercial Recordings", level: "State", state: "NV", scope: "general",
    source: secretary,
    help: "Use the separate business document copies order form. Review the price and the official instructions before ordering. The draft can help identify the documents.",
  },
  {
    id: "other-state", name: "Another state agency", level: "State", scope: "directory",
    source: "https://www.usa.gov/state-governments",
    help: "Select your state, then find the department’s public records office. Check its form, eligibility rules and fees.",
  },
  {
    id: "federal", name: "Federal agency or component", level: "Federal", scope: "directory",
    source: "https://www.foia.gov/agency-search.html",
    help: "Find the federal executive agency and specific office on FOIA.gov. Follow its filing instructions. Congress and federal courts have different processes.",
  },
];

export function choices(level: Level, kind: Kind) {
  return offices.filter(o => o.level === level
    && !(isIncident(kind) && o.scope === "general")
    && !(o.id === "nv-business" && kind !== "other"));
}

const topics: Record<SourceTopic, [Kind, string, string]> = {
  "carson-payments": ["spending", "carson-city", "Check number, vendor and purchase date"],
  "washoe-invoices": ["spending", "washoe-county", "Invoice or check number and vendor"],
  "washoe-grants": ["spending", "washoe-county", "Grant, recipient and award date"],
  "washoe-contracts": ["spending", "washoe-county", "Contract number, vendor and agenda item"],
  "washoe-votes": ["meetings", "washoe-county", "Commission meeting, motion number and roll call"],
  "nevada-minutes": ["meetings", "", "Board, meeting date and agenda item"],
  "washoe-campaigns": ["other", "nv-sos", "Campaign report, candidate, year and quarter"],
  "nevada-campaigns": ["other", "nv-sos", "Filing or amendment, candidate, office and reporting period"],
  "nevada-businesses": ["other", "nv-business", "Company name, entity number and dated filing"],
};

export function requestHref(topic: SourceTopic, check?: string) {
  return "/records/request?topic=" + topic +
    (topic === "carson-payments" && check && /^\d{9}$/.test(check) ? "&check=" + check : "");
}

export function startingPoint(topic?: SourceTopic, check?: unknown) {
  const [kind, officeId, example] = topic ? topics[topic] : ["video" as const, "", ""];
  // Only a fixed-format public check reference can prefill text via a link.
  const description = topic === "carson-payments" && typeof check === "string" && /^\d{9}$/.test(check)
    ? "Carson City check " + check + ". Please include the invoice breakdown and related purchase orders for this check."
    : "";
  return { kind, officeId, example, description };
}
