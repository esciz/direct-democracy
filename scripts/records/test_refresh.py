"""No network or private data required. Run with python3 -B scripts/records/test_refresh.py."""
import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from refresh import COLUMNS, SEED, cents, digest, filing_status, main, refresh, scan

seed = json.loads(SEED.read_bytes())
stamp = "2026-12-18T00:00:00+00:00"


class Tests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "ledger.csv"
        self.a = seed["trails"][0]["actions"][0]
        self.p = next(p for p in seed["payments"] if p["contract"] == "25300205")
        self.fixture = dict(trails=[dict(actions=[self.a])], invoices=[], grants=[],
                            followups=seed["followups"], payments=[self.p])
        self.washoe = [dict(r, supplier=self.a["supplier"]) for r in self.a["lines"]]
        self.city = [dict(r, vendor=self.p["vendor"].lstrip("0"), supplier=self.p["supplier"], employee="false",
                          entity="City", status="Paid", description=self.p["contract"], entry="D",
                          org=r["account"].split("-")[0], obj=r["account"].split("-")[1])
                     for r in self.p["evidence"]]

    def write(self, source, rows):
        columns = COLUMNS[source]
        with self.path.open("w", newline="") as stream:
            writer = csv.writer(stream)
            header = list(columns.values())
            header[0] = "   " + header[0]
            writer.writerow(header)
            for r in rows:
                writer.writerow([r.get(k, "") if k != "cents" else "%.2f" % (r[k] / 100) for k in columns])

    def run_scan(self, rows, source="washoe", prior=None):
        self.write(source, rows)
        return scan(source, self.path, self.fixture, prior or {}, stamp, 1)

    def test_county_scope_and_duplicate(self):
        baseline = self.run_scan(self.washoe)
        self.assertEqual(sum(map(len, baseline["added"].values())), 0)
        row = dict(self.washoe[0], doc="10012", cents=321)
        self.assertEqual(self.run_scan(self.washoe + [row, dict(row, account="other")])["added"][self.a["ref"]][0]["cents"], 321)
        for bad in [dict(row, cents=-1), dict(row, docType="KR"), dict(row, supplier="new name"),
                    dict(row, posted=self.a["day"]), self.washoe[0], dict(row, clearing="")]:
            with self.assertRaises(ValueError):
                self.run_scan(self.washoe + [bad])
        with self.assertRaises(ValueError):
            self.run_scan(self.washoe[:-1])
        with self.assertRaises(ValueError):
            self.run_scan(self.washoe, prior=dict(baseline, rows=300000))
        with self.assertRaises(ValueError):
            self.run_scan(self.washoe, prior=dict(baseline, latest="2027-01-01"))

    def test_city_identity_split_and_void(self):
        line = dict(self.city[0], id="new-line", doc="400", cents=6400)
        result = self.run_scan(self.city + [line], "carson")
        self.assertEqual(result["added"][self.p["project"]][0]["cents"], 6400)
        for bad in [dict(line, employee="true"), dict(line, status="Void"), dict(line, entry="C"),
                    dict(line, obj="unused"), dict(line, description="9" + self.p["contract"]), self.city[0]]:
            with self.assertRaises(ValueError):
                self.run_scan(self.city + [bad], "carson")
        with self.assertRaisesRegex(ValueError, "previous posting"):
            self.run_scan(self.city + [dict(line, doc="402")], "carson", result)
        with self.assertRaises(ValueError):
            self.run_scan([dict(self.city[0], invoice="changed")] + self.city[1:], "carson")

    def test_grants_never_join_on_amount_alone(self):
        gift = dict(year="2027", vendor="113442", supplier="Reno Toy Run", doc="1927038948",
                    posted="2026-12-10", cleared="2026-12-16", clearing="2027021990", docType="KR",
                    code="C100102", account="710400", cents=250000)
        links = self.run_scan(self.washoe + [gift])["grantLinks"]
        self.assertEqual([seed["followups"][int(i)]["title"] for i in links], ["Reno Toy Run"])
        for change in [dict(vendor="111"), dict(cents=499), dict(supplier="other"), dict(code="C100101"),
                       dict(cleared=""), dict(posted="2026-12-08")]:
            self.assertFalse(self.run_scan(self.washoe + [dict(gift, **change)])["grantLinks"])
        self.assertFalse(self.run_scan(self.washoe + [gift, dict(gift, doc="99")])["grantLinks"])
        self.assertFalse(self.run_scan(self.washoe + [gift, dict(gift, account="other")])["grantLinks"])

    def test_hold_corrupt_or_missing_source_and_preserve_check_time(self):
        self.write("carson", self.city)
        last = refresh("carson", self.path, self.fixture, {}, False, 1)
        self.assertEqual(last["status"], "replayed")
        for raw in ["<html>blocked</html>", "id,incomplete\n1\n", None]:
            if raw is None:
                self.path.unlink()
            else:
                self.path.write_text(raw)
            result = refresh("carson", self.path, self.fixture, last, False, 1)
            self.assertEqual(result["status"], "held")
            self.assertEqual(result["data"], last["data"])

    def test_bounded_retry_preserves_other_checks(self):
        output = self.path.with_suffix(".json")
        report = self.path.with_name("report.json")
        old = dict(seed=digest(SEED), probes=dict(attemptedAt=stamp),
                   washoe=dict(status="verified", data=dict(latest="2026-12-17", checkedAt=stamp)),
                   carson=dict(status="held", data=None))
        output.write_text(json.dumps(old))
        with patch("sys.argv", ["refresh", "--only", "carson", "--output", str(output), "--report", str(report)]), \
                patch("refresh.refresh", return_value=dict(status="held", data=None)) as call, \
                patch("refresh.monitors") as probes, patch("builtins.print"):
            main()
            self.assertEqual(call.call_count, 1)
            self.assertEqual(call.call_args.args[0], "carson")
            probes.assert_not_called()
        saved = json.loads(output.read_bytes())
        self.assertEqual(saved["washoe"], old["washoe"])
        self.assertEqual(saved["probes"], old["probes"])

    def test_state_indexes_and_cents(self):
        idx = seed["indexes"][0]
        body = "\n".join('<a href="' + u + '">Report</a>' for u in idx["forms"])
        self.assertEqual(filing_status(body, idx), "unchanged")
        self.assertEqual(filing_status("<html>verification</html>", idx), "unavailable")
        self.assertEqual(filing_status(body + " ViewCCEReport.aspx?syn=new", idx), "review")
        self.assertEqual(filing_status(body.splitlines()[0], idx), "review")
        self.assertEqual(cents("-100.41"), -10041)
        for text in ["1.005", "nan", "0x10", "1e8"]:
            with self.assertRaises(ValueError):
                cents(text)


if __name__ == "__main__":
    unittest.main()
