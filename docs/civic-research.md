# Private civic research

The daily research job reads the live site's immutable release, compares its documents with the extraction, and saves a private report. It has no publication, dispatch, messaging or billing integration. Its GitHub token has read-only repository access. The separate Civic Data Production workflow owns collection and publication.

## Operations

Private Civic Research runs at 10:07 a.m. Pacific. Manual dispatch on main and changes to the worker can start it early. Only one batch can complete per Pacific calendar day. Use the repository variable CIVIC_RESEARCH_PAUSED to stop the job or CIVIC_RESEARCH_MODEL_DISABLED to skip question selection. Set the relevant value to true. Monitor the Actions run and the date on the private brief separately. A green job can include blocked sources.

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

The worker requests at most ten selected source PDFs from the archive. Live checks are limited to three public attempts per case on allowed hosts. Text extraction scans at most 80 pages per PDF. Image-only pages, split votes and amendments can require human review. The optional question selector uses pinned [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13368) and [Qwen weights](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) inside a disposable runner. A failed model download or inference leaves the evidence intact. The model may choose a follow-up question only. It cannot approve a fact, access a website, or take an action.

## Offline checks

```sh
python3 -B -m unittest discover -s scripts/research
node --import tsx scripts/research/test-inputs.ts
node --import tsx scripts/research/test-store.ts
```
