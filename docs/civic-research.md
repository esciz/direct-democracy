# Private civic research

The daily research job reads the live site's immutable release, compares its documents with the extraction, and saves a private report. It has no publication, dispatch, messaging or billing integration. Its GitHub token has read-only repository access. The separate Civic Data Production workflow owns collection and publication.

## Five private agents

The agents run inside Private Civic Research using the existing release, daily history and access controls. The release check can run before today's collection. It records a pending daily batch until fresh research is available. The 10:07 a.m. Pacific job writes the combined review into the private daily checkpoint. A push after collection can review the saved batch without collecting again. Use the pull commands below for the Markdown briefs and the structured agents field in each JSON file.

- Research selects changed records, new jurisdictions and due follow-ups, reads permitted public sources and schedules bounded rechecks. The previous Pacific day's focus can break ties in extra provider slots. It cannot displace the four core slots or skip a retry delay.
- Verification compares filings and ledger allocations, then independently checks the release, dates and hashes of current sections. Held sections stay separate from old evidence. A checked section can still contain unresolved records.
- Editorial produces private discussion drafts from changed, cited public meeting documents. It requires a matching day and release, a nonblocking source and a validated document reference. An agenda mention cannot establish a vote or payment. Human review is required before publication.
- Engineering replays journal and retry invariants, groups failures and supplies a repair plan with an offline regression command. It has no write access to the repository or production app. A person reviews and deploys repairs separately.
- Monitoring checks release age against a 36-hour planning threshold, incomplete coverage, blocked sources and work limits. It measures this worker's workload. Hosting invoices and resident adoption are outside this worker.

The optional CPU model chooses among fixed, eligible follow-ups. It can prioritize one action per role when alternatives exist, with at most five extra one-letter selections sharing the same model and time budget. A failure or disabled model leaves deterministic choices in place. Collectors alone select permitted URLs. Model output cannot issue requests, send messages, run commands, close discrepancies, spend money or publish content. Keep all reports private. An agent processing error preserves the original journal and fails the final check. Only counts reach the Actions log.

For adoption evidence, use the observed pilot in [the launch plan](meeting-first-launch-plan.md). Count real participants who find an official record, those who return on another day, and confirmed corrections separately. Exclude demo sessions, staff, automated checks and bots. Record the period and sample size. If no such measurement exists, report adoption as unmeasured. Never infer a resident count from calendar checks, page requests or filings.

## Operations

Private Civic Research runs at 10:07 a.m. Pacific. Manual dispatch on main and changes to the worker can start it early. Only one batch can complete per Pacific calendar day. Use the repository variable CIVIC_RESEARCH_PAUSED to stop the job or CIVIC_RESEARCH_MODEL_DISABLED to skip AI questions and priorities. Set the relevant value to true. Monitor the Actions run and the date on the private brief separately. A green job can include blocked sources.

Use the production environment's existing R2 configuration for the read steps and the private BLOB_READ_WRITE_TOKEN only for the research checkpoints. No database, email settings, general worker bundle or paid model key is required. The research store is private. Never switch it to public or upload the working directory as an Actions artifact. All input links and document contents are untrusted data.

Authorized operators can read dated Markdown under civic-research/v1/briefs in private Vercel Blob storage. For a local copy use a current checkout with dependencies and a scoped private store token in the environment.

```sh
node --import tsx scripts/research/store.ts pull .local/jurisdiction-research
```

The pull writes Cloud research.md and last-cloud-run.json. Prior dated results remain available. The first run requires a private baseline carrying source signatures, active watches and prior review dates. The init command accepts a provisioned initial.json in a private directory and rejects an existing store. Never reset a baseline to work around a failed retrieval.

The checkpoint records the previous checkpoint digest. The writer checks that history is preserved and that the day's object does not already exist. It reads back the result before reporting success. A repeat run can repair a missing Markdown copy without redoing that day's batch. No source file bytes are archived here. Source IDs, locators, selected snippets, document hashes and open questions stay private.

