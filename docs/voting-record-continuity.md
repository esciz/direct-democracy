# Voting record continuity

The December 15 release included 1,294 resident questions. Run 50298107286 produced 185 after the change to minutes provenance. Comparing the two totals alone would have stopped every subsequent update.

The publisher keeps the 80% floor for every metric. Only the exact December 15 release can transition under the additional check in `lib/dataops/voting-transition.ts`. It checks both previous file digests against the preserved handoff from run 49440840741 and reads the archived bytes again before publishing. Any other metric below its floor still stops publication.

- Each previous question needs its original source passage, meeting, topic, citation and retained decision.
- The 183 previously eligible questions must still be active. New questions cannot replace missing ones.
- The 1,111 legacy outcomes must retain their raw evidence while staying out of the active list. A form approval or an agenda recommendation can resemble a vote. No vote tally, official attribution or confirmed result may be inferred during this transition.
- The first replay found two additional eligible questions. Future additions use the existing eligibility checks.

Run `npm run dataops:release:test` to exercise the rejection cases. To audit a collection, compare the original and proposed `voting-cards-runtime.json` and `public-meeting-items-runtime.json` arrays with the proposed `voting-cards.json` records using `reconcileQuestions`. Publication also checks the stored release ID and hashes. Look for `verified_question_reclassification` in the production job followed by a successful release and matching deployed release ID. A successful application build alone does not establish data freshness.

Once the release pointer advances, this transition is ineligible. Investigate any subsequent loss against the new baseline.
