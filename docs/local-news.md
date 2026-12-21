# Local news, interpretation and public debate

## Reader and editor views

The [Carson City edition](/news?communityId=carson-city) and [Washoe County edition](/news?communityId=washoe-county) each have their own headlines, civic records, review history and board permissions. The home brief and News filter follow the selected community. Reporting and official announcements carry different labels. The original Carson City links remain valid.

Open **Admin → Operations → Review news and debate questions**. The private review page and all its actions check the existing reviewer permission, hosted identity and preview restrictions. Editors can switch communities and see the source excerpt, the source link, matching records, suggested context, a verification question and two possible debate positions. Check the complete original and the applicable records. Watch for historical contract totals, proposed actions and unverified costs. The model sees a short clipping and may omit or misinterpret important context.

Routine reports can receive explanations without a model pushing them into Suggested. Binary suggestions use Yes and No for the question as written. Explicit choices such as “prioritize A or B” use the options from the question. Ambiguous alternatives stay available for manual review. Check the wording of both positions again after editing a question.

A reviewer can publish an edited explanation alone, open a question independently, include both, skip a headline or withdraw an approval. Publishing requires explicit confirmation, a fresh edition and a consistent version of the source, evidence, draft and prior decision. Withdrawing a published question hides the associated discussion and linked explanation. Existing replies stay on file. Independently uploaded videos have separate moderation. No automatic member activity, messages, voting or notification sends occur. The original eBay topic remains managed in code.

## Automatic refresh

The **Local civic headlines** workflow checks the registry hourly at minute 23, on changes to the collector and via manual dispatch on main. Its matrix derives from `lib/news/jurisdictions.json`. Each jurisdiction runs independently with a separate validated edition, editorial draft file and decision ledger. Set repository variable `LOCAL_NEWS_PAUSED=true` to pause collection or `LOCAL_NEWS_AI_PAUSED=true` to pause inference alone.

1. Read only registered HTTPS RSS feeds without credentials. Check host, canonical path, publication time, geography and civic topic. Keep the headline, link, category, publication time and up to 480 characters of cleaned description for private review. Do not scrape article bodies. Exclude unsafe text, advertisements and unrelated city coverage. Untagged news and items that roll off the feeds between checks can be missed.
2. Publish and verify up to 80 unique links from the last 30 days in private storage. Up to four recent headlines appear in the civic feed. Conditional updates protect against concurrent writes. A partial refresh retains previously collected entries. A complete source failure leaves the last edition intact. The page labels partial or overdue checks.
3. Select up to 12 new or changed excerpts per community, ordered by potential public decisions. Fingerprints include the source, publication time, excerpt, location, model and recipe. No account data, comments, approval notes or stored credentials go to the model. No inference runs on a page view.
4. Inside the disposable Linux runner, check the pinned [llama.cpp runtime](https://github.com/ggml-org/llama.cpp/releases/tag/b13368) and [Qwen3 4B Instruct weights](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/tree/a06e946bb6b655725eafa393f4a9745d460374c9) against fixed sizes and digests. Run locally with a restricted environment and constrained output. A fully cached edition skips model downloads. Inference is time-limited and has no access to storage tokens. Unprocessed stories carry over to the next run.
5. Validate drafts against the exact current clipping before saving privately and again at display time. Reject unsupported figures, unsafe text, several common proposal/decision and approval/payment errors, and stale drafts. Rejected clippings wait a day before another attempt. Rules remain usable when the model fails. The workflow logs counts only. Changing the model or prompt requires changing the recipe in `lib/news/interpretation.ts`.
6. Recompute civic links against the deployed public release on article and queue reads. A new meeting or revised payment can appear without another news refresh. Only approved copy can appear on a public story or board. AI output cannot create a record link or establish a vote, identity, approval or payment.

## Evidence rules

A meeting notice alone does not qualify. Require the registered local agenda, active date, action language and a distinctive project or typed docket. Keep the city, county and school district separate. A current official requires an eligible directory profile, full name and office or a reviewed primary source. A reported decision carries its own link and does not count as an individual roll call. Financial matches require an unambiguous reference or a vendor and project combination. Display authorizations independently of the latest qualifying check. A check can cover only part of a purchase. Record gaps and unavailable indexes have separate labels.

## Adding a jurisdiction

1. Use the canonical community ID already in the site directory. Add its name, aliases, publisher type, fixed HTTPS feed URLs, canonical origins, anchored article paths, date pattern and locality tags to the registry. Keep aliases unique. The current adapters use Nevada time. Add and test local date handling for a different time zone. Non-RSS publishers require another constrained adapter.
2. Check real headlines and a neighboring-city negative fixture. Cover duplicates, amended headlines, partial feed failure, attribution, untrusted descriptions and source dates. Add specific source rules when the publisher uses a new format. Never broaden another jurisdiction’s allowlist to fit.
3. Verify the local meeting index, timeline area, directory rows and official source hosts in `lib/news/news-accountability.ts`. Add docket syntax where necessary. Leave unsupported evidence explicitly unavailable. Register runtime files in the build trace if new inputs are needed.
4. Test the edition, private approvals, withdrawal, board links and other-community exclusion. Verify the first cloud refresh and stored copy before considering a region covered. The matrix, reader switcher and editor picker use the same registry.

## Reproduction

Run these checks from the repository root. The sample command uses explicit local files and makes no production writes.

```sh
python3 -B -m unittest discover -s scripts/local_news
node --import tsx scripts/local_news/test-edition.ts
node --import tsx scripts/local_news/test-review.ts
node --import tsx scripts/local_news/test-storage.cjs
node --import tsx scripts/local_news/test-interpretation.ts
node --import tsx scripts/test-news-agendas.ts
node --import tsx scripts/test-news-accountability.ts
node --import tsx scripts/test-news-boards.cjs
node --import tsx scripts/test-news-review-route.cjs
node --import tsx scripts/test-news-surfaces.cjs
npm run participation:test
umask 077
dir=$(mktemp -d)
id=washoe-county
python3 -B scripts/local_news/collect.py --community "$id" > "$dir/$id.json"
node --import tsx scripts/local_news/publish.ts "$dir/$id.json" --check "$id"
node --import tsx scripts/local_news/drafts.ts sample "$id" "$dir"
```

On an x86-64 Linux test machine with enough disk space for the model, run `python3 -B scripts/local_news/interpret.py "$dir"` and `node --import tsx scripts/local_news/drafts.ts inspect "$id" "$dir"`. Keep the output private.
