# Local news and civic questions

The news index at `/news` shows Carson City civic headlines. The home brief and News filter use the same source. This collection is independent of candidate mentions, member posts and official data. An article never establishes a vote, payment or identity match.

The **Local civic headlines** workflow checks the Carson Now main and business feeds at minute 23 each hour, on changes to its collector and by manual dispatch on main. Set the repository variable `LOCAL_NEWS_PAUSED=true` to suspend it. Source acquisition has no storage credentials. It accepts only dated public article links on the publisher domain, a Carson City category and a matching civic topic. It stores headline metadata only. A story can still be missed if the publisher does not tag it, it falls outside the matching rules or it rolls off both feeds between checks.

The workflow writes a private rolling edition using the existing production Blob store. A failed collection preserves the previous edition. A partial result retains prior entries and labels coverage as partial. The news page shows the last successful check and indicates when a refresh is overdue. A conditional write protects concurrent changes. Keep at most 80 links from the past 30 days, with up to four from the past week in the civic feed. The reviewed explainer remains independently accessible. Refreshes never rebuild the application or trigger messages.

Editorial questions have stable IDs in code. A featured story may link to a public text topic and a video debate prompt. The system creates no participant, position, reply, invitation or rating. Existing membership and video permissions apply. Do not reuse a topic UUID or change its community after residents reply. Keep different proposals and approval stages distinct.

For another jurisdiction, configure a fixed publisher, canonical link rules, local tags and scoped community aliases, and store its edition under a separate key. Test duplicate coverage, partial outages, geography and member permissions. Never derive a subject or filing association solely from a headline.

## Verification

Run the following from the project root. The last command makes a read-only check of live publisher feeds. It does not write to the store.

```sh
python3 -B -m unittest discover -s scripts/local_news
node --import tsx scripts/local_news/test-edition.ts
npm run participation:test
python3 -B scripts/local_news/collect.py | node --import tsx scripts/local_news/publish.ts /dev/stdin --check
```
