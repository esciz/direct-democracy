import { choices, isIncident, type Kind, type Level, types } from "./request-routes";

export const blank = {
  agency: "", description: "", date: "", through: "", time: "", location: "", reference: "", officer: "",
  report: false, dashcam: false,
};
export type Details = typeof blank;

const requests: Record<Kind, string> = {
  video: "body-worn camera video and accompanying audio from each officer who recorded this incident",
  report: "the incident report and any supplemental reports for this incident",
  spending: "the relevant contracts, purchase orders, invoices and payment records",
  meetings: "the meeting minutes, recorded votes and any meeting recording",
  email: "existing emails and messages matching the details below",
  other: "the existing records described below",
};

function validDay(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

export function draftRequest(kind: Kind, level: Level, officeId: string, d: Details) {
  const office = choices(level, kind).find(o => o.id === officeId);
  const agency = office?.scope === "directory" ? d.agency.trim() : office?.name;
  const incident = isIncident(kind);
  const federal = level === "Federal";
  const business = office?.id === "nv-business";
  const video = kind === "video";
  const problems: string[] = [];
  if (!office) problems.push("Choose the agency that holds the records.");
  else if (!agency) problems.push("Enter the agency or office name.");
  if (d.date && !validDay(d.date) || !incident && d.through && !validDay(d.through)) {
    problems.push("Check the date.");
  } else if (!incident && d.date && d.through && d.through < d.date) {
    problems.push("The end date must be on or after the start date.");
  }
  if (incident) {
    if (!d.reference.trim() && !(d.date && d.location.trim() && (d.time.trim() || d.description.trim()))) {
      problems.push("Add a case number or give the date, location and either a time or a brief description.");
    }
  } else if (!d.description.trim()) {
    problems.push("Describe the records you want.");
  }

  const details = incident ? [
    d.reference.trim() && "Case or incident number " + d.reference.trim(),
    d.date && "Incident date " + d.date,
    d.time.trim() && "Local time window · " + d.time.trim(),
    d.location.trim() && "Location · " + d.location.trim(),
    d.officer.trim() && "Officer or unit · " + d.officer.trim(),
    d.description.trim(),
  ] : [
    d.description.trim(),
    d.date && "From " + d.date,
    d.through && "Through " + d.through,
  ];
  const records = [business ? "copies of the business filings identified below" : requests[kind]];
  if (video && d.report) records.push("the related incident report");
  if (incident && d.dashcam) records.push("the related dash camera video and audio");

  const title = federal ? "FOIA request" : business ? "Business document inquiry" : "Public records request";
  const opening = federal ? "Under the Freedom of Information Act, I request " :
    office?.state === "NV" && !business ? "Under the Nevada Public Records Act, I request " :
    "I request ";
  const body = [
    business ? title : title + " — " + types[kind],
    agency ? "To the records office at " + agency + "," : "Dear records officer,",
    opening + new Intl.ListFormat("en-US").format(records) + ".",
    details.filter(Boolean).join("\n"),
    (video || (incident && d.dashcam)) && "Please preserve the requested recordings while you process this request.",
    "I prefer electronic copies. Please give me an estimate and wait for my approval before incurring any charges.",
    !business && "If any material is withheld, please release the rest with redactions, cite the legal basis for withholding and explain any review options. If a copy is unavailable, please tell me how to arrange inspection.",
    "If another office holds these records, please direct me to it. Thank you.",
  ].filter(Boolean).join("\n\n");
  return { office, body, problems };
}
