"""Offline regression checks for whole check amounts and the allocations within them."""
import csv
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import carson_reconciliation as proof
from refresh import SEED as RECORDS, digest, main


class ReconciliationTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.path = self.root / "carson.csv"
        self.review = json.loads(proof.SEED.read_bytes())
        self.rows = []
        for grant in self.review["checks"]:
            org, obj = grant["account"].split("-")
            for item in grant["invoices"]:
                self.rows.append(dict(uniqueid=str(len(self.rows)), date=grant["posted"], entity="City",
                                      employee="false", vendorid=grant["vendor"], vendorname=grant["name"].upper(),
                                      fiscalyear="2027", paymentchecknumber=grant["check"], invoiceid=item["invoice"],
                                      invoicestatus="Paid", entrytype="D", actual=f'{item["cents"]/100:.2f}',
                                      description=grant["description"], organizationcode=org, objectcode=obj))
        self.rows.append(dict(self.rows[0], uniqueid="other", date="2026-09-18", paymentchecknumber="0",
                              invoiceid="1940298594", vendorid="000356", invoicestatus="Approved",
                              objectcode="501280", actual="8000.00", description="Other account"))
        self.review["ledgerRows"] = len(self.rows)

    def write(self, rows):
        with self.path.open("w", newline="") as stream:
            writer = csv.DictWriter(stream, fieldnames=list(self.rows[0]))
            writer.writeheader()
            writer.writerows(rows)

    def test_sequence_is_a_document_comparison_not_a_new_payment(self):
        row = dict(self.rows[0], accounttype="Expense", paymentchecknumber="911119037")
        keys = ("uniqueid", "paymentchecknumber", "date", "vendorid", "invoiceid", "actual",
                "accounttype", "entrytype", "organizationcode", "objectcode")
        fingerprint = sha256(json.dumps([[row[k] for k in keys]], separators=(",", ":")).encode()).hexdigest()
        edges = {911119012: ("2026-08-28", 12, "a"), 911119202: ("2026-09-11", 1, "b")}
        def edge(n):
            return dict(number=str(n), issued=edges[n][0], page=edges[n][1], url=edges[n][2])
        seed = dict(registers=len(proof.REGISTERS), entries=2, references=1, rows=1, rowsSha256=fingerprint,
                    ranges=[dict(before=edge(min(edges)), after=edge(max(edges)), rows=1, references=1)])
        self.rows = [row]
        self.write(self.rows)
        with patch.object(proof, "SEQUENCES", self.root/"sequence.json"):
            proof.SEQUENCES.write_text(json.dumps(seed))
            self.assertEqual(proof.sequence_evidence(self.path, edges), seed)
            seed.update(entries=3)
            proof.SEQUENCES.write_text(json.dumps(seed))
            with self.assertRaisesRegex(ValueError, "AP match"):
                proof.sequence_evidence(self.path, {**edges, 911119037: ("2026-09-04", 1, "c")})
            seed.update(entries=2)
            proof.SEQUENCES.write_text(json.dumps(seed))
            for rows in ([], [row,row], [dict(row, actual="0.01")], [dict(row, invoicestatus="Approved")]):
                self.write(rows)
                with self.assertRaises(ValueError):
                    proof.sequence_evidence(self.path, edges)

    def test_grant_checks_group_invoices_and_exclude_approval_only(self):
        self.write(self.rows)
        data = proof.ledger_projection(self.path, self.review)
        self.assertEqual(sum(item["cents"] for item in data["grants"]), 13511040)
        check = data["grants"][-1]
        self.assertEqual(check["checkCents"], 750000)
        self.assertEqual(check["invoices"], [dict(id="1940298592", cents=250000), dict(id="1940298593", cents=500000)])
        self.assertFalse(data["reviewNeeded"])
        self.write(self.rows + [dict(self.rows[0], paymentchecknumber="12", date="2026-09-19")])
        updated = proof.ledger_projection(self.path, self.review)
        self.assertTrue(updated["reviewNeeded"])
        self.assertEqual(updated["grants"], data["grants"])

    def test_repeated_reversed_or_modified_invoices_require_review(self):
        first = self.rows[0]
        for rows in [self.rows + [dict(first, uniqueid="dup")], self.rows[:-1] + [dict(self.rows[-1], actual="8001.00")],
                     [dict(first, invoicestatus="Void")] + self.rows[1:], [dict(first, entrytype="C")] + self.rows[1:],
                     [dict(first, vendorid="000000")] + self.rows[1:], [dict(first, actual="1.00")] + self.rows[1:]]:
            self.write(rows)
            with self.assertRaises(ValueError):
                proof.ledger_projection(self.path, self.review)

    def test_shared_check_exact_scope_and_reused_invoice_id(self):
        base = dict(self.rows[0], paymentchecknumber="101", vendorname="Example", vendorid="111111",
                    invoiceid="100", description="Contract 12345", organizationcode="123", objectcode="456")
        rows = [dict(base, uniqueid="a", actual="10.00"), dict(base, uniqueid="b", actual="25.00"),
                dict(base, uniqueid="c", actual="50.00", description="Unrelated order", invoiceid="110")]
        evidence = [dict(doc="101", id=uid, invoice="100", account="123-456", day=base["date"], cents=cents)
                    for uid, cents in (("a", 1000), ("b", 2500))]
        project = dict(supplier="Example", vendor="111111", contract="12345", evidence=evidence, paid=3500)
        other = dict(base, paymentchecknumber="102", vendorid="222222", uniqueid="d", description="Different vendor")
        fingerprint = sha256(json.dumps(sorted([[r[k] for k in proof.CHECK_FIELDS] for r in rows]),
                                        separators=(",", ":")).encode()).hexdigest()
        with patch.object(proof, "CHECK_HASH", fingerprint):
            self.write(self.rows + rows[::-1] + [other])
            data = proof.ledger_projection(self.path, self.review, [project])
            item = data["payments"][0]
            self.assertEqual((item["cents"], item["checkCents"], item["contract"]), (3500, 8500, "12345"))
            self.assertEqual(item["invoices"], [dict(id="100", cents=3500)])
            self.assertNotIn("Unrelated", json.dumps(data))
            for index, change in ((0, dict(description="Contract 123456")), (2, dict(actual="50.01"))):
                changed = rows.copy()
                changed[index] = dict(changed[index], **change)
                self.write(self.rows + changed)
                with self.assertRaises(ValueError):
                    proof.ledger_projection(self.path, self.review, [project])

    def test_ap_matches_the_entire_check_and_vendor_not_the_project_share(self):
        pages = ["""City of Carson City AP CHECK RECONCILIATION REGISTER
FOR CASH ACCOUNT: 999 101000 FOR: All Except Stale
CHECK # CHECK DATE TYPE VENDOR NAME UNCLEARED CLEARED BATCH CLEAR DATE
101 10/05/2025 PRINTED 111111 Example Name 85.00 1 10/07/2025
1 CHECKS CASH ACCOUNT TOTAL 0.00 85.00
Report generated: 10/10/2025 10:40 Page 1""", """City of Carson City AP CHECK RECONCILIATION REGISTER
UNCLEARED CLEARED
1 CHECKS FINAL TOTAL 0.00 85.00 ** END OF REPORT
Report generated: 10/10/2025 10:40 Page 2"""]
        spec = ("2025-10-01", "2025-10-07", "2025-10-15", 8500, "1234567", "a" * 64)
        def verify(amount=8500, vendor="111111", posted="2025-10-02", status="unconfirmed"):
            checks = {"101": dict(checkCents=amount, cents=3500, status=status)}
            source = {"101": dict(vendor=vendor, issued=None, cleared=None, posted=posted)}
            proof.verify_register(pages, spec, source, checks, {})
            return checks["101"]
        check = verify()
        self.assertEqual((check["page"], check["cleared"], check["cents"]), (1, "2025-10-07", 3500))
        for change in (dict(amount=3500), dict(vendor="222222"), dict(posted="2025-10-06"), dict(status="cleared")):
            with self.assertRaises(ValueError):
                verify(**change)

    def test_supplier_line_math_and_blank_po(self):
        heading = "Tyler Technologies, Inc. CI100-00252376 01/31/26 "
        line = "03/14/22 License 2 $1.00 $2.00\n03/05/2026 - 03/04/2027\n"
        pages = [heading + "1 of 3 CARSON CITY, NV CITY OF Cust PO# Sales Order Billing Schedule "
                 "SBI1000-000005762 200-2018105017\n" + line * 30, heading + "2 of 3\n" + line,
                 heading + "3 of 3 Subtotal $ 62.00 Sales Tax $0.00 Total $ 62.00"]
        check = dict(check="911115961", invoices=[{}], cents=6200, checkCents=6200)
        self.assertIsNone(proof.verify_invoice(pages, check)["po"])
        for before, after in (("SBI1000", "PO1 SBI1000"), ("2 $1.00", "3 $1.00"), ("2027", "2026")):
            with self.assertRaises(ValueError):
                proof.verify_invoice([pages[0].replace(before, after)] + pages[1:], check)

    def test_ledger_only_reorder_retains_the_previous_proof_as_held(self):
        original = dict(sha256="a" * 64, rowsSha256="0" * 64, latest="2026-09-18")
        verification = dict(status="verified", data=dict(checkedAt="2026-12-18", ledgerSha256=original["sha256"]))
        previous = dict(seed=digest(RECORDS), washoe=dict(status="held", data=None),
                        carson=dict(status="verified", data=original, reconciliation=verification))
        output, report = self.root / "runtime.json", self.root / "report.json"
        for raw, status in [("a" * 64, "verified"), ("b" * 64, "held")]:
            output.write_text(json.dumps(previous))
            updated = dict(status="verified", data=dict(original, sha256=raw))
            with patch("sys.argv", ["refresh", "--only", "carson", "--output", str(output),
                                    "--report", str(report)]), patch("refresh.refresh", return_value=updated), \
                    patch("refresh.reconciliation_monitor") as monitor, patch("builtins.print"):
                main()
                monitor.assert_not_called()
            proof_state = json.loads(output.read_text())["carson"]["reconciliation"]
            self.assertEqual(proof_state["status"], status)
            self.assertEqual(proof_state["data"], verification["data"])

    def test_missing_pdf_never_inherits_clearance_and_changed_pdf_holds(self):
        self.write(self.rows)
        proof_data = dict(status="verified", data=dict(sha256=sha256(self.path.read_bytes()).hexdigest(),
                                                       latest="2026-09-18", rowsSha256="0" * 64))
        previous = dict(status="verified", data=dict(checkedAt="2026-12-01"))
        with patch.object(proof, "SEED", self.root / "review.json"):
            proof.SEED.write_text(json.dumps(self.review))
            def missing(url, target):
                raise OSError("timeout")
            def changed(url, target):
                target.write_bytes(b"%PDF-replacement")
            with patch.object(proof, "verify_authorizations"), patch.object(proof, "expected_checks",
                    return_value={r["check"]: r for r in self.review["checks"]}):
                def run(fetch):
                    return proof.monitor(self.root, fetch, previous, proof_data, [dict(vendor="001896", evidence=[], paid=0)])
                with patch.object(proof, "CHECK_HASH", sha256(b"[]").hexdigest()):
                    current = run(missing)
                    self.assertTrue(current["data"]["reviewNeeded"])
                    self.assertTrue(all(x["status"] == "unconfirmed" for x in current["data"]["grants"]))
                    held = run(changed)
                    self.assertEqual((held["status"], held["reason"]), ("held", "registers"))
                    self.assertEqual(held["data"], previous["data"])


if __name__ == "__main__":
    unittest.main()
