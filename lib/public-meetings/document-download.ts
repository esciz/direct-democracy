/** Read incrementally so oversized or stalled documents cannot monopolize the ingestion worker. */
export async function readBoundedDocumentBody(response: Response, maxBytes: number, signal: AbortSignal): Promise<Buffer> {
  if (!Number.isFinite(maxBytes) || maxBytes < 1) throw new Error("invalid_download_size_limit");
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > maxBytes) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("download_size_limit_exceeded");
  }
  if (signal.aborted) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("download_timeout_or_aborted");
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  let onAbort: () => void = () => undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reject(new Error("download_timeout_or_aborted"));
      void reader.cancel().catch(() => undefined);
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const result = await Promise.race([reader.read(), aborted]);
      if (result.done) break;
      length += result.value.byteLength;
      if (length > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw new Error("download_size_limit_exceeded");
      }
      chunks.push(result.value);
    }
    // Fetch transparently decodes gzip/br, whose declared length is compressed.
    if (!response.headers.has("content-encoding") && contentLength > 0 && length !== contentLength) {
      throw new Error("download_content_length_mismatch");
    }
    return Buffer.concat(chunks, length);
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    signal.removeEventListener("abort", onAbort);
    try { reader.releaseLock(); } catch { /* An aborted native stream may still be releasing its pending read. */ }
  }
}

/** A PDF link can return a sign-in form, a hosting error, or a partial 200.
 * Check the envelope here. Structural parsing still belongs to the extractor. */
export function pdfEnvelope(bytes: Buffer): "pdf" | "incomplete_pdf" | null {
  if (!/^\s*%PDF-\d\.\d\b/.test(bytes.subarray(0, 1024).toString("utf8"))) return null;
  return /%%EOF[\s\x00]*$/.test(bytes.subarray(-4096).toString("latin1")) ? "pdf" : "incomplete_pdf";
}

/** Inspect message headings, not arbitrary mentions in agenda text or script URLs. */
export function isDocumentErrorPage(bytes: Buffer) {
  const head = bytes.subarray(0, 16_384).toString("utf8");
  const marker = /^(?:(?:error\s*[:\-]?\s*|http\s+)?(?:401|403|404|429|500|502|503|504)\b|access denied|forbidden|captcha|just a moment|attention required|sign in|log ?in|authentication required|request blocked|request rejected|service unavailable|temporarily unavailable|(?:page |file |document )?not found|(?:error:\s*)?the request could not be satisfied|downloading,? please wait|verify (?:that )?you are human)\b/i;
  for (const [, text] of head.matchAll(/<(?:title|h1)\b[^>]*>([^<]{1,256})/gi)) {
    if (marker.test(text.trim().replace(/\s+/g, " "))) return true;
  }
  const message = head.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ").trim().replace(/\s+/g, " ");
  return (message.length <= 512 && marker.test(message)) || /\bverify (?:that )?you are human\b/i.test(message);
}

export function validatedDocumentType(bytes: Buffer, url: string, type: string | null, previousType?: string | null) {
  const envelope = pdfEnvelope(bytes);
  if (envelope === "pdf") return "application/pdf";
  if (envelope === "incomplete_pdf") throw new Error("invalid_document_content:incomplete_pdf");
  if (isDocumentErrorPage(bytes)) throw new Error("invalid_document_content:challenge_or_error_page");
  const endpoint = new URL(url);
  const expectsPdf = /\.pdf$/i.test(endpoint.pathname)
    || (/\.primegov\.com$/i.test(endpoint.hostname) && /\/CompiledDocument$/i.test(endpoint.pathname) && endpoint.searchParams.get("compileOutputType") === "1")
    || /application\/pdf/i.test(type ?? "") || /application\/pdf/i.test(previousType ?? "");
  if (expectsPdf) throw new Error("invalid_document_content:expected_pdf");
  if (/^(?:image|video|audio)\//i.test(type ?? "") || bytes.subarray(0, 1024).includes(0)) throw new Error("invalid_document_content:unsupported_binary");
  return type;
}

/** Accept seconds and HTTP dates. A 429 without a usable date pauses the host for this hour. */
export function retryAfterDate(response: Response, now = Date.now()) {
  if (response.status !== 429 && response.status !== 503) return undefined;
  const value = response.headers.get("retry-after")?.trim() ?? "";
  const time = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
  if (time > now && Number.isFinite(new Date(time).getTime())) return new Date(time).toISOString();
  return response.status === 429 ? new Date(now + 3_600_000).toISOString() : undefined;
}
