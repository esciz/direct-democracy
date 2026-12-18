import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { ArtifactEntry, CivicManifest } from "./artifact-policy";
import { archiveGet } from "./archive-store";

// The last release before minutes provenance became mandatory. Both digests
// are from run 49440840741. The stored release ID also binds storage keys.
const previousId = "4d1da58ff9761108179a94e622d0ea240b6793a49b3aba934d2777382ab9dcfc";
const pinned = {
  "voting-cards-runtime.json": "8413dc92a28c2c944cc622fde9781215b387a585573d60d96708e56ba794e139",
  "public-meeting-items-runtime.json": "de71f3fbaae5cd2feb9766aae0ac988b8428413702b2329e652647fa4439450a",
};
type Topic = {
  id: string; meeting_id: string; source_url: string; source_text: string;
  parser_status?: string; source_method?: string; vote_outcome?: string | null;
  title: string; source_document_hash?: string; source_page?: number; item_number?: string;
};
type Question = {
  id: string; topic_item_id: string; meeting_id: string; source_url: string;
  review_status: string; outcome_text: string | null; outcome_status: string; confidence_score: number;
};
type Decision = {
  sourceVotingCardId: string; agendaItemId: string; meetingId: string; reviewStatus: string;
  voteOutcome: string; voteCount: Record<"totalKnown" | "yes" | "no" | "abstain" | "absent" | "unknown", number>;
  relatedOfficials: unknown[]; sourceReferences: { url: string }[];
};
type Evidence = { questions: Question[]; topics: Topic[]; decisions: Decision[] };

function requireMatch(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error("release_unexpected_record_loss:votingQuestions:" + reason);
}

function byId<T>(rows: T[], key: (row: T) => string) {
  const map = new Map<string, T>();
  for (const row of rows) {
    const id = key(row);
    requireMatch(id && !map.has(id), "duplicate_or_missing_id");
    map.set(id, row);
  }
  return map;
}

// A resident question and an outcome certified by signed minutes are different
// claims. Trace every prior question to its original topic and retained decision.
// Never count a newly created question as a substitute for a missing one.
export function reconcileQuestions(prior: Omit<Evidence, "decisions">, next: Evidence) {
  const before = byId(prior.questions, q => q.id);
  const priorTopics = byId(prior.topics, t => t.id);
  const active = byId(next.questions, q => q.id);
  const topics = byId(next.topics, t => t.id);
  const decisions = byId(next.decisions, d => d.sourceVotingCardId);
  const activeByTopic = byId(next.questions, q => q.topic_item_id);
  const fields: (keyof Topic)[] = ["meeting_id", "source_url", "source_text", "title", "source_page",
    "item_number", "source_document_hash", "source_method", "parser_status"];
  let retained = 0;
  let held = 0;
  for (const q of before.values()) {
    const priorTopic = priorTopics.get(q.topic_item_id);
    const topic = topics.get(q.topic_item_id);
    const decision = decisions.get(q.id);
    const card = active.get(q.id);
    requireMatch(priorTopic && topic && decision && q.meeting_id && q.source_url && topic.source_text &&
      q.meeting_id === topic.meeting_id && topic.source_url === q.source_url &&
      fields.every(field => priorTopic[field] === topic[field]) &&
      decision.meetingId === q.meeting_id && decision.agendaItemId === topic.id &&
      decision.sourceReferences.some(s => s.url === topic.source_url), "evidence_mismatch");
    if (!q.outcome_text) {
      requireMatch(card && card.meeting_id === q.meeting_id && card.topic_item_id === topic.id &&
        card.source_url === q.source_url && card.review_status === "approved" && card.confidence_score >= 0.8 &&
        !card.outcome_text && ["unknown", "pending", "proposed"].includes(card.outcome_status), "eligible_question_lost");
      retained++;
      continue;
    }
    // Only the reviewed legacy extraction states can be accounted for as
    // reclassified. A missing parsed result, even one, must stop the release.
    requireMatch(!card && !activeByTopic.has(topic.id) && topic.vote_outcome === priorTopic.vote_outcome &&
      priorTopic.vote_outcome?.trim() === q.outcome_text.trim() &&
      ((priorTopic.source_method === "manual_cache" && priorTopic.parser_status === "partially_parsed") ||
        (!priorTopic.source_method && !priorTopic.parser_status)) &&
      ["needs_review", "ready"].includes(decision.reviewStatus) &&
      ["pending", "unknown"].includes(decision.voteOutcome) &&
      (["totalKnown", "yes", "no", "abstain", "absent", "unknown"] as const).every(key => decision.voteCount?.[key] === 0) &&
      decision.relatedOfficials?.length === 0,
      "unexplained_outcome_change");
    held++;
  }
  return { retained, held, active: active.size, added: active.size - retained };
}

async function readArchive(entry: ArtifactEntry) {
  const response = await archiveGet(entry.objectKey, { access: "private", useCache: false, abortSignal: AbortSignal.timeout(90000) });
  requireMatch(response?.statusCode === 200 && response.stream, "missing_previous_evidence");
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of Readable.fromWeb(response.stream as import("node:stream/web").ReadableStream)) {
    size += chunk.length;
    requireMatch(size <= entry.bytes, "oversize_previous_evidence");
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

export async function checkReleaseContinuity(previous: CivicManifest, metrics: CivicManifest["metrics"],
  root: string, download: (entry: ArtifactEntry) => Promise<Buffer> = readArchive) {
  const losses = Object.entries(previous.metrics)
    .filter(([key, count]) => count > 0 && (metrics[key] ?? 0) < count * 0.8).map(([key]) => key);
  if (!losses.length) return null;
  if (previous.kind !== "release" || previous.id !== previousId || losses.length !== 1 || losses[0] !== "votingQuestions") {
    throw new Error("release_unexpected_record_loss:" + losses.join(","));
  }
  async function verified(name: keyof typeof pinned) {
    const entry = previous.files.find(f => f.path === "data/generated/" + name);
    requireMatch(entry && entry.sha256 === pinned[name] && entry.bytes <= 40_000_000, "unrecognized_previous_evidence");
    const bytes = await download(entry);
    requireMatch(bytes.length === entry.bytes && createHash("sha256").update(bytes).digest("hex") === pinned[name],
      "previous_evidence_hash_mismatch");
    return JSON.parse(bytes.toString("utf8"));
  }
  const read = (name: string) => JSON.parse(readFileSync(join(root, "data/generated", name), "utf8"));
  const report = reconcileQuestions({
    questions: await verified("voting-cards-runtime.json"), topics: await verified("public-meeting-items-runtime.json"),
  }, {
    questions: read("voting-cards-runtime.json"), topics: read("public-meeting-items-runtime.json"),
    decisions: read("voting-cards.json").records,
  });
  requireMatch(report.retained === 183 && report.held === 1111 && previous.metrics.votingQuestions === 1294 &&
    report.active === metrics.votingQuestions, "unexpected_reclassification");
  return report;
}
