# Local news and civic questions

The news index at `/news` shows Carson City civic headlines. The home brief and News filter use the same source. This collection is independent of candidate mentions, member posts and official data. An article never establishes a vote, payment or identity match.

The **Local civic headlines** workflow checks the Carson Now main and business feeds at minute 23 each hour, on changes to its collector and by manual dispatch on main. Set the repository variable `LOCAL_NEWS_PAUSED=true` to suspend it. Source acquisition has no storage credentials. It accepts only dated public article links on the publisher domain, a Carson City category and a matching civic topic. It stores headline metadata only. A story can still be missed if the publisher does not tag it, it falls outside the matching rules or it rolls off both feeds between checks.

The workflow writes a private rolling edition using the existing production Blob store. A failed collection preserves the previous edition. A partial result retains prior entries and labels coverage as partial. The news page shows the last successful check and indicates when a refresh is overdue. A conditional write protects concurrent changes. Keep at most 80 links from the past 30 days, with up to four from the past week in the civic feed. The reviewed explainer remains independently accessible. Refreshes never rebuild the application or trigger messages.

## Finding public decisions

The hourly collector screens the validated rolling edition for proposals, changes to services, spending and policy choices. It logs counts only and retains the source rows in the existing private edition. Opening the private [review queue](/admin/news-review) repeats that screen with the latest available official records. A matching agenda or purchase can promote a story even if the headline alone would rank low. Routine reports remain under Other headlines. The suggestions are rule-based drafts. No third-party model receives the headlines, discussions or review data.

Each article’s **What the public records show** section runs against the deployed civic data at read time. The same matching rules apply in the queue. An updated civic release can add a record or drop a withdrawn meeting without another headline refresh.

- Upcoming decisions require a registered local agenda, an actionable item and an exact case, typed reference or distinctive project match. The local day uses Pacific time. A meeting notice alone is insufficient. The eBay project needs both the company and a data center in the same item. A preliminary review for a different applicant does not qualify.
- Officials require a unique office and full name with a checked directory profile, or an explicitly reviewed primary source. The December 18 announcement links Mayor Lori Bagwell to the proposal. It establishes no vote.
- Public spending uses the reviewed Carson timeline. Matching requires an unambiguous invoice or contract number or both the vendor and the project title. A documented authorization and the latest eligible payment are separate records. A single check can cover only part of a purchase. Use the timeline for the other postings. Unavailable data and an empty search are different states.

## Editorial decisions

Open Admin → Operations → Review news and debate questions. Both page access and server actions enforce review approval permissions and hosted identity checks. Preview identities cannot approve. A reviewer checks the original reporting, verifies the supporting records, edits the question, context and two positions, then explicitly confirms publication. A skip can be revisited while the headline is current. A changed story, stale decision, changed evidence or headline check older than four hours stops a new approval. The decision ledger uses environment-specific private storage and conditional writes.

The initial eBay feature keeps its code-defined links. New approvals receive a stable topic UUID and a source-based article link. Only approved copy and public source information reach the news, text and video pages. The site creates no member, reply, recording, invitation, notification or vote. Existing membership and trusted video permissions apply. Withdrawing a question hides it and its linked discussion without deleting replies, even if the headline has expired. Independently published videos have separate moderation. A withdrawn discussion ID is never repurposed.

For another jurisdiction, configure a fixed publisher, canonical link rules, local tags and scoped community aliases, and store its edition under a separate key. Test duplicate coverage, partial outages, geography and member permissions. Never derive a subject or filing association solely from a headline.

## Verification

Run the following from the project root. The last command makes a read-only check of live publisher feeds. It does not write to the store.

```sh
python3 -B -m unittest discover -s scripts/local_news
node --import tsx scripts/local_news/test-edition.ts
node --import tsx scripts/local_news/test-review.ts
node --import tsx scripts/test-news-agendas.ts
node --import tsx scripts/test-news-accountability.ts
node --import tsx scripts/test-news-boards.cjs
node --import tsx scripts/test-news-review-route.cjs
npm run participation:test
python3 -B scripts/local_news/collect.py | node --import tsx scripts/local_news/publish.ts /dev/stdin --check
```
