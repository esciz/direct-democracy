import { createHash } from "node:crypto";
import type { CandidateDraftSummary } from "@/types/domain";

export type PrivateDraft = CandidateDraftSummary & { origin?: "account" | "browser" };

export function draftKey(accountId: string) {
  return "candidate-drafts-" + createHash("sha256").update(accountId).digest("hex");
}

export function ownedDrafts(owner: string, stored: CandidateDraftSummary[], legacy: CandidateDraftSummary[]): PrivateDraft[] {
  const active = stored.filter(r => r.userId === owner);
  const local = legacy.filter(r => r.userId === owner && !r.isPublished && !active.some(row => row.electionId === r.electionId));
  return [
    ...active.map(row => ({ ...row, origin: "account" as const })),
    ...local.map(row => ({ ...row, origin: "browser" as const, publishedCandidateProfileId: null })),
  ];
}

export function savePrivateDraft(rows: CandidateDraftSummary[], owner: string, next: CandidateDraftSummary, revision: string) {
  const index = rows.findIndex(r => r.electionId === next.electionId && r.userId === owner);
  const current = rows[index];
  if (next.userId !== owner || next.isPublished || (current?.updatedAt ?? "") !== revision) {
    throw new Error("invalid_or_stale_draft");
  }
  if (current) rows.splice(index, 1);
  rows.unshift({ ...next, createdAt: current?.createdAt ?? next.createdAt });
}
