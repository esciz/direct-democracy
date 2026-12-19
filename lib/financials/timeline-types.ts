export type TimelineSource = { url: string; label: string };
export type TimelineEvent = {
  kind: "contribution" | "vote" | "contract" | "invoice" | "payment";
  day: string | null; // Exact public YYYY-MM-DD only. Leave missing dates unknown.
  label: string;
  description: string;
  cents?: number;
  status: "documented" | "possible" | "conflict" | "pending";
  sources: TimelineSource[];
  recipient?: string; // Recipient as filed. Never infer participation in a vote.
  reference?: string; // Public document, check, item, contract or PO number
};
export type TimelineCase = {
  id: string; // Stable URL slug, unique within jurisdiction
  company: string;
  title: string;
  ref: string; // Short public reference
  summary: string; // Resident takeaway, including key evidence limit
  events: TimelineEvent[];
  gaps: string[]; // Specific missing evidence
  archive: string; // Existing on-site supporting records path
};
