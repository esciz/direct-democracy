"""Offline fixtures for Nevada's fixed-width dump and named CSV alternative."""
import csv
import hashlib
import io
import json
from pathlib import Path
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import warnings
import zipfile

import aurora_bulk as bulk

# Independent layout fixtures, in the column order published by IRW.
WIDTHS = {
    "Cnddt": [10, 25, 25, 60, 60, 50, 50, 25, 2, 9],
    "Grp": [10, 120, 100, 35, 1, 30],
    "Rpr": [10, 10, 10, 120, 4, 10, 10, 1, 1],
    "Cntrbt": [10, 10, 10, 10, 10, 21, 30, 10],
    "Expn": [10, 10, 10, 10, 10, 21, 30, 10],
}
CSV = {
    "Cnddt": ("Candidates", "CandidateID,First Name,Last Name,Party,Office,Jurisdiction,Mailing Address,Mailing City,Mailing State,Mailing Zip"),
    "Grp": ("Groups", "GroupID,Group Name,Group Type,Contact Name,Active,City"),
    "Rpr": ("Reports", "ReportID,CandidateID,GroupID,Report Name,Election Cycle,Filing Due Date,Filed Date,Amended,Superseded"),
    "Cntrbt": ("Contributions", "ContributionID,ReportID,CandidateID,GroupID,Contribution Date,Contribution Amount,Contribution Type,ContributorID"),
    "Expn": ("Expenditures", "Expenditure_ID,ReportID,CandidateID,GroupID,Expenditure Date,Expenditure Amount,Expenditure Type,Payee ID"),
}
URL = "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn=ExampleIdentity%253D%253D"
OFFICE = "State Assembly, District 5"


class BulkTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.archive, self.forms = self.root / "dump.zip", self.root / "forms.json"
        self.form = dict(candidate="Ada Example", office=OFFICE, district="5", quarter=1, amended=True,
                         filedOn="2026-04-15", sourceUrl=URL, linesCents=[12567, 0, 0, 0, 0, 0, 0, 12567, 3500, 0, 0, 3500])
        self.save_forms([self.form])
        self.tables = {
            "Cnddt": [["44", "Ada", "Example", "Test", OFFICE, "NV SOS", "Private field", "", "", ""]],
            "Grp": [["44", "Example Group", "PAC", "Private contact", "T", ""]],
            "Rpr": [
                ["71", "44", "", "CE Report 1", "2026", "04/15/2026", "04/15/2026", "T", "F"],
                ["72", "44", "", "CE Report 1", "2026", "04/15/2026", "04/14/2026", "F", "T"],
                ["73", "", "44", "CE Report 1", "2026", "04/15/2026", "04/15/2026", "T", "F"],
            ],
            "Cntrbt": [
                ["801", "71", "44", "", "03/31/2026", "125.6700", "Monetary Contribution", "234567"],
                ["802", "72", "44", "", "03/31/2026", "10", "Monetary Contribution", "234567"],
                ["803", "73", "", "44", "03/31/2026", "80", "Monetary Contribution", "234567"],
            ],
            "Expn": [["901", "71", "44", "", "01/01/2026", "35.00", "Monetary Expense", "234567"]],
        }

    def save_forms(self, forms):
        self.forms.write_text(json.dumps(dict(year=2026, observedOn="2026-12-20", reports=forms)))

    def fixed(self):
        files = {}
        for code, rows in self.tables.items():
            files[code] = "".join("".join(s.ljust(w) for s, w in zip(row, WIDTHS[code])) + "\r\n" for row in rows).encode()
        files["Cntrbtrs-"] = b"Excluded contributor data"
        return {f"CampaignFinance.{k}.43993.102721094009.txt": v for k, v in files.items()}

    def csv_files(self):
        result = {"Contacts.csv": b"Excluded contributor data"}
        for code, (name, labels) in CSV.items():
            stream = io.StringIO()
            writer = csv.writer(stream)
            writer.writerow(labels.split(",")[::-1])
            for row in self.tables[code]:
                writer.writerow(row[::-1])
            result[name + ".csv"] = stream.getvalue().encode("utf-8-sig")
        return result

    def write(self, files=None):
        with zipfile.ZipFile(self.archive, "w", compression=zipfile.ZIP_DEFLATED) as z:
            for name, raw in (files or self.fixed()).items():
                z.writestr(name, raw)

    def check(self):
        return bulk.check(self.archive, 2026, self.forms)

    def result(self, files=None):
        self.write(files)
        return self.check()["results"][URL]["status"]

    def test_formats_and_projection(self):
        for fmt, files in (("fixed", self.fixed()), ("csv", self.csv_files())):
            with self.subTest(fmt=fmt):
                self.write(files)
                opened = []
                original = zipfile.ZipFile.open

                def track(archive, info, *args, **kwargs):
                    opened.append(info.filename)
                    return original(archive, info, *args, **kwargs)

                with patch.object(zipfile.ZipFile, "open", track):
                    audit = self.check()
                self.assertEqual(len(opened), 5)
                self.assertFalse(any("Cntrbtrs" in name or "Contacts" in name for name in opened))
                self.assertEqual(audit["format"], fmt)
                self.assertEqual(audit["archiveSha256"], hashlib.sha256(self.archive.read_bytes()).hexdigest())
                self.assertEqual(audit["formsSha256"], hashlib.sha256(self.forms.read_bytes()).hexdigest())
                self.assertEqual(audit["summary"], dict(checked=1, balanced=1, different=0, ambiguous=0, unmatched=0))
                self.assertEqual(audit["rows"], dict(candidates=1, groups=1, reports=3, contributions=3, expenses=1))
                self.assertEqual(audit["results"], {URL: {"status": "balanced"}})
                public = {k: v for k, v in audit.items() if not k.endswith("Sha256")}
                self.assertNotRegex(json.dumps(public), r"Ada|Private|Example Group|Assembly|12567|234567|Excluded")

    def test_no_link_from_similar_names_office_dates_version_or_groups(self):
        for field, value in (("candidate", "Ada A. Example"), ("office", "State Assembly, District 6"),
                             ("filedOn", "2026-04-14"), ("amended", False)):
            self.save_forms([{**self.form, field: value, "district": "6" if field == "office" else "5"}])
            self.assertEqual(self.result(), "unmatched")
        self.save_forms([self.form])
        for i, value in [(3, "CE Report 1 Legal Defense"), (3, "CE Report 2"), (4, "2025"), (8, "T")]:
            row = self.tables["Rpr"][0]
            old, row[i] = row[i], value
            self.assertEqual(self.result(), "unmatched")
            row[i] = old

    def test_csv_explicit_candidate_activity(self):
        for active, status in (("F", "unmatched"), ("T", "balanced")):
            files = self.csv_files()
            header, row = files["Candidates.csv"].splitlines()
            files["Candidates.csv"] = header + b",Active\r\n" + row + b"," + active.encode() + b"\r\n"
            self.assertEqual(self.result(files), status)

    def test_ambiguous_candidates_and_versions(self):
        self.tables["Cnddt"].append(["45", *self.tables["Cnddt"][0][1:]])
        self.assertEqual(self.result(), "ambiguous")
        self.tables["Cnddt"].pop()
        self.tables["Rpr"][1][-1] = "F"
        self.assertEqual(self.result(), "ambiguous")

    def test_changed_or_out_of_period_items_only_flag_differences(self):
        self.tables["Cntrbt"].append(["805", "71", "44", "", "03/01/2026", "0.01", "In Kind Contribution", "234567"])
        self.assertEqual(self.result(), "different")
        self.tables["Cntrbt"].pop()
        self.tables["Expn"][0][4] = "04/01/2026"
        self.assertEqual(self.result(), "different")

    def test_csv_current_due_dates_and_amendment_labels(self):
        row = self.tables["Rpr"][0]
        row[3], row[5] = "CE Report 1 (Amended)", "4/5/2026"
        self.assertEqual(self.result(self.csv_files()), "balanced")
        row[3] = "CE Report 1 (Amended, Legal Defense Fund)"
        self.assertEqual(self.result(self.csv_files()), "unmatched")
        row[3], row[7] = "CE Report 1 (Amended)", "F"
        with self.assertRaises(ValueError):
            self.result(self.csv_files())

    def test_never_round_subcent_items_or_discard_unrelated_syntax_errors(self):
        # A transaction on a different report never enters the comparison.
        self.tables["Cntrbt"][1][5] = "12.1234"
        self.assertEqual(self.result(self.csv_files()), "balanced")
        for value in ("1e2", "12.12345", "999999999999999.00"):
            self.tables["Cntrbt"][1][5] = value
            with self.assertRaises(ValueError):
                self.result(self.csv_files())
        self.tables["Cntrbt"][1][5] = "12.1234"
        self.tables["Cntrbt"][0][5] = "125.6701"
        with self.assertRaises(ValueError):
            self.result(self.csv_files())

    def test_inconsistent_or_duplicate_rows(self):
        for table, index, value in [
            ("Rpr", 5, "04/31/2026"), ("Rpr", 6, "00/00/0000"), ("Rpr", 7, "?"),
            ("Expn", 4, "02/29/2026"), ("Expn", 5, "1.1001"), ("Expn", 5, "1e3"),
            ("Expn", 5, "999999999999999.00"), ("Expn", 6, "Unrecognized"),
            ("Cntrbt", 1, "73"), ("Cntrbt", 1, "999"), ("Cntrbt", 3, "44"), ("Cnddt", 0, "45"),
        ]:
            row = self.tables[table][0]
            old, row[index] = row[index], value
            with self.subTest(table=table, value=value), self.assertRaises(ValueError):
                self.result()
            row[index] = old
        for key, rows in self.tables.items():
            rows.append(rows[0])
            with self.subTest(table=key), self.assertRaises(ValueError):
                self.result()
            rows.pop()

    def test_bad_observations(self):
        other = {**self.form, "sourceUrl": URL.replace("%253D", "%3D"), "candidate": "Other"}
        for data in ([self.form, other], [{**self.form, "sourceUrl": "https://example.org/private"}],
                     [{**self.form, "district": "SD 5"}], [{**self.form, "district": "6"}],
                     [{**self.form, "linesCents": [1] * 12}], [{**self.form, "quarter": 2}]):
            self.save_forms(data)
            with self.assertRaises(ValueError):
                self.result()

    def test_bad_layouts_and_limits(self):
        files = self.csv_files()
        for header in (b"NovelField", b"GroupID", b""):
            with self.assertRaises(ValueError):
                self.result({**files, "Reports.csv": files["Reports.csv"].replace(b"Filed Date", header)})
        with self.assertRaises(ValueError):
            self.result({**files, "Groups.csv": files["Groups.csv"] + b"a" * 8193})
        fixed = self.fixed()
        first = next(iter(fixed))
        for data in (b"", fixed[first][:-3], fixed[first][:-2] + b"new\r\n"):
            with self.assertRaises(ValueError):
                self.result({**fixed, first: data})
        for var in ("MAX_ARCHIVE", "MAX_EXPANDED"):
            with patch.object(bulk, var, 2), self.assertRaises(ValueError):
                self.result()
        with patch.dict(bulk.MAX_ROWS, {"contributions": 2}), self.assertRaises(ValueError):
            self.result()

    def test_invalid_members_and_truncated_zip(self):
        for label in ("../Candidates.csv", "/Candidates.csv", "C:\\Candidates.csv", "New.csv"):
            files = self.csv_files()
            files[label] = files.pop("Candidates.csv")
            with self.assertRaises(ValueError):
                self.result(files)
        files = self.csv_files()
        symbolic = zipfile.ZipInfo("Candidates.csv")
        symbolic.external_attr = (stat.S_IFLNK | 0o777) << 16
        files[symbolic] = files.pop("Candidates.csv")
        with self.assertRaises(ValueError):
            self.result(files)
        self.write()
        self.archive.write_bytes(self.archive.read_bytes()[:-1])
        with self.assertRaises(ValueError):
            self.check()
        self.write()
        with warnings.catch_warnings(), zipfile.ZipFile(self.archive, "a") as z:
            warnings.simplefilter("ignore", UserWarning)
            z.writestr(z.namelist()[0], b"duplicate")
        with self.assertRaises(ValueError):
            self.check()

    def test_cli_writes_private_result_and_leaves_it_on_failure(self):
        self.write()
        output = self.root / "private.json"
        args = [sys.executable, "-B", str(Path(bulk.__file__)), str(self.archive), "--year=2026",
                "--forms", str(self.forms), "--output", str(output)]
        ok = subprocess.run(args, capture_output=True, check=True)
        self.assertFalse(ok.stdout or ok.stderr)
        self.assertEqual(json.loads(output.read_bytes()), self.check())
        self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o600)
        previous = output.read_bytes()
        self.tables["Expn"][0][4] = "Private"
        self.write()
        failed = subprocess.run(args, capture_output=True)
        self.assertEqual(failed.returncode, 1)
        self.assertFalse(failed.stdout)
        self.assertNotIn(b"Private", failed.stderr)
        self.assertNotIn(str(self.root).encode(), failed.stderr)
        self.assertEqual(output.read_bytes(), previous)


if __name__ == "__main__":
    unittest.main()
