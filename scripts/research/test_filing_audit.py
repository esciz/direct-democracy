"""Offline filing fixtures including the three hash-pinned historical copies."""

import json
import re
import unittest
from unittest.mock import patch

import filing_audit as audit

URL = "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn=ExampleSource%253d"


def coverage():
    checks = {
        "standalone": [],
        "attempts": [],
        "pendingReview": [],
        "attempted": 0,
        "eligible": 3,
        "deferred": 3,
        "blocked": True,
        "blockedUntil": "2026-12-21T16:57:46.924Z",
    }
    for pin, (office, amended, filed, raised, spent) in audit.PINS.items():
        raw = audit.copy_path(audit.ROOT, pin).read_text()
        url = audit.urljoin(URL, re.search(r'href="([^"]*ViewCCEReport[^"]+)"', raw)[1])
        name = re.search(r'id="ctl\d+_mobjReportSummary_tdCandidateNameCell"[^>]*>([^<]*)', raw)[1]
        checks["standalone"].append(
            {
                "candidate": name,
                "office": office,
                "amended": amended,
                "filedOn": filed,
                "raisedCents": raised,
                "spentCents": spent,
                "periodStart": "2026-01-01",
                "periodEnd": "2026-03-31",
                "sha256": pin,
                "sourceKind": "nevada_sos",
                "retrievedAt": None,
                "sourceUrl": url,
                "status": "archived",
            }
        )
    return {"records": [], "directFilingChecks": checks}


def profile(url=URL):
    lead = {"sourceUrl": url, "listedReport": "Report 1", "listedFiledOn": "2026-04-13"}
    return {
        "jurisdiction": "Nevada",
        "entityType": "candidate",
        "name": "Example Candidate",
        "office": "Nevada Assembly District 12",
        "electionYear": 2026,
        "campaignFinance": {"officialReportLeads": [lead], "directReports": []},
    }


def verified(c, url=URL):
    p = profile(url)
    row = {
        "candidate": p["name"],
        "office": "State Assembly, District 12",
        "amended": False,
        "filedOn": "2026-04-13",
        "raisedCents": 123,
        "spentCents": 0,
        "periodStart": "2026-01-01",
        "periodEnd": "2026-03-31",
        "sha256": "d" * 64,
        "sourceKind": "nevada_sos",
        "retrievedAt": "2026-04-14T00:00:01.000Z",
        "sourceUrl": url,
        "status": "verified",
    }
    p["campaignFinance"]["directReports"].append(row)
    c["records"].append(p)
    checks = c["directFilingChecks"]
    checks["attempts"].append(
        {
            "outcome": "verified",
            "sourceUrl": url,
            "sha256": row["sha256"],
            "attemptedAt": "2026-04-14T00:00:00.000Z",
        }
    )
    checks["attempted"] += 1
    checks["eligible"] += 1
    return row


