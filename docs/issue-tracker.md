# Following local issues

[Issue tracker](/issues/tracker) is public. The issue hubs at /issues still cover civic participation. Tracker pages bring together a narrower set of sourced records. Links from Local news and Accountability select the corresponding community and issue.

A signed-in member with a verified, active account can follow an issue privately. New or revised entries appear on Following, Watchlist and Notifications when the page loads. Mark all as read acknowledges every entry in the current timeline, including filtered-out entries. An out-of-date form will ask for another look. Unfollowing removes the saved issue and history. No outbound notifications are sent. The watchlist stores issue IDs and a bounded history of public entry hashes per account in private participation storage.

## Updates and evidence

- The hourly Local civic headlines workflow reads back the validated edition and keeps up to 300 matching headline citations per jurisdiction. The issue link step verifies its own write and reports problems separately after editorial processing. No excerpts, draft interpretations or comments are stored there. If a link outlives the news edition, it goes straight to the publisher. A correction can change or remove a match.
- Open an issue to read its current local news, reviewed interpretations, public discussion questions and video debate links. Withdrawal removes approved material from the timeline. A meeting listing provides advance notice only. Agenda dates can change. Public roll calls require a source, meeting, item and named choice. Motions, board decisions, individual votes and dissent-only records are distinct.
- Financial history is limited to explicit case IDs from the exact community in the Accountability timeline. It includes the reviewed anchors and eligible extensions from the civic release. Missing dates stay unknown. Preserve invoice amounts, negative postings, references, source labels and qualifications. Never infer a payment, an identity or a connection to a vote from a shared name, headline or date. A gift can appear on the same issue without a causal link.
- New civic releases and publication decisions are reflected on the next read. The timeline shows up to 250 entries, with future agenda dates first and undated material last. A revised amount, source, status or qualification is an update. A different refresh time is not. Read history retains up to 500 tokens per issue to tolerate temporary source failures. These limits make this a current tracker. The underlying record repositories remain the sources for historical research.

## Organizing around an issue

Every registered issue has an action page at `/issues/tracker/[id]/organize?communityId=...`. Links use the canonical issue and its jurisdiction. Account actions check membership and eligibility on the server. A new jurisdiction needs a recognized community, source scope, voter claim mapping and qualified agenda coverage. A working page alone does not establish coverage.

- Follow an issue for in-app notices as new or revised action items enter the public index. The bell refreshes on navigation, reopening, return to a visible tab and every two minutes while visible. It reads counts only. Check the source for deadlines, time, changes and cancellation. Notices depend on the next successful source refresh. Same-day items remain eligible through the local date.
- Active group campaigns can also watch a local issue. Members can mute alerts or turn off events. The bell counts overlapping unread personal and group agenda items once. Each feed keeps independent read receipts. Group campaigns, RSVPs and volunteer plans stay inside the group. A changed date requires a fresh commitment.
- A guest can prepare and export remarks in the current tab. Private account saves use a separate collection for each account and issue. Saves check the current session and revision, including after deletion. Only a current agenda match may be attached. Missing or changed listings preserve the text for review. No remarks are sent or published.
- Public issue petitions are site requests. Each signature counts one profile verified locally at signing. Counts do not recheck past signatures when eligibility changes. Signers can withdraw. Public pages omit names, IDs and reports. Group petitions and browser demo petitions stay separate.
- Public and member-only text debates use the same audience checks as the discussion board. The issue filter uses an explicit tracker link for member topics and approved, matching local news for editorial prompts. Trusted video hosts can edit a proposed motion before recording. The video queue remains sitewide.

## Add an issue or jurisdiction

1. Verify the community ID and news sources as described in [Local news](local-news.md). Add one entry to lib/issue-tracker/topics.ts. Keep the ID stable. Use specific terms, project names, addresses or complete references that distinguish nearby actions. Try both positive and neighboring or conflicting examples.
2. Check the public meeting projection for the community, its official bodies and approved calendar and roll call sources. Extend the underlying community or meeting registry where needed. A missing index must remain distinguishable from no match. The current date handling covers Nevada.
3. Choose only independently reviewed financial case IDs for that community or leave caseIds empty. New financial cases and jurisdictions need their own [timeline registry](../data/seed/timeline-jurisdictions.json) entries and supporting evidence. Check each source link. Add separately verified facts to lib/issue-tracker/milestones.ts only when they cannot be inferred from published records. Revisit those summaries and questions as evidence changes.
4. The menus, topic pages, news links, ledger links, follow actions and cloud citation collection use the registry. No schedule per topic is necessary. Confirm the first cloud readback, live route, scoped sources, guest behavior and an isolated account test before declaring coverage. New evidence formats and publishers need adapter tests.

## Reproduce locally

Run the following offline checks from the project root. The publication and account fixtures use in-memory stores.

```sh
node --import tsx scripts/local_news/test-issue-links.ts
node --import tsx scripts/test-issue-tracker-finance.ts
node --import tsx scripts/test-issue-tracker-meetings.ts
node --import tsx scripts/test-issue-tracker-follows.cjs
node --import tsx scripts/test-issue-tracker.cjs
node --import tsx scripts/test-issue-organizing.cjs
node --import tsx scripts/test-issue-campaigns.ts
node --import tsx scripts/test-issue-debates.cjs
node --import tsx scripts/test-issue-petitions.cjs
npm run build
npm run meetings:bundle:audit
```
