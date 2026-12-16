import { readBoundedDocumentBody, validatedDocumentType } from "../public-meetings/document-download";
import { absolutizeUrl, isAccessDeniedBlocked, isIncapsulaBlocked, isNevadaSosNotFoundPage, type NvSosFetchStatus } from "./pipeline";

export function classifySosResponse(contentType: string | null, body: Buffer, status: number, url: string): NvSosFetchStatus {
  const prefix = body.subarray(0, 4096).toString("utf8");
  if (status === 404 || isNevadaSosNotFoundPage(prefix)) return "not_found";
  if (isIncapsulaBlocked(prefix)) return "blocked_incapsula";
  if (isAccessDeniedBlocked(prefix)) return "blocked_access_denied";
  if (status === 403 || status === 401) return "forbidden";
  if (status !== 200) return "error_http";
  try {
    if (validatedDocumentType(body, url, contentType) === "application/pdf") return "success_pdf";
  } catch {
    return "error_http";
  }
  return /<html\b|<!doctype html/i.test(prefix) ? "success_html" : "error_http";
}

// The session, if present, belongs to the official site only. Recheck redirects
// before sending any headers, including redirects from an old report URL.
export async function fetchSosDocument(source: string, cookie: string | null, referer?: string | null, fetchImpl = fetch) {
  const signal = AbortSignal.timeout(30_000);
  const maxBytes = 50 * 1024 * 1024;
  let url = absolutizeUrl(source, "https://www.nvsos.gov/");
  for (let hop = 0; hop <= 4; hop++) {
    if (!url) throw new Error("Unapproved Nevada SoS source");
    const response = await fetchImpl(url, {
      redirect: "manual",
      signal,
      headers: {
        "User-Agent": "DirectDemocracySourceIngestion/0.1 (+https://directyourdemocracy.com; public-record-cache)",
        Accept: "text/html,application/pdf,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        ...(referer && absolutizeUrl(referer, url) ? { Referer: referer } : {}),
        ...(cookie && new URL(url).hostname === "www.nvsos.gov" ? { Cookie: cookie } : {}),
      },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      url = location && absolutizeUrl(location, url);
      continue;
    }
    const body = await readBoundedDocumentBody(response, maxBytes, signal);
    const contentType = response.headers.get("content-type");
    const status = classifySosResponse(contentType, body, response.status, source);
    return { body, response, contentType, status };
  }
  throw new Error("Too many Nevada SoS redirects");
}