class Filings(unittest.TestCase):
    def test_archive_and_privacy(self):
        result = audit.audit(coverage())
        totals = result["summary"]
        self.assertEqual((totals["forms"], totals["archived"], totals["verified"]), (125, 3, 0))
        self.assertEqual(
            (totals["scheduleEntries"], totals["scheduleForms"], totals["archiveErrors"]),
            (1297, 3, 0),
        )
        self.assertEqual(
            (totals["embeddedSmallContributionsCents"], totals["embeddedSmallExpensesCents"]),
            (196500, 157227),
        )
        self.assertTrue(totals["blocked"])
        self.assertEqual(len(audit.BASE["unmatched"]), 32)
        self.assertNotRegex(
            json.dumps(result),
            r"@|https?://|(?i:address|contact|phone|candidate|contributor_name|payee_name)",
        )
        self.assertTrue(all(re.fullmatch("[0-9a-f]{64}", f["key"]) for f in result["gaps"]))

    def test_archive_changed(self):
        c = coverage()
        row = c["directFilingChecks"]["standalone"][0]
        raw = audit.copy_path(audit.ROOT, row["sha256"]).read_bytes()
        with self.assertRaisesRegex(audit.Review, "original_hash"):
            audit.archived_schedule(raw + b" ", row["sourceUrl"], row["sha256"])
        with self.assertRaisesRegex(audit.Review, "selected_version"):
            audit.archived_schedule(raw, URL, row["sha256"])
        row["candidate"] = "Altered"
        totals = audit.audit(c)["summary"]
        self.assertEqual(
            (totals["forms"], totals["archiveErrors"], totals["scheduleForms"]), (124, 1, 2)
        )

        row["status"] = "retained"
        row["retrievedAt"] = "2026-05-01T10:00:00.000Z"
        self.assertEqual(audit.audit(c)["summary"]["retained"], 0)

    def test_schedule_totals_and_splits(self):
        grouped = {"scheduleCents": 12000, "atMost100GroupCents": 0}
        self.assertEqual(audit.account(grouped, 12000, 2500), "summary_only")
        with self.assertRaisesRegex(audit.Review, "unresolved_schedule_coverage"):
            audit.account(grouped, 9500, 2500)
        grouped["atMost100GroupCents"] = 2500
        self.assertEqual(audit.account(grouped, 9500, 2500), "already_in_schedule")
        for bad in ("$2.30.23", "$2.123", "$12,34.01"):
            with self.assertRaisesRegex(audit.Review, "unsupported_amount"):
                audit.cents(bad)

    def test_mirror_and_positive_identity(self):
        c = coverage()
        mirror = profile(URL.replace("%253d", "%3D"))
        c["records"].append(mirror)
        sid = audit.token(audit.form_id(URL))
        with patch.dict(audit.BASE, unmatched={sid: "no_saved_form"}):
            self.assertEqual(audit.audit(c)["summary"]["unmatchedLinks"], 1)
            verified(c)
            result = audit.audit(c)
            self.assertEqual(result["matchedLinks"], [sid])
            self.assertEqual(result["summary"]["previousGapsMatched"], 1)
            self.assertEqual(result["summary"]["mirroredLinks"], 1)
            mirror["office"] = "State Senate, District 12"
            result = audit.audit(c)
            self.assertEqual(result["matchedLinks"], [])
            self.assertIn({"key": sid, "issue": "directory_conflict"}, result["gaps"])

    def test_ballot_pin_rejects_coordinated_directory_and_form_changes(self):
        c = coverage()
        form = verified(c)
        p = c["records"][0]
        link = p["campaignFinance"]["officialReportLeads"][0]
        sid = audit.key(link)
        pin = audit.ballot_binding(sid, p, link)
        with patch.dict(audit.BALLOT, links={sid: pin}):
            p["office"] = "State Assembly, District 12"
            result = audit.audit(c)
            self.assertEqual(result["summary"]["ballotLinksUnchanged"], 1)
            self.assertEqual(result["matchedLinks"], [sid])
            form["office"] = p["office"] = "State Senate, District 12"
            result = audit.audit(c)
            self.assertEqual(result["summary"]["ballotLinksChanged"], 1)
            self.assertEqual(result["matchedLinks"], [])
            self.assertIn({"key": sid, "issue": "ballot_link_changed"}, result["gaps"])

    def test_ballot_pin_never_substitutes_for_a_form(self):
        c = coverage()
        p = profile()
        link = p["campaignFinance"]["officialReportLeads"][0]
        sid = audit.key(link)
        pin = audit.ballot_binding(sid, p, link)
        with patch.dict(audit.BALLOT, links={sid: pin}):
            self.assertEqual(audit.audit(c)["summary"]["ballotLinksAbsent"], 1)
            c["records"].append(p)
            self.assertIn({"key": sid, "issue": "no_saved_form"}, audit.audit(c)["gaps"])
            mirror = profile()
            mirror["campaignFinance"]["officialReportLeads"][0]["listedReport"] = "Report 2"
            c["records"].append(mirror)
            self.assertIn({"key": sid, "issue": "ballot_link_changed"}, audit.audit(c)["gaps"])

    def test_reviewed_ballot_inventory(self):
        self.assertEqual(audit.BALLOT["links"].keys(), audit.BASE["unmatched"].keys())
        for digest in audit.BALLOT["links"].values():
            self.assertRegex(digest, r"^[a-f0-9]{64}$")

    def test_duplicate_versions(self):
        c = coverage()
        verified(c)
        verified(c, URL.replace("ExampleSource", "Alternate"))
        result = audit.audit(c)
        self.assertEqual(result["matchedLinks"], [])
        self.assertEqual(sum(i["issue"] == "competing_quarter" for i in result["gaps"]), 2)
        self.assertEqual(result["summary"]["verified"], 0)

    def test_changed_or_missing_form(self):
        c = coverage()
        row = verified(c)
        row["sha256"] = "a" * 64
        self.assertEqual(audit.audit(c)["matchedLinks"], [])
        c["records"] = []
        sid = audit.token(audit.form_id(URL))
        with patch.dict(audit.BASE, unmatched={sid: "no_saved_form"}):
            result = audit.audit(c)
            self.assertEqual(result["summary"]["previousGapsMatched"], 0)
            self.assertIn({"key": sid, "issue": "link_removed"}, result["gaps"])

    def test_out_of_scope_urls(self):
        for url in (
            URL + "&next=1",
            URL.replace("nvsos.gov", "invalid.example"),
            URL + "%2",
            URL.replace("%253d", "%25253d"),
        ):
            with self.assertRaises(audit.Review):
                audit.form_id(url)


if __name__ == "__main__":
    unittest.main()