## Coverage and limits

The automatic daily target starts at four cases, adds one per 20 registered sources and stops at ten. Set the GitHub Actions repository variable `CIVIC_RESEARCH_DAILY_TARGET` to a whole number from 4 to 10 to override it. Remove the override to resume automatic sizing. Empty slots are allowed. A single daily writer preserves the shared history. The optional CPU model handles up to six questions. Larger batches still run the source and financial comparisons on every case.

The planner rotates active providers and tracks changed records and due follow-ups. New providers can enter via the meeting registry or the verified coverage report. Finance checks use the coverage inventory and jurisdiction-specific reviewed data where available. Adding a registry entry cannot supply a missing ledger or filing adapter. Newly discovered fiscal items, shared names and possible matches require a primary-source review. A missing document never implies a zero payment or a missing vote.

The worker requests at most ten selected source PDFs from the archive. Live checks are limited to three public attempts per case on allowed hosts. Text extraction scans at most 80 pages per PDF. Image-only pages, split votes and amendments can require human review. The optional question selector uses pinned [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13368) and [Qwen weights](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) inside a disposable runner. A failed model download or inference leaves the evidence intact. The model may only choose a vetted question or rank an eligible follow-up. It cannot approve a fact, access a website, or take an action.

## Verification across releases

The same workflow checks a verified production release after Civic Data Production finishes on main, on research changes and on the existing daily and manual runs. A production coverage failure can accompany a valid partial release. The worker always reads the live manifest and its digest-bound files. It ignores upstream artifacts and untrusted PR code. The production-completed trigger runs verification alone. The daily meeting review keeps its own immutable history. Repository pause settings cover both.

The private verification journal is stored under `civic-research/v1/verification/`. Each immutable compressed object contains the source release, the previous object digest, evidence dates, open items, newly resolved keys and a Markdown brief. A single workflow writer validates the parent again and reads back the new bytes. A successful check skips a duplicate same-day release and revision. A changed release or code revision gets another check. A failed adapter leaves its prior issues open, marks unavailable evidence, saves the partial result where possible and reports a failed check after the daily batch. Re-run on main after source recovery. Never delete an earlier checkpoint to force a refresh.

Pull the latest verification into a fresh private directory using the same store credential as the daily brief.

```sh
private_dir=$(mktemp -d)
node --import tsx scripts/research/verification-store.ts pull "$private_dir/verification"
```

The two output files are `Verification brief.md` and `Verification.json`. The latter preserves check numbers, ledger IDs and source locations, plus opaque filing keys and reasons. Neither is a public release. A prior question closes only when the same key has affirmative evidence. Silence, removal of a directory link, an incomplete ledger and a failed download cannot establish resolution. Regressions reopen questions. Feed status and data coverage dates are separate.

### Scope and safeguards

