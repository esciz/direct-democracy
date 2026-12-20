import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { filingKind } from "../lib/nv-sos/filing";
import { NV_SOS_PATHS, sha256, stripHtml, type NvSosExtractedDocument } from "../lib/nv-sos/pipeline";

// An Aurora index can list returns for several offices. Only the identity on
// this specific candidate form can establish the race for its amounts.
export function candidateFormHeader(raw: string) {
  const html = raw.replace(/<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi, " ");
  if (filingKind(html) !== "candidate") return null;
  const field = (cell: string) => {
    const expr = new RegExp('<td\\b[^>]{0,180}\\s+id="[^"]{1,100}_mobjReportSummary_td' + cell + 'Cell"[^>]{0,180}>([^<]{0,150})</td>', "gi");
    const values = [...html.matchAll(expr)];
    return values.length === 1 ? stripHtml(values[0][1]).replace(/\s+/g, " ") : null;
  };
  const candidate_name = field("CandidateName");
  const office = field("Office");
  const district = field("District");
  if (!candidate_name || !office || district === null || /not specified|unspecified|unknown|^n\/?a$/i.test(office)) return null;
  // The district cell may hold only a county (e.g. Douglas). Never combine
  // distinct numbered seats when the office label omits or conflicts with it.
  const seat = /District (\d{1,2})$/i.exec(office)?.[1];
  if (/\d/.test(district) && (!seat || !new RegExp("^(?:District )?0?" + seat + "$", "i").test(district))) return null;
  return { candidate_name, office };
}

export async function candidateFormIdentity(document: NvSosExtractedDocument, text: string) {
  if (document.content_kind !== "html" || document.filing_kind !== "candidate" ||
      !/^https:\/\/(?:www\.)?nvsos\.gov\//i.test(document.source_url)) return null;
  const file = path.resolve(document.cached_path);
  if (!file.startsWith(NV_SOS_PATHS.htmlDir + path.sep)) return null;
  const info = await stat(file).catch(() => null);
  if (!info?.isFile() || info.size > 50 * 1024 * 1024) return null;
  const bytes = await readFile(file);
  if (sha256(bytes) !== document.sha256) return null;
  const html = bytes.toString("utf8");
  if (stripHtml(html) !== text.trim()) return null;
  const header = candidateFormHeader(html);
  return header && { ...header, candidate_form_sha256: document.sha256 };
}
