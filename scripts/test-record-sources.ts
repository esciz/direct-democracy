import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SourceTopic } from "../lib/records/source-topics";

const topic = "carson-payments";
const original = {
  reference: "Check 911119444",
  url: "https://records.example.org/unreviewed.pdf#page=9",
  note: "Private submission with a lead on this check.",
};
const finding = {
  reference: "Voucher 2026-42",
  url: "https://agency.example.org/register.pdf#page=4",
  note: "Page four lists a check but gives no date of clearance.",
};
function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function run() {
  // Both the cloud switch and the local storage root are fixed on import.
  const cwd = process.cwd();
  const scratch = mkdtempSync(join(tmpdir(), "dd-record-sources-"));
  const fetch = globalThis.fetch;
  let requests = 0;
  try {
    process.chdir(scratch);
    for (const key of ["VERCEL", "VERCEL_ENV", "VERCEL_OIDC_TOKEN", "BLOB_STORE_ID", "BLOB_READ_WRITE_TOKEN"]) {
      delete process.env[key];
    }
    globalThis.fetch = async () => {
      requests++;
      throw new Error("Network access forbidden in the record source tests");
    };
    const { isTopic, topicIds, sourceTopics, sectionTopics, supplyHref } = await import("../lib/records/source-topics");
    const {
      addSuggestion, decide, emptyInbox, IntakeError, privateSuggestions, projectFindings,
      publicDocumentUrl, publicFindings, readSuggestion, reviewSource, submitSource,
    } = await import("../lib/records/source-inbox");
    const rejects = (code: string) => (error: unknown) => error instanceof IntakeError && error.message === code;
    const suggested = (fields: Record<string, string> = {}) => form({ topic, ...original, ...fields });
    assert.equal(sectionTopics.payments, topic);
    assert.equal(sourceTopics["nevada-campaigns"].href, "/records/state-filings");
    for (const [section, value] of Object.entries(sectionTopics)) {
      assert.ok(isTopic(value));
      assert.equal(new URL(sourceTopics[value].href, "https://example.org").searchParams.get("section"), section);
    }
    for (const name of topicIds) {
      assert.equal(readSuggestion(suggested({topic: name})).topic, name);
      assert.match(sourceTopics[name].href, /^\/records[/?]/);
    }
    for (const name of ["", "constructor", "__proto__", "toString", "../admin", "https://example.org", "carson"]) {
      assert.equal(isTopic(name), false);
      assert.throws(() => readSuggestion(suggested({topic: name})), rejects("topic"));
      await assert.rejects(privateSuggestions(name as SourceTopic), rejects("topic"));
    }
    const reference = "A#1 &topic=other?next=/admin";
    const link = new URL(supplyHref(topic, reference), "https://example.org");
    assert.equal(link.pathname, "/records/supply");
    assert.deepEqual([...link.searchParams], [["topic", topic], ["ref", reference]]);

    for (const url of [
      "javascript:alert(1)", "http://agency.example.org", "https://user:pass@agency.example.org/",
      "https://localhost/", "https://server.local/", "https://127.0.0.1", "https://[::1]",
      "https://agency.example.org:8443/", "https://agency.example.org/?ToKeN=secret",
      "https://agency.example.org/?X-Amz-Signature=secret", "https://agency.example.org/a b",
      "https://agency.example.org/" + "a".repeat(1500),
    ]) {
      assert.equal(publicDocumentUrl(url), null);
      assert.throws(() => readSuggestion(suggested({ url })), rejects("url"));
    }
    for (const field of ["topic", "reference", "url", "note"]) {
      const repeated = suggested();
      repeated.append(field, "other");
      assert.throws(() => readSuggestion(repeated), rejects(field));
    }
    assert.throws(() => readSuggestion(suggested({ website: "spam" })), rejects("topic"));
    for (const reference of ["a", "x".repeat(141), "check\u202e123"]) {
      assert.throws(() => readSuggestion(suggested({ reference })), rejects("reference"));
    }
    for (const note of ["short", "x".repeat(601), "hidden\u0000input"]) {
      assert.throws(() => readSuggestion(suggested({ note })), rejects("note"));
    }

    const input = readSuggestion(suggested({ status: "published", verified: "yes", reviewer: "fake" }));
    assert.deepEqual(input, { topic, original });
    const ip = "192.0.2.1";
    const now = Date.parse("2026-10-01T08:00:00Z");
    const inbox = emptyInbox();
    addSuggestion(inbox, input, ip, now);
    addSuggestion(inbox, readSuggestion(suggested({ reference: " check   911119444 " })), ip, now);
    assert.equal(inbox.items.length, 1);
    addSuggestion(inbox, readSuggestion(suggested({ note: "Different explanation on the same page." })), ip, now);
    assert.equal(inbox.items.length, 2);
    for (let i = 3; i < 8; i++) addSuggestion(inbox, input, ip, now);
    assert.throws(() => addSuggestion(inbox, input, ip, now + 3599999), rejects("limit"));
    addSuggestion(inbox, input, ip, now + 3600000);
    const crowded = emptyInbox();
    for (let i = 1; i <= 60; i++) addSuggestion(crowded, input, "192.0.2." + i, now);
    assert.throws(() => addSuggestion(crowded, input, "192.0.2.61", now), rejects("limit"));
    assert.deepEqual(projectFindings(inbox.items), []);

    const reviewer = "private-reviewer";
    const dismiss = form({ id: inbox.items[0].id, status: "dismissed" });
    assert.throws(() => decide(inbox, dismiss, ""), rejects("missing"));
    decide(inbox, dismiss, reviewer);
    assert.throws(() => decide(inbox, dismiss, reviewer), rejects("stale"));
    assert.deepEqual(projectFindings(inbox.items), []);

    // Exercise the actual store, including failed mutations, with no user data.
    assert.equal(await submitSource(input, ip), undefined);
    await submitSource(input, ip);
    const file = join(scratch, ".local", "participation", "record-sources-v1-" + topic + ".json");
    const stored = readFileSync(file, "utf8");
    assert.ok(!stored.includes(ip));
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o077, 0);
    const queue = await privateSuggestions(topic);
    assert.equal(queue.length, 1);
    const { id } = queue[0];
    assert.deepEqual(queue[0].original, original);
    assert.deepEqual(await privateSuggestions("washoe-grants"), []);
    assert.deepEqual(await publicFindings(topic), []);
    const publish = { id, status: "published", verified: "yes", ...finding };
    const withdraw = form({ id, status: "withdrawn" });
    await assert.rejects(reviewSource(topic, withdraw, reviewer), rejects("invalid"));
    await assert.rejects(reviewSource(topic, form({...publish, verified: ""}), reviewer), rejects("invalid"));
    await assert.rejects(reviewSource(topic, form({...publish, url: "file:///private"}), reviewer), rejects("url"));
    await assert.rejects(reviewSource("washoe-grants", form(publish), reviewer), rejects("missing"));
    assert.equal(readFileSync(file, "utf8"), stored);
    await reviewSource(topic, form(publish), reviewer);
    const reviewed = (await privateSuggestions(topic))[0];
    assert.equal(reviewed.decision?.status, "published");
    assert.equal(reviewed.decision.reviewer, reviewer);
    assert.deepEqual(await publicFindings(topic), [{ ...finding, date: reviewed.decision.at.slice(0, 10) }]);
    reviewed.decision.finding.url = "http://localhost/";
    assert.deepEqual(projectFindings([reviewed]), []);
    await assert.rejects(reviewSource(topic, form(publish), reviewer), rejects("stale"));
    await reviewSource(topic, withdraw, reviewer);
    assert.deepEqual(await publicFindings(topic), []);
    assert.equal((await privateSuggestions(topic))[0].withdrawn?.status, "withdrawn");
    await assert.rejects(reviewSource(topic, withdraw, reviewer), rejects("stale"));
    await assert.rejects(reviewSource(topic, form(publish), reviewer), rejects("stale"));
    assert.equal(requests, 0);
    console.log("Public source intake, moderation, privacy and isolated persistence passed.");
  } finally {
    globalThis.fetch = fetch;
    process.chdir(cwd);
    rmSync(scratch, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
