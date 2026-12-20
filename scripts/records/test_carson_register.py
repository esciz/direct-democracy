"""Offline contract tests for Carson City's independent AP register series."""
from datetime import date
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import carson_register as register
from refresh import SEED, digest, main


class SeriesTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.files, self.pdf_text, self.items = {}, {}, {}
        self.archive = self.root / "carson-archive"
        self.ledger = self.new_ledger("2024-09-18")
        # An entry on the cutoff day, one after it and a void.
        self.add(1, "2024-09-17", "2024-09-20", "2024-09-26", "09/21/2024", [
            "101 09/18/2024 WIRE 000001 Example Name 30.00 1 09/18/2024",
            "102 09/19/2024 PRINTED 000001 Example Name 15.00",
            "103 09/20/2024 VOID 000001 Example Name 2.00",
        ], "17.00", "30.00", "47.00")
        # A later check number is already in the ledger. No amount match is needed.
        self.add(2, "2024-09-23", "2024-09-27", "2024-10-03", "09/27/2024", [
            "201 09/23/2024 PRINTED 000001 Example Name 5.00",
            "202 09/24/2024 WIRE 000001 Example Name 50.00 1 09/23/2024",
            "203 09/27/2024 PRINTED 000001 Example Name 7.00",
        ], "12.00", "50.00", "62.00")
        self.add(3, "2024-09-30", "2024-10-04", "2024-10-10", "10/03/2024", [
            "301 10/04/2024 PRINTED 000001 Example Name 18.00",
        ], "18.00", "0.00", "18.00")

    def new_ledger(self, latest):
        path = self.root / "carson.csv"
        path.write_text(f"date,paymentchecknumber\n{latest},000201\n{latest},0\n")
        return dict(status="verified", data=dict(sha256=digest(path), rows=2, latest=latest))

    def add(self, clip, start, end, meeting, generated, checks, pending, cleared, stated):
        item = "9.a"
        staff = f"https://d2kbkoa27fdvtw.cloudfront.net/carsoncity/{clip:032x}.html"
        pdf = f"https://carsoncity.granicus.com/services/legistar/download/pdf/{clip}/Ratify_the_Bills.pdf"
        label = register.printed
        title = ("ratifying the approval of bills and other requests for payments by the City Manager "
                 f"for the period of {label(start)}, through {label(end)}.")
        self.files[staff] = (f"Agenda Item No: {item} STAFF REPORT Report To: Board of Supervisors "
                             f"Meeting Date: {label(meeting)} {title} Accounts Payable &amp; Wire Transfers "
                             f'${stated} <a href="{pdf}">Ratify the Bills</a>').encode()
        raw = self.files[pdf] = f"%PDF-test-{clip}".encode()
        total = f"{pending} {cleared}"
        self.pdf_text[raw] = "\n".join([
            register.TITLE, "FOR CASH ACCOUNT: 999 101000 FOR: All Except Stale",
            "CHECK # CHECK DATE TYPE VENDOR NAME UNCLEARED CLEARED BATCH CLEAR DATE", *checks,
            f"{len(checks)} CHECKS CASH ACCOUNT TOTAL {total}", f"Report generated: {generated} 10:40 Page 1",
            "\f" + register.TITLE, f"UNCLEARED CLEARED {len(checks)} CHECKS FINAL TOTAL {total} ** END OF REPORT",
            f"Report generated: {generated} 10:40 Page 2"]).encode()
        agenda = (f'Board of Supervisors {label(meeting)} {item} For Possible Action: '
                  f'{title} <a href="{staff}">Click Here for Staff Report</a></html>')
        self.files[register.CITY + f"/AgendaViewer.php?view_id=2&clip_id={clip}"] = agenda.encode()
        self.items[clip] = (f'<tr>Name, Board of Supervisors Date, {date.fromisoformat(meeting):%b %d, %Y} '
                            f'<a href="AgendaViewer.php?view_id=2&clip_id={clip}">Agenda</a></tr>')
        self.archive.write_text("".join(self.items.values()) + "</html>")

    def fetch(self, url, path):
        path.write_bytes(self.files[url])

    def extract(self, args, **kwargs):
        raw = Path(args[-2]).read_bytes()
        return type("Result", (), dict(stdout=self.pdf_text[raw]))()

    def check(self, previous=None):
        with patch("carson_register.subprocess.run", side_effect=self.extract):
            return register.monitor_series(self.root, self.fetch, previous, self.ledger)

    def test_full_refresh_reports_the_same_register_and_preserves_the_posting_cutoff(self):
        output, report = self.root / "runtime.json", self.root / "report.json"

        def ledger(source, destination, *args):
            destination.write_bytes((self.root / "carson.csv").read_bytes())
            return dict(self.ledger)

        def probes(seed, tmp):
            (tmp / "carson-archive").write_bytes(self.archive.read_bytes())
            return {}

        with patch("sys.argv", ["refresh", "--output", str(output), "--report", str(report)]), \
                patch("refresh.refresh", side_effect=ledger), patch("refresh.monitors", side_effect=probes), \
                patch("refresh.fetch", side_effect=self.fetch), patch("builtins.print"), \
                patch("carson_register.subprocess.run", side_effect=self.extract):
            main()
        runtime = json.loads(output.read_text())
        status = json.loads(report.read_text())["ledgers"]["carson"]
        self.assertEqual(status["register"], runtime["carson"]["register"])
        self.assertEqual(status["register"]["status"], "verified")
        self.assertEqual(status["register"]["series"]["through"], "2024-10-04")
        self.assertEqual(status["latest"], "2024-09-18")
        self.assertEqual(runtime["carson"]["data"], self.ledger["data"])
        self.assertNotIn("register", runtime["washoe"])
        self.assertNotIn("Example Name", output.read_text() + report.read_text())

    def test_calendar_gaps_cutoff_collisions_and_flags(self):
        result = self.check()
        self.assertEqual(result["status"], "verified")
        s = result["series"]
        self.assertEqual(s["ledgerThrough"], "2024-09-18")
        self.assertEqual(s["through"], result["data"]["end"])
        self.assertEqual(s["through"], "2024-10-04")
        self.assertEqual(s["gaps"], [dict(start="2024-09-21", end="2024-09-22"),
                                     dict(start="2024-09-28", end="2024-09-29")])
        self.assertEqual([p["count"] for p in s["periods"]], [3, 3, 1])
        self.assertEqual([p["afterLedger"]["count"] for p in s["periods"]], [2, 2, 1])
        self.assertEqual(s["afterLedger"], dict(
            count=5, clearedCount=1, clearedCents=5000, outstandingCount=3, outstandingCents=4000,
            voidCount=1, voidCents=200, earlyClearCount=1, earlyClearCents=5000,
            postdatedCount=1, ledgerOverlapCount=1))
        self.assertNotIn("Example Name", json.dumps(result))
        self.assertNotIn("09/24/2024", json.dumps(result))
        self.assertNotIn("afterLedger", result["data"])
        self.assertEqual(self.check(dict(status="verified", data=result["data"]))["status"], "verified")

    def test_ledger_catches_up_without_discarding_older_registers(self):
        previous = self.check()
        previous["series"]["periods"][0]["checkedAt"] = "2024-11-02T00:00:00+00:00"
        self.archive.write_text(self.items[2] + self.items[3] + "</html>")
        missing = self.check(previous)
        self.assertEqual((missing["status"], missing["reason"]), ("held", "missing_period"))
        self.assertEqual(missing["series"], previous["series"])
        self.ledger = self.new_ledger("2024-09-25")
        partial = self.check(previous)
        self.assertEqual(partial["status"], "verified")
        self.assertEqual(partial["series"]["periods"][0]["checkedAt"], "2024-11-02T00:00:00+00:00")
        self.assertEqual([p["afterLedger"]["count"] for p in partial["series"]["periods"]], [0, 1, 1])
        self.assertEqual(partial["series"]["gaps"], [dict(start="2024-09-28", end="2024-09-29")])
        self.ledger = self.new_ledger("2024-11-04")
        caught_up = self.check(partial)
        self.assertEqual(caught_up["status"], "verified")
        self.assertEqual(caught_up["series"]["afterLedger"], register.empty_subset())
        self.assertEqual(caught_up["series"]["gaps"], [])
        self.assertEqual(len(caught_up["series"]["periods"]), 3)
        self.ledger = self.new_ledger("2024-09-18")
        self.assertEqual(self.check(caught_up)["status"], "held")

    def test_missing_or_replaced_ledger_holds_full_snapshot(self):
        previous = self.check()
        (self.root / "carson.csv").write_text("date,paymentchecknumber\n2024-09-18,999\n")
        for status in ("verified", "held"):
            self.ledger["status"] = status
            held = self.check(previous)
            self.assertEqual((held["status"], held["reason"]), ("held", "ledger"))
            self.assertEqual(held["series"], previous["series"])

    def test_missing_attachment_or_changed_pdf_with_same_sums_holds(self):
        previous = self.check()
        url = next(x for x in self.files if "pdf/2/" in x)
        raw = self.files.pop(url)
        self.assertEqual(self.check(previous)["status"], "held")
        self.files[url] = raw + b"-replacement"
        self.pdf_text[self.files[url]] = self.pdf_text[raw]
        held = self.check(previous)
        self.assertEqual((held["status"], held["reason"]), ("held", "changed_register"))
        self.assertEqual(held["data"], previous["data"])
        self.assertEqual(held["series"], previous["series"])

    def test_check_number_reuse_is_ambiguous_even_with_leading_zeros(self):
        previous = self.check()
        key = b"%PDF-test-2"
        self.pdf_text[key] = self.pdf_text[key].replace(b"202 09/24", b"00102 09/24")
        self.assertEqual(self.check(previous)["reason"], "repeated_check")
        self.assertEqual(self.check()["status"], "held")

    def test_duplicate_agenda_rows_are_harmless_but_overlapping_periods_are_held(self):
        self.archive.write_text("".join(self.items.values()) + self.items[1] + "</html>")
        previous = self.check()
        self.assertEqual(len(previous["series"]["periods"]), 3)
        self.add(4, "2024-10-04", "2024-10-11", "2024-10-17", "10/11/2024", [
            "401 10/11/2024 PRINTED 000001 Example Name 25.00",
        ], "25.00", "0.00", "25.00")
        self.assertEqual(self.check()["status"], "held")
        held = self.check(previous)
        self.assertEqual((held["status"], held["reason"]), ("held", "overlapping_period"))
        self.assertEqual(held["series"], previous["series"])

    def test_another_register_preserves_each_distinct_gap(self):
        previous = self.check()
        self.add(4, "2024-10-07", "2024-10-11", "2024-10-17", "10/11/2024", [
            "401 10/11/2024 PRINTED 000001 Example Name 25.00",
        ], "25.00", "0.00", "25.00")
        updated = self.check(previous)
        self.assertEqual(updated["status"], "verified")
        self.assertEqual(updated["series"]["afterLedger"]["count"], 6)
        self.assertEqual(updated["series"]["gaps"], previous["series"]["gaps"] + [
            dict(start="2024-10-05", end="2024-10-06")])
        self.assertEqual(updated["data"]["end"], "2024-10-11")

    def test_ledger_only_refresh_never_rebases_unchecked_periods(self):
        output, report = self.root / "runtime.json", self.root / "report.json"
        old = dict(seed=digest(SEED), probes={}, washoe=self.ledger, carson=dict(self.ledger, register=self.check()))
        changed = self.new_ledger("2024-10-01")
        for next_ledger, status in [(self.ledger, "verified"), (changed, "held")]:
            output.write_text(json.dumps(old))
            with patch("sys.argv", ["refresh", "--only", "carson", "--output", str(output), "--report", str(report)]), \
                    patch("refresh.refresh", return_value=dict(next_ledger)), patch("builtins.print"):
                main()
            saved = json.loads(output.read_text())["carson"]["register"]
            self.assertEqual(saved, json.loads(report.read_text())["ledgers"]["carson"]["register"])
            self.assertEqual(saved["status"], status)
            self.assertEqual(saved["series"], old["carson"]["register"]["series"])

    def test_limits_and_partial_agendas_never_publish_a_shorter_series(self):
        previous = self.check()
        for limit in ("MAX_AGENDAS", "MAX_REGISTERS"):
            with patch.object(register, limit, 2):
                self.assertEqual(self.check(previous)["status"], "held")
        (self.root / "carson-agenda-2").write_text("Board of Supervisors October 3, 2024")
        held = self.check(previous)
        self.assertEqual((held["status"], held["reason"]), ("held", "agenda"))
        self.assertEqual(held["series"], previous["series"])

    def test_new_worker_rejects_replaced_reviewed_pdf(self):
        with patch.object(register, "REVIEWED_DIGESTS", {"2024-09-27": "a" * 64}):
            held = self.check(None)
            self.assertEqual((held["status"], held["reason"]), ("held", "changed_register"))
            self.assertIsNone(held["data"])


if __name__ == "__main__":
    unittest.main()
