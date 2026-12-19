"""Run offline with python3 -B scripts/records/test_timeline_discovery.py."""
import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from timeline_discovery import COLUMNS, discover, stream_items

CITY = dict(id="carson", name="Carson City", scope="Carson City",
            jurisdictions=["Carson City"], bodyIds=["city-board"])
COUNTY = dict(id="washoe", name="Washoe County", scope="Washoe",
              jurisdictions=["Washoe County"], bodyIds=["county-board"])
MINUTES = "https://example.gov/minutes?id=1"
AGENDA = "https://example.gov/agenda?id=1"
SOS = "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn="
PROFILE = "https://www.transparencyusa.org/nv/candidate/test?cycle=2026-election-cycle"


def county(**changes):
    return {"Posting Date": "2026-07-09", "Vendor Number": "302", "Vendor Name": "Valley Electric LLC",
            "Payment Doc No": "101", "Payment Budget": "123.45", "Acct Grp": "Expenses",
            "Vendor Account Group": "Z001", "Clearing Doc": "88", "Clearing Date": "2026-07-14", **changes}


def city(**changes):
    return {**dict(date="2026-05-06", vendorid="501", vendorname="VALLEY ELECTRIC LLC", uniqueid="111-222",
                   description="INTERNAL MEMO 25300048-B", actual="123.45", entity="City", accounttype="Expense",
                   invoicestatus="Paid", employee="false", entrytype="D"), **changes}


def profile(**changes):
    snapshot = dict(sourceKind="transparency_usa", sourceUrl=PROFILE, cycleYear=2026, periodStart="2025-01-01",
                    topContributors=[dict(type="ENTITY", name="Valley Electric, LLC", amount=5000),
                                     dict(type="INDIVIDUAL", name="Example Person", amount=50)])
    return {**dict(name="Example Candidate", office="County Commissioner, District 3", jurisdiction="Washoe County, Nevada",
                   entityType="candidate", electionYear=2026,
                   campaignFinance=dict(status="derived_totals", matchConfidence=1, snapshot=snapshot)), **changes}


class TimelineTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.seed = dict(through="2026-09-30", reports=[], gifts=[], payments=[], trails=[])
        self.profiles = []
        self.meetings = [dict(id="meeting-1", public_body_id="city-board", meeting_date="2025-04-01",
                              minutes_url=MINUTES, agenda_url=AGENDA)]
        self.items = [dict(id="item-1", meeting_id="meeting-1", item_number="11.a",
                           source_url=MINUTES, source_text="Contract No. 25300048-B with Valley Electric, LLC.")]
        self.actions = []
        self.action = dict(meetingId="meeting-1", meetingItemId="item-1", bodyId="city-board",
                           agendaItemId="11.a", outcome="Approved", confidence=.95, needsReview=False,
                           sourceUrl=MINUTES, motionText=self.items[0]["source_text"])

    def scan(self, config, *rows):
        for stem, data in (("public-meetings", self.meetings), ("public-meeting-items", self.items),
                           ("public-meeting-action-results", dict(records=self.actions)),
                           ("nevada-financial-coverage", dict(records=self.profiles))):
            (self.folder / (stem + ".json")).write_text(json.dumps(data))
        csv_path = self.folder / "ledger.csv"
        with csv_path.open("w", newline="", encoding="utf-8-sig") as fp:
            writer = csv.DictWriter(fp, fieldnames=COLUMNS[config.get("ledgerFormat", config["id"])])
            writer.writeheader()
            writer.writerows(rows)
        return discover(config, csv_path, self.seed, generated=self.folder)

    def filing(self, amended=False, name="Valley Electric, LLC", **changes):
        idx = len(self.seed["reports"])
        report = dict(candidate="Example Candidate", office="County Clerk, Washoe County", scope="Washoe",
                      amended=amended, period="Jul to Sep 2026 (Report 3)", url=SOS + str(idx))
        self.seed["reports"].append({**report, **changes})
        self.seed["gifts"].append(dict(report=idx, date="2026-08-11", name=name, cents=50000,
                                       type="Monetary", row=1, entry=1))

    def test_filing_version_and_aggregate_are_separate_without_private_fields(self):
        self.filing()
        self.filing(amended=True)
        self.seed["gifts"].append(dict(self.seed["gifts"][-1]))
        self.profiles = [profile(), profile(entityType="official")]
        result = self.scan(COUNTY, county(), county(**{"Payment Budget": "-23.45", "Clearing Doc": ""}))
        self.assertEqual(result["counts"]["businessLeads"], 1)
        lead, = result["candidates"]
        entry, aggregate = lead["campaign"]
        self.assertEqual((entry["kind"], entry["url"], entry["cents"]), ("filing-entry", SOS + "1", 50000))
        self.assertEqual((aggregate["kind"], aggregate["listedCents"]), ("top-list", 500000))
        self.assertNotIn("date", aggregate)
        self.assertEqual(lead["ledger"]["netPostedCents"], 10000)
        self.assertEqual(lead["ledger"]["unclearedRows"], 1)
        self.assertEqual(lead["ledger"]["documents"], ["101"])
        self.assertEqual(lead["status"], "review-only")
        self.assertNotIn("Example Candidate", json.dumps(result))
        self.assertNotIn("Example Person", json.dumps(result))
        self.assertEqual(lead["id"], self.scan(COUNTY, county())["candidates"][0]["id"])

    def test_ambiguous_or_out_of_scope_held(self):
        self.filing(amended=True)
        self.filing(amended=True)
        self.filing(scope="Other office")
        self.filing(office="Washoe County School Board Trustee, District F")
        self.filing(office="County Commissioner, District 3", period="2025 (Annual)")
        self.profiles = [profile(jurisdiction="Sparks"), profile(office="Sparks City Mayor"),
                         profile(office="Washoe County School Board, District F")]
        self.assertEqual(self.scan(COUNTY, county())["candidates"], [])

    def test_no_individuals_loose_names_or_nonvendor_accounts(self):
        self.filing(name="Example Person")
        self.profiles = [profile()]
        self.assertEqual(self.scan(COUNTY, county(**{"Vendor Name": "Valley Electric Inc"}),
                                   county(**{"Vendor Name": "Example Person"}),
                                   county(**{"Vendor Name": "North Valley Electric LLC"}),
                                   county(**{"Vendor Account Group": "ZEMP"}),
                                   county(**{"Vendor Account Group": "ZPCD"}))["candidates"], [])
        self.assertEqual(self.scan(COUNTY, county(), county(**{"Vendor Number": "501"}))["candidates"], [])

    def test_conflicting_aggregate_or_source_without_confidence(self):
        self.profiles = [profile(), profile()]
        self.profiles[1]["campaignFinance"]["snapshot"]["topContributors"][0]["amount"] += 1
        self.assertFalse(self.scan(COUNTY, county())["candidates"])
        self.profiles = [profile()]
        self.profiles[0]["campaignFinance"]["matchConfidence"] = .95
        self.assertFalse(self.scan(COUNTY, county())["candidates"])
        self.profiles = [profile()]
        self.profiles[0]["campaignFinance"]["snapshot"]["topContributors"][0]["type"] = "INDIVIDUAL"
        self.assertFalse(self.scan(COUNTY, county())["candidates"])

    def test_contract_requires_full_suffix_exact_company_and_primary_document(self):
        result = self.scan(CITY, city(), city(employee="true"), city(invoicestatus="Void"),
                           city(actual="-1.45", entrytype="C"), city(description="25300048"),
                           city(description="025300048-B"), city(description="25300048-B2"))
        lead, = result["candidates"]
        self.assertEqual(lead["contract"], "25300048-B")
        self.assertEqual(lead["ledger"]["rows"], 2)
        self.assertEqual(lead["ledger"]["netPostedCents"], 12200)
        self.assertEqual(lead["items"][0]["url"], MINUTES)
        self.assertNotIn("INTERNAL MEMO", json.dumps(result))
        self.assertEqual(result["counts"]["unknown"], 1)
        self.assertEqual(result["counts"]["approvalRecords"], 0)
        for text in ("Contract No. 25300048 with Valley Electric LLC",
                     "Contract No. 25300048-B with North Valley Electric LLC",
                     "Contract No. 25300048-B with Valley Electric Inc",
                     "Contract No. 25300048-B and Contract No. 25300049 with Valley Electric LLC",
                     "Invoice 25300048-B with Valley Electric LLC"):
            self.items[0]["source_text"] = text
            self.assertFalse(self.scan(CITY, city())["candidates"], text)

    def test_exact_action_and_minutes_are_required_for_approval_record(self):
        self.actions = [self.action]
        self.assertEqual(self.scan(CITY, city())["counts"]["approvalRecords"], 1)
        for change in (dict(bodyId="another-board"), dict(agendaItemId="11.b"), dict(meetingItemId="item-2"),
                       dict(meetingId="meeting-2"), dict(needsReview=True), dict(outcome="motion carried"),
                       dict(confidence=.5), dict(sourceUrl=AGENDA), dict(motionText="Approve all")):
            self.actions = [{**self.action, **change}]
            self.assertEqual(self.scan(CITY, city())["counts"]["unknown"], 1, change)
        self.actions = [self.action, self.action]
        self.assertEqual(self.scan(CITY, city())["counts"]["unknown"], 1)
        self.actions = [self.action]
        self.items[0]["source_url"] = AGENDA
        self.assertEqual(self.scan(CITY, city())["counts"]["unknown"], 1)
        self.items[0]["source_url"] = "https://example.gov/packet"
        self.assertFalse(self.scan(CITY, city())["candidates"])
        self.items[0]["source_url"] = MINUTES
        self.meetings[0]["public_body_id"] = "school-board"
        self.assertFalse(self.scan(CITY, city())["candidates"])

    def test_reviewed_trails_and_contracts_are_suppressed(self):
        self.seed["payments"] = [dict(contract="25300048-B")]
        self.seed["trails"] = [dict(company="Valley Electric, LLC")]
        self.filing()
        for config, row in [(CITY, city()), (COUNTY, county())]:
            result = self.scan(config, row)
            self.assertEqual(result["counts"]["covered"], 1)
            self.assertEqual(result["candidates"], [])

    def test_new_registry_entry_can_reuse_an_adapter(self):
        new = dict(id="hill", name="Hill City", jurisdictions=["Hill City"], scope="Hill City",
                   ledgerFormat="carson", bodyIds=["hill-board"], ledgerUrl="https://hill.spending.socrata.com/api/ledger.csv")
        self.meetings[0]["public_body_id"] = "hill-board"
        self.meetings[0]["minutes_url"] = self.items[0]["source_url"] = "https://hill.gov/minutes"
        self.assertEqual(self.scan(new, city())["counts"]["contractLeads"], 1)
        for change in [dict(ledgerFormat="unknown"), dict(ledgerUrl="https://example.gov/private"), dict(bodyIds=[])]:
            with self.assertRaises(ValueError):
                discover({**new, **change}, self.folder / "ledger.csv", self.seed, generated=self.folder)

    def test_streamed_meeting_array_crosses_chunks_and_rejects_bad_inputs(self):
        file = self.folder / "items.json"
        items = [dict(name="x" * 66000), dict(name="test")]
        file.write_text(json.dumps(items))
        self.assertEqual(list(stream_items(file)), items)
        for bad in ("version https://git-lfs.github.com/spec/v1", "[{}", "[{},]", "[{}] more", "["):
            file.write_text(bad)
            with self.assertRaises(ValueError):
                list(stream_items(file))


if __name__ == "__main__":
    unittest.main()
