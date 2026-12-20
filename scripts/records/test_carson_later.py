"""Offline register tests for vendor evidence beyond the dated city checkbook."""
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import carson_register as register
import test_carson_register as fixtures


class LaterChecksTests(unittest.TestCase):
    def setUp(self):
        self.source = fixtures.SeriesTests()
        self.source.setUp()
        self.addCleanup(self.source.doCleanups)
        self.pages = self.source.pdf_text
        self.pages[b"%PDF-test-1"] = self.pages[b"%PDF-test-1"].replace(
            b"000001 Example Name", b"001896 SOLENIS LLC")
        self.pages[b"%PDF-test-2"] = self.pages[b"%PDF-test-2"].replace(
            b"PRINTED 000001 Example Name", b"PRINTED 002057 TYLER TECHNOLOGIES INC")

    def test_full_codes_and_exact_printed_labels_match_reviewed_suppliers(self):
        seed = Path(__file__).resolve().parents[2] / "data/seed"
        vendors = json.loads((seed / "nevada-records-dec-2026.json").read_bytes())["payments"]
        grants = json.loads((seed / "carson-grant-review.json").read_bytes())["checks"]
        expected = {v["vendor"]: (v.get("supplier") or v["name"]).upper()[:25].strip()
                    for v in vendors + grants}
        self.assertEqual(10, len(expected))
        self.assertEqual(expected, register.VENDOR_NAMES)
        self.assertEqual(set(register.REVIEWED_DIGESTS), set(register.REVIEWED_VENDOR_ROWS))

    def test_no_unrelated_rows_cutoff_overlap_void_or_inferred_invoices(self):
        # 101 was issued at the cutoff, 103 was voided, and 201 was already
        # in the ledger. 202 and 301 belong to unrelated payees.
        self.pages[b"%PDF-test-1"] = self.pages[b"%PDF-test-1"].replace(
            b"SOLENIS LLC 15.00", b"SOLENIS LLC 15.00 1 09/21/2024").replace(
            b"17.00 30.00", b"2.00 45.00")
        result = self.source.check()
        self.assertEqual(result["status"], "verified")
        periods = result["series"]["periods"]
        self.assertEqual(result["vendorChecks"], [
            dict(vendorCode="001896", check="102", issued="2024-09-19", cleared="2024-09-21",
                 wholeCheckCents=1500, registerPage=1, sha256=periods[0]["sha256"]),
            dict(vendorCode="002057", check="203", issued="2024-09-27", cleared=None,
                 wholeCheckCents=700, registerPage=1, sha256=periods[1]["sha256"]),
        ])
        self.assertEqual(result["series"]["afterLedger"]["count"], 5)
        self.assertNotIn("Example Name", json.dumps(result))
        self.source.ledger = self.source.new_ledger("2024-09-19")
        advanced = self.source.check(result)
        self.assertEqual(advanced["status"], "verified")
        self.assertEqual(advanced["vendorChecks"], result["vendorChecks"][1:])

    def test_changes_held_without_replacing_previous_evidence(self):
        prior = self.source.check()
        key = b"%PDF-test-1"
        original = self.pages[key]
        for changed in (b"PRINTED 001896 SOLENIS", b"PRINTED 001896 SOLENIS LLC II",
                        b"PRINTED 001897 SOLENIS LLC", b"WIRE 001896 SOLENIS LLC",
                        b"PRINTED 002057 TYLER TECHNOLOGIES INC"):
            with self.subTest(changed=changed):
                self.pages[key] = original.replace(b"PRINTED 001896 SOLENIS LLC", changed)
                held = self.source.check(prior)
                self.assertEqual(held["status"], "held")
                self.assertEqual(held["vendorChecks"], prior["vendorChecks"])
                self.assertEqual(held["series"], prior["series"])

    def test_unreliable_dates_and_replaced_extractions_never_publish(self):
        self.pages[b"%PDF-test-2"] = self.pages[b"%PDF-test-2"].replace(
            b"WIRE 000001 Example Name", b"PRINTED 001896 SOLENIS LLC")
        self.assertEqual(self.source.check()["reason"], "vendor_review")
        with patch.object(register, "REVIEWED_VENDOR_ROWS", {"2024-09-20": "f" * 64}):
            self.assertEqual(self.source.check()["reason"], "changed_vendor")

    def test_vendor_checks_never_exceed_status_subtotals(self):
        entries = {123: ("2024-09-22", 500, False, None)}
        vendors = {123: ("001896", 1, "PRINTED")}
        period = dict(end="2024-09-25", page=2, generated="2024-09-25", sha256="a" * 64,
                      afterLedger=dict(register.empty_subset(), outstandingCount=1, outstandingCents=499))
        with self.assertRaisesRegex(register.RegisterConflict, "vendor_review"):
            register.later_checks(period, entries, vendors, "2024-09-18", set())

    def test_cold_start_does_not_hide_a_known_period_missing_from_the_archive(self):
        self.source.ledger = self.source.new_ledger("2026-09-18")
        result = self.source.check()
        self.assertEqual((result["status"], result["reason"]), ("held", "missing_period"))
        self.assertNotIn("vendorChecks", result)


if __name__ == "__main__":
    unittest.main()