- Every active provider in the configured meeting registry and coverage report enters the source inventory. Changes feed the existing rotation. Ledger inventory accepts additional areas with the same released row and date fields. Missing adapters remain outside transaction-level verification.
- The Nevada review checks filed periods and identities, detects competing filings and mirrored references, and reconciles three archived schedules by digest. The summary distinguishes archived and retained reports from fresh state checks. The filing collector alone handles the state portal. Unmatched links give the finance slot a focused question. Unknown identities and disputed quarters stay out of confirmed links. The small-dollar check is per report. Amounts already in schedules cannot be added again.
- The 2026 ballot review pins the two Legislative Counsel Bureau PDF digests and the reviewed link identities in `scripts/research/ballot_bindings.json`. The identity includes the opaque form key, jurisdiction, election year, directory name, normalized office, report label and filing date. Every mirror must agree. A changed link requires review even when a new download agrees with the changed directory. Recheck the underlying roster and form before replacing a pin. A roster alone cannot authenticate a filing.
- When a verified register sequence and the checkbook share a release digest, the worker checks the full ledger row and reference counts between each pair of register entries. `sections.payments.registerGaps` lists monitored vendors in those intervals. Mixed vendors, credits, reused invoice IDs and invalid distributions suppress amounts. These leads stay under the existing register question, separate from whole-check matches. Check the existing clearance review for overlap before counting them.
- The Carson City comparison uses a fixed public CSV endpoint. It allows one retry in a fresh file and requires the published row count, latest date and order-independent digest. Selected checks require exact payee, check, distribution, status and cent matches. Prior allocations are pinned. Checks from new verified vendor registers join the private review and remain tracked across ledger cutoff changes. Disputed document versions require review. A new payment feed needs a mapped and tested adapter.
- The public payment page keeps the 233 reviewed matches separate from the project comparison and the invoices still needed. It combines the verified post-cutoff vendor checks with six earlier checks only while the original ledger, register evidence and reviewed projection agree. These six drop out of the public comparison when the ledger changes. The private worker continues to track all 37 baseline checks. A verified ledger extension can leave new allocations open for review while other checks continue. A missing attachment, changed proof or inconsistent ledger still holds the affected comparison.
- Agency correspondence remains outside Actions. No inbox credentials or agency attachments belong in the repository, model prompts or public reports. Keep any reply private and verify its origin before comparing it with a release. Automation has no authority to contact anyone, approve fees, submit requests or publish interpretations.

### Public discrepancies and corrections

An open question is a normal record state. Show what the documents establish, which detail is missing and which source could clarify it. Continue independent releases. A difference in dollar amounts alone does not establish wrongdoing. Avoid counting whole checks as project expenses.

Visitors can choose **Share a record** on the records pages without an account. A topic and optional reference travel to `/records/supply`. The server validates the topic, public HTTPS link and explanation. A private per-topic collection in the existing participation store holds the original suggestion, moderation decisions and a short-lived rate counter. Duplicate pending entries collapse. The counter uses a rotating keyed network identifier. The form does not collect an email address, fetch submitted links or publish user text.

Reviewers open **Review record corrections** in Admin Operations or visit `/admin/record-sources`. Both reading and acting require review approval permission. Hosted demo sessions are excluded. Verify the public primary source independently and check versions and page references. Close an unsupported suggestion privately or supply a public title, explanation and verified source. A reviewer can withdraw a finding. Only those reviewed fields and the review date appear beside the collection. Official data and totals continue through their existing verification pipeline. The private inbox is never an input to the release, model or crawler.

For another collection, register its title, example, evidence guidance and internal return path in `lib/records/source-topics.ts`. Render `SourceNotes` and use `supplyHref` with a public record reference. Use a stable topic ID so the private queue survives releases. New ledger formats still need the checks described below.

Run `node --import tsx scripts/test-record-sources.ts` for isolated intake and moderation tests. Run `node --import tsx scripts/test-check-register-index.ts --stdin < data/generated/nevada-financial-records-runtime.json` with the reviewed release to exercise the full check list, register link and deduplication checks.

### Repeating and extending verification

For an offline replay, start in a fresh, private scratch directory populated by the release and journal read steps. Supply the saved complete city export explicitly to avoid downloading it again.

```sh
python3 -B scripts/research/verify.py "$DESK" "$CHECKBOOK_CSV"
node --import tsx scripts/research/test-verification-store.ts
node --import tsx scripts/test-check-register-index.ts
```

Add a jurisdiction through the source registry and verify its coverage audit. For a new transaction format, register a separate adapter in `verify.py`, scope its issue keys to the jurisdiction and record ID, validate the manifest and stable source identifiers, and supply explicit evidence for each closed question. Test missing rows, reversals, partial exports, duplicate records, updated versions, malicious links and a second identical run. Retain original source links, page locators and retrieval dates where known. Run the offline checks and inspect a private replay before adding public results.

## Offline checks

```sh
python3 -B -m unittest discover -s scripts/research
node --import tsx scripts/research/test-inputs.ts
node --import tsx scripts/research/test-store.ts
```
