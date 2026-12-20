import { createHash } from "node:crypto";

export const statementKinds = ["official", "candidate", "resident", "discussion", "announcement", "video"] as const;
export type CivicStatement = {
  kind: typeof statementKinds[number]; key: string; author: string; authorId?: string;
  text: string; context: string; href: string; source?: string; date?: string;
  form: "quote" | "summary" | "original"; ownerIds?: string[];
};

// Never move ratings from one speaker, revision, source or set of words to another.
// Keys are public record identifiers only. Identity account IDs stay on the server.
export function statementId(s: CivicStatement) {
  return createHash("sha256").update(JSON.stringify([
    s.kind, s.key, s.authorId ?? s.author, s.form, s.text.trim(), s.context, s.source ?? null, s.date ?? null,
  ])).digest("hex");
}
export function statementHref(s: CivicStatement) {
  return "/statements/" + s.kind + "/" + encodeURIComponent(s.key) + "/" + statementId(s);
}
export function parseStatementPath(path: string) {
  if (typeof path !== "string" || path.length > 850) return null;
  const match = /^\/statements\/([a-z]+)\/([^/?#]+)\/([a-f0-9]{64})$/.exec(path);
  if (!match) return null;
  const kind = statementKinds.find(k => k === match[1]);
  let key: string;
  try { key = decodeURIComponent(match[2]); } catch { return null; }
  if (!kind || !/^[a-zA-Z0-9][a-zA-Z0-9_:.-]{0,240}$/.test(key) || key.includes("..") || encodeURIComponent(key) !== match[2]) return null;
  return { kind, key, id: match[3] };
}
export function safeReturnPath(path: string) {
  return path === "/statements" || path === "/voices?view=following" || !!parseStatementPath(path)
    || /^\/citizens\/[a-zA-Z0-9_-]{1,160}(?:#civic-resume)?$/.test(path);
}
