"""Offline tests against public register references and synthetic ledger rows."""

import csv
import hashlib
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import payment_audit as audit

TARGETS = json.loads(audit.TARGETS.read_bytes())
REFS = {row["check"]: row for row in TARGETS["checks"]}
HEADER = [*audit.FIELDS, "description"]


def row(number="911119444", invoice="456789", uid="example", **values):
    ref = REFS[number]
    item = {
        "uniqueid": uid,
        "paymentchecknumber": number,
        "invoiceid": invoice,
        "vendorid": str(int(ref["vendor"])),
        "vendorname": TARGETS["vendors"][ref["vendor"]],
        "employee": "false",
        "entity": "City",
        "invoicestatus": "Paid",
        "entrytype": "D",
        "date": "2024-01-01T00:00:00.000",
        "actual": f"{ref['cents'] / 100:.2f}",
        "description": "Private text, omit from results",
    }
    item.update(values)
    return item


class PaymentAudit(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "ledger.csv"

    def export(self, *rows, header=HEADER, quoted=False, ranges=None):
        with self.path.open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.writer(
                handle, quoting=csv.QUOTE_ALL if quoted else csv.QUOTE_MINIMAL
            )
            writer.writerow(header)
            writer.writerows([v[name] for name in header] for v in rows)
        return audit.audit_payments(self.path, min_rows=1, ranges=ranges)

    def check(self, *rows, number="911119444"):
        result = self.export(*rows)
        return next(r for r in result["checks"] if r["check"] == number)

    def test_gap_is_separate_and_excludes_boundaries_and_unmonitored_vendors(self):
        gap = {"before": {"number": "911119012"}, "after": {"number": "911119202"},
               "references": 2, "rows": 3}
        a = row(paymentchecknumber="911119037", actual="15")
        b = row(paymentchecknumber="911119037", actual="1.25", uid="2")
        c = row(paymentchecknumber="911119038", invoice="1", vendorid="999999", uid="3")
        d = row(paymentchecknumber="911119202", invoice="2", uid="4")
        reviewed = self.export(d, c, b, a, ranges=[gap])
        self.assertEqual(self.export(a, b, c, d)["summary"], reviewed["summary"])
        leads = reviewed["registerGaps"]["leads"]
        self.assertEqual(len(leads), 1)
        self.assertEqual(leads[0]["status"], "ledger_only")
        self.assertEqual(leads[0]["invoices"], {"456789": 1625})
        self.assertEqual(leads[0]["ledgerCents"], 1625)
        self.assertNotIn("Private text", json.dumps(reviewed))
        for bad in ([gap, gap], [{**gap, "references": 1}], [{**gap, "rows": 1}],
                    [{**gap, "after": {"number": "911119445"}}]):
            with self.assertRaisesRegex(ValueError, "register_"):
                self.export(a, b, c, d, ranges=bad)

    def test_no_partial_gap_credit_mixed_payee_or_reused_invoice(self):
        gap = {"before": {"number": "911119012"}, "after": {"number": "911119202"},
               "references": 1, "rows": 2}
        a = row(paymentchecknumber="911119037", actual="15")
        for values in [{"vendorid": "900000"}, {"entrytype": "C"}, {"actual": "-7"},
                       {"vendorname": "Unexpected"}, {"employee": "true"}]:
            b = row(paymentchecknumber="911119037", uid="2", **values)
            for pair in ((a, b), (b, a)):
                lead = self.export(*pair, ranges=[gap])["registerGaps"]["leads"][0]
                self.assertEqual(lead["status"], "review")
                self.assertIsNone(lead["ledgerCents"])
                self.assertEqual(lead["invoices"], {})
        b = row(paymentchecknumber="911119202", uid="x")
        result = self.export(a, b, ranges=[{**gap, "rows": 1}])
        self.assertEqual(result["registerGaps"]["leads"][0]["reasons"], ["invoice_reused"])

    def test_public_register_inventory(self):
        self.assertEqual(
            hashlib.sha256(audit.TARGETS.read_bytes()).hexdigest(),
            "114cad1310ec5db044f3c174f29b7c644711d8d7322b1cb7e122197c47094a10",
        )
        self.assertEqual(len(REFS), 270)
        self.assertEqual(len(TARGETS["checks"]), 270)
        self.assertEqual(len(TARGETS["vendors"]), 10)
        for ref in REFS.values():
            self.assertIn(ref["cohort"], ("tracked", "historical"))
            self.assertEqual(bool(ref["invoices"]), ref["cohort"] == "historical")
            self.assertGreater(ref["page"], 0)
            doc = TARGETS["registers"][ref["document"]]
            self.assertEqual(
                audit.REGISTER.fullmatch(doc["sourceUrl"])[1], ref["document"]
            )
            self.assertRegex(doc["sha256"], "^[0-9a-f]{64}$")
            if ref["cleared"]:
                self.assertLessEqual(ref["issued"], ref["cleared"])
                self.assertLessEqual(ref["cleared"], doc["generated"])
        tracked = [r for r in REFS.values() if r["cohort"] == "tracked"]
        self.assertEqual(
            (len(tracked), sum(r["cents"] for r in tracked)), (37, 99916997)
        )
        dates = [r for r in tracked if r["cleared"]]
        self.assertEqual((len(dates), sum(r["cents"] for r in dates)), (27, 91268751))

    def test_historical_and_new_matches(self):
        rows = [
            row(n, invoice=i, uid=i, actual=f"{c / 100:.2f}")
            for n, ref in REFS.items()
            for i, c in ref["invoices"].items()
        ]
        self.assertEqual(len(rows), 418)
        self.assertTrue(
            self.check(*rows, number="903124542")["sourceUrl"].endswith(
                "/3590956/Ratify_the_Bills_Backup_Final.pdf#page=2"
            )
        )
        baseline = self.export(*rows)
        self.assertEqual(
            baseline["summary"],
            {
                "historical": 233,
                "historicalMatched": 233,
                "historicalMatchedCents": 493426333,
                "tracked": 37,
                "trackedMatched": 0,
                "trackedMatchedCents": 0,
                "trackedOpen": 37,
                "trackedOpenCents": 99916997,
                "review": 0,
                "missing": 37,
            },
        )
        dated = [r for r in baseline["checks"] if r["postdated"]]
        self.assertEqual([d["check"] for d in dated], ["911117404", "911117461"])
        for d in dated:
            self.assertIsNone(d["cleared"])
            self.assertEqual(d["registerGenerated"], "2026-07-02")
            self.assertEqual(d["issued"], "2026-07-03")
        for member in baseline["checks"]:
            self.assertEqual(member["invoices"], REFS[member["check"]]["invoices"])
        current = self.export(*rows, row())
        self.assertEqual(current["summary"]["trackedMatched"], 1)
        self.assertEqual(current["summary"]["trackedMatchedCents"], 800000)
        self.assertEqual(current["summary"]["trackedOpen"], 36)
        self.assertNotIn("Private text", json.dumps(current))
        self.assertNotIn("CARSON CITY SENIOR", json.dumps(current))

    def test_split_and_reordered_export(self):
        a = row(actual="3500.21")
        b = row(invoice="111", uid="second", actual="2499.79")
        c = row(invoice="111", uid="third", actual="2000")
        found = self.check(a, b, c)
        self.assertEqual(found["status"], "ledger_match")
        self.assertEqual(found["invoices"], {"456789": 350021, "111": 449979})
        self.assertTrue(
            found["sourceUrl"].endswith("/4407424/Ratify_the_Bills_Backup.pdf#page=6")
        )
        first = self.export(a, b, c)
        second = self.export(c, a, b, quoted=True)
        self.assertEqual(first["rowsSha256"], second["rowsSha256"])
        self.assertNotEqual(first["ledgerSha256"], second["ledgerSha256"])
        self.assertEqual(first["checks"], second["checks"])

    def test_vendor_and_amount_only(self):
        self.assertEqual(self.check(row("911119825"))["status"], "missing")
        self.assertEqual(
            self.check(row(paymentchecknumber="0", invoicestatus="Approved"))["status"],
            "missing",
        )
        second = self.check(row("911119825"), number="911119825")
        self.assertEqual(second["status"], "ledger_match")
        self.assertIsNone(second["cleared"])

    def test_whole_total_cannot_hide_reallocation(self):
        number = "903115440"
        result = self.check(row(number), number=number)
        self.assertEqual(result["reasons"], ["allocation_changed"])
        self.assertEqual(result["invoices"], {})
        self.assertEqual(result["matchedCents"], 0)

    def test_conflicting_or_incomplete_distributions(self):
        for field, value in [
            ("vendorid", "5000"),
            ("vendorname", "OTHER"),
            ("employee", "true"),
            ("entity", "County"),
            ("entrytype", "C"),
            ("invoicestatus", "Approved"),
            ("invoiceid", "0"),
            ("invoiceid", "not a number"),
            ("actual", "-1"),
            ("actual", "7999.99"),
            ("actual", "8000.001"),
            ("actual", "Infinity"),
        ]:
            with self.subTest(field=field, value=value):
                item = self.check(row(**{field: value}))
                self.assertEqual(item["status"], "review")
                self.assertEqual(item["invoices"], {})
                self.assertEqual(item["matchedCents"], 0)
        with patch.object(audit, "datetime") as now:
            now.now.return_value.date.return_value.isoformat.return_value = "2026-12-31"
            self.assertEqual(
                self.check(row(date="2026-10-01"))["reasons"], ["posting_date"]
            )

    def test_reuse_and_duplicate_detection(self):
        for other in ["911119825", "1", "0"]:
            item = self.check(row(), row(uid="another", paymentchecknumber=other))
            self.assertEqual(item["reasons"], ["invoice_reused"])
        with self.assertRaises(ValueError):
            self.export(row(), row())
        with self.assertRaises(ValueError):
            self.export(row(uid=""))

    def test_bound_untrusted_data_and_detect_file_change(self):
        inputs = [row(uid=str(i), invoice=str(i + 1), actual="1.00") for i in range(65)]
        result = self.check(*inputs)
        self.assertIn("allocation_limit", result["reasons"])
        self.assertEqual(result["invoices"], {})
        self.assertIn(
            "invoice_reference", self.check(row(invoice="1234567890123"))["reasons"]
        )
        with (
            patch.object(audit, "_digest", side_effect=["before", "after"]),
            self.assertRaisesRegex(ValueError, "ledger_changed"),
        ):
            self.export(row())

    def test_future_register_survives_ledger_rollover(self):
        fingerprint = "b" * 64
        record = {
            "check": "911122222",
            "vendorCode": "000356",
            "wholeCheckCents": 800000,
            "registerPage": 4,
            "issued": "2026-10-09",
            "cleared": None,
            "sha256": fingerprint,
        }
        period = {
            "sha256": fingerprint,
            "start": "2026-10-01",
            "end": "2026-10-30",
            "generated": "2026-10-30",
            "page": 11,
            "sourceUrl": "https://carsoncity.granicus.com/services/legistar/download/pdf/9999999/Corrected_Backup.pdf",
        }
        reg = {
            "status": "verified",
            "vendorLedgerHash": "a" * 64,
            "vendorChecks": [record],
            "series": {"periods": [period]},
        }
        section = {"register": reg, "data": {"rowsSha256": "a" * 64}}
        new = audit.follow_register(section, {})
        self.assertIn("911122222", new)
        self.export(row(paymentchecknumber="911122222"))
        reviewed = audit.audit_payments(self.path, min_rows=1, extra=new)
        self.assertEqual(reviewed["summary"]["tracked"], 38)
        self.assertEqual(reviewed["summary"]["trackedMatched"], 1)
        reg["vendorChecks"] = []
        self.assertEqual(audit.follow_register(section, new), new)
        reg["vendorChecks"] = [dict(record, wholeCheckCents=1)]
        with self.assertRaisesRegex(ValueError, "new_register_conflict"):
            audit.follow_register(section, new)
        reg["vendorChecks"] = [dict(record, check="911119444")]
        with self.assertRaisesRegex(ValueError, "reviewed_register_changed"):
            audit.follow_register(section, {})
        reg["status"] = "held"
        with self.assertRaisesRegex(ValueError, "register_held"):
            audit.follow_register(section, new)

    def test_reject_partial_or_malformed_export(self):
        self.export(row())
        with self.assertRaisesRegex(ValueError, "incomplete_ledger"):
            audit.audit_payments(self.path)
        for columns in [HEADER[1:], HEADER + ["vendorname"]]:
            with self.assertRaises(ValueError):
                self.export(row(), header=columns)
        with self.assertRaises(ValueError):
            self.export()
        with self.assertRaises(ValueError):
            self.export(row(date="9999-12-31"))
        with self.assertRaises(ValueError):
            self.export(row(paymentchecknumber=""))
        self.path.write_text(",".join(HEADER) + '\n"bad\n')
        with self.assertRaises(ValueError):
            audit.audit_payments(self.path, min_rows=1)


if __name__ == "__main__":
    unittest.main()
