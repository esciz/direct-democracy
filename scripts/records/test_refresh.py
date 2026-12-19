"""No network or private data required. Run with python3 -B scripts/records/test_refresh.py."""
import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import hashlib
from checkbook_totals import totals
from refresh import activity_checks
from carson_packets import tracked_minutes, check_final, minutes_links, approval_links, archive_rows, attachment, check_tables, DRAFTS, monitor
from refresh import monitors, district_minutes_status, secondary_filing_checks, recording_minutes, COLUMNS, SEED, cents, digest, filing_status, main, refresh, scan

seed = json.loads(SEED.read_bytes())
stamp = "2026-12-18T00:00:00+00:00"


class CheckbookTotalsTests(unittest.TestCase):
    city = dict(entity="City", accounttype="Expense", invoicestatus="Paid", entrytype="D",
                segment2="Parks", object="Repairs", actual="1.00")
    county = {"Acct Grp": "Expenses", "Department": "Roads", "Commitment Item Text": "Repairs",
              "Payment Budget": "1.00", "Clearing Date": "2026-06-30", "Clearing Doc": "123"}

    @staticmethod
    def months(end_year, column, template):
        return [{**template, column: f"{end_year - (month >= 7)}-{month:02d}-01"}
                for month in (7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6)]

    def annual(self, source, rows, latest="2026-07-01"):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "ledger.csv"
            with path.open("w", encoding="utf-8-sig", newline="") as stream:
                writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
                writer.writeheader()
                writer.writerows(rows)
            return totals(source, path, latest)

    def test_carson_paid_expenses_and_signed_credits_by_posting_date(self):
        rows = self.months(2025, "date", dict(self.city, actual="2.00"))
        rows += self.months(2026, "date", self.city)
        line = dict(self.city, date="2026-06-30T12:00:00")
        rows += [dict(line, date="2024-06-30", actual="99.00"),
                 dict(line, date="2025-06-30", actual="1.50"),
                 dict(line, date="2026-07-01", actual="99.00"),
                 dict(line, entrytype="C", actual="-2.05"),
                 dict(line, object="Supplies", actual="10.00"),
                 dict(line, segment2="Health", actual="0.05"),
                 dict(line, invoicestatus="Approved"), dict(line, invoicestatus="Void"),
                 dict(line, entity="School"), dict(line, accounttype="Revenue")]
        expected = dict(year=2026, rows=15, cents=2000, noClearance=None, groups=[
            dict(name="Parks", cents=1995, item="Supplies", itemCents=1000, prior=2550),
            dict(name="Health", cents=5, item="Repairs", itemCents=5, prior=None),
        ])
        for latest in ("2026-07-01", "2027-03-10"):
            with self.subTest(latest=latest):
                self.assertEqual(self.annual("carson", rows, latest), expected)

    def test_washoe_signed_expenses_and_missing_clearance(self):
        prior = {**self.county, "Payment Budget": "2.00", "Clearing Doc": ""}
        rows = self.months(2025, "Posting Date", prior) + self.months(2026, "Posting Date", self.county)
        line = {**self.county, "Posting Date": "2026-06-30", "Commitment Item Text": "Materials"}
        rows += [{**line, "Payment Budget": "-2.45", "Clearing Doc": " "},
                 {**line, "Payment Budget": "5.25", "Clearing Date": ""},
                 {**line, "Payment Budget": "1.25", "Clearing Date": "", "Clearing Doc": ""},
                 {**line, "Acct Grp": "Revenue", "Clearing Doc": ""},
                 {**line, "Posting Date": "2026-07-01", "Clearing Date": ""}]
        self.assertEqual(self.annual("washoe", rows), dict(
            year=2026, rows=15, cents=1605, noClearance=405,
            groups=[dict(name="Roads", cents=1605, item="Repairs", itemCents=1200, prior=2400)]))

    def test_incomplete_prior_hides_comparison_and_incomplete_current_fails(self):
        prior = self.months(2025, "date", self.city)
        current = self.months(2026, "date", self.city)
        result = self.annual("carson", prior[:-1] + current)
        self.assertIsNone(result["groups"][0]["prior"])
        current[-1]["invoicestatus"] = "Approved"
        with self.assertRaisesRegex(ValueError, "incomplete spending period"):
            self.annual("carson", prior + current)

    def test_reject_ambiguous_credit_signs_and_fractional_cents(self):
        rows = self.months(2026, "date", self.city)
        for entry, amount in [("C", "1.00"), ("D", "-1.00"), ("?", "1.00"), ("D", "1.001")]:
            with self.subTest(entry=entry, amount=amount), self.assertRaises(ValueError):
                self.annual("carson", rows + [dict(rows[0], entrytype=entry, actual=amount)])
        county = self.months(2026, "Posting Date", self.county)
        county[0]["Payment Budget"] = "NaN"
        with self.assertRaisesRegex(ValueError, "invalid checkbook amount"):
            self.annual("washoe", county)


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

    def test_recording_fallback(self):
        cell = '<div headers="Minutes Board-of-County-Commissioners-on-2026-12-08-10:00-AM">{}</div>'
        link = '<a href="MinutesViewer.php?view_id=6">Minutes</a>'
        self.assertFalse(recording_minutes(cell.format(""), "2026-12-08"))
        self.assertFalse(recording_minutes(cell.format(link), "2026-12-15"))
        self.assertFalse(recording_minutes(cell.replace("County", "Fire").format(link), "2026-12-08"))
        self.assertTrue(recording_minutes(cell.format(link), "2026-12-08"))

    def test_activity_changes_never_confirm_a_filing(self):
        profile = dict(id=42, profile="42-example", label="Example", office="Unknown",
                       contributions=2, expenses=1, receivedCents=10500, spentCents=9322)
        row = dict(id=42, slug="42-example", name="Example", office="Unknown",
                   contribution_count=2, expenditure_count=1, total_received=105, total_spent=93.22)

        def probe(*rows):
            raw = json.dumps(dict(total=len(rows), candidates=rows))
            return activity_checks(raw, [profile])["activity-42"]

        self.assertEqual(probe(row), "unchanged")
        for changes in (dict(id=43), dict(slug="new"), dict(office="Another"), dict(name="Other"),
                        dict(total_spent=93.21), dict(total_received=104.99),
                        dict(expenditure_count=0), dict(contribution_count=3)):
            self.assertEqual(probe(dict(row, **changes)), "review")
        self.assertEqual(probe(row, row), "review")
        for changes in (dict(total_spent=None), dict(total_spent=93.221), dict(expenditure_count=True)):
            self.assertEqual(probe(dict(row, **changes)), "unavailable")
        for raw in (b"blocked", b"{}", b'{"candidates":[],"total":9144}', b"null", b"[]"):
            self.assertEqual(activity_checks(raw, [profile]), {"activity-42": "unavailable"})

    def test_plateau_documents(self):
        baseline = b"%PDF-1.7 unchanged"
        expected = hashlib.sha256(baseline).hexdigest()
        inputs = {"documents": {key: {"url": key, "sha256": expected}
                                for key in ("agreement", "easement", "register")}}

        def fetched(url, path):
            if url == "agreement":
                path.write_bytes(baseline)
            elif url == "easement":
                path.write_bytes(b"%PDF-1.7 changed")
            else:
                raise OSError("unavailable")

        with patch("refresh.fetch", side_effect=fetched), patch("refresh.packet_monitor", return_value={}), \
                patch("refresh.json.loads", side_effect=[inputs, []]):
            checks = monitors(dict(trails=[], votes=[], reports=[], indexes=[]), self.path.parent)
        self.assertEqual([checks["carson-plateau-" + k] for k in inputs["documents"]],
                         ["unchanged", "review", "unavailable"])

    def test_packet_scope(self):
        d = json.loads(DRAFTS.read_bytes())[0]
        link = "https://d2kbkoa27fdvtw.cloudfront.net/carsoncity/" + "a" * 33 + ".html"
        html = 'Board of Supervisors December 17, 2026 Approval of Minutes 6.b November 19, 2026 ' + \
               '<a href="' + link + '">Click Here for Staff Report</a>'
        def parse(body):
            return list(approval_links(body, d["agendaDay"], d["body"]))
        self.assertEqual(parse(html), [("2026-11-19", "6.b", link)])
        self.assertEqual(parse(html.replace("Approval of Minutes", "Staff reports")), [])
        for bad in [html.replace("Board", "Planning"), html.replace("November", "December"),
                    html.replace(".cloudfront.net", ".example.org"), html.replace("December 17", "December 18")]:
            with self.assertRaises(ValueError):
                parse(bad)
        staff = 'Agenda Item No: 6.b Meeting Date: December 17, 2026 Agenda Title: November 19, 2026 ' + \
                '<a href="' + d["url"] + '">Draft</a>'
        self.assertEqual(attachment(staff, "6.b", d["agendaDay"], d["day"]), d["url"])
        for bad in [staff + staff, staff.replace("6.b", "6.a"), staff.replace("November 19", "November 13"),
                    staff.replace("carsoncity.granicus.com/", "example.org/")]:
            with self.assertRaises(ValueError):
                attachment(bad, "6.b", d["agendaDay"], d["day"])

    def test_packet_table(self):
        doc = json.loads(DRAFTS.read_bytes())[1]
        page = ("RESULT: APPROVED (4-0-0)\nMOVER: Supervisor Schuette\nSECONDER: Supervisor White\n"
                "AYES: Supervisors Giomi, Horton, Schuette, and White\nNAYS: None\nABSTENTIONS: None\nABSENT: Mayor Bagwell")
        check_tables(["", "", page], doc)
        for changed in [page + "\n" + page, page.replace("4-0", "3-1"), page.replace("Horton", "Other"),
                        page.replace("Mayor Bagwell", "None"), page.replace("White", "Other", 1)]:
            with self.assertRaises(ValueError):
                check_tables(["", "", changed], doc)

    def test_signed_copy_needs_matching_bytes_and_page(self):
        doc = json.loads(DRAFTS.read_bytes())[1]
        expected = doc["final"]
        link = '<a href="' + expected["source"].replace("&", "&amp;") + '">Minutes</a>'
        self.assertEqual(minutes_links(link, doc["clip"]), {expected["source"]})
        self.assertFalse(minutes_links(link, 2974))
        self.assertFalse(minutes_links(link.replace("carsoncity.granicus.com", "example.com"), doc["clip"]))
        self.path.write_bytes(b"test-only-pdf")
        with self.assertRaises(ValueError):
            check_final(self.path, doc)
        expected["sha256"] = hashlib.sha256(self.path.read_bytes()).hexdigest()
        page = ("CARSON CITY BOARD OF SUPERVISORS\nMinutes of the November 13, 2026 Special Meeting\nPage 3\n"
                "RESULT: APPROVED (4-0-0)\nMOVER: Supervisor Schuette\nSECONDER: Supervisor White\n"
                "AYES: Supervisors Giomi, Horton, Schuette, and White\nNAYS: None\nABSTENTIONS: None\n"
                "ABSENT: Mayor Bagwell\nThese minutes are so approved on this 17th day of December 2026.")
        with patch("carson_packets.extract", return_value=["body", "body", "", "RESULT: comment"]), \
                patch("carson_packets.scan_page", return_value=page) as scan:
            check_final(self.path, doc)
            scan.assert_called_once_with(self.path, 3)
            for bad in [page.replace("Page 3", "Page 4"), page.replace("Minutes of", "Draft Minutes of"),
                        page.replace("17th", "18th"), page.replace("White", "Other"), page.replace("4-0", "3-1")]:
                scan.return_value = bad
                with self.assertRaises(ValueError):
                    check_final(self.path, doc)

    def test_standalone_minutes_flag(self):
        row = ('<tr><td>Name, Board of Supervisors Date, Nov&nbsp;19, 2026</td>'
               '<td><a href="AgendaViewer.php?view_id=2&clip_id=2974">Agenda</a></td>'
               '<td><a href="MinutesViewer.php?view_id=2&clip_id=2974">Official minutes</a></td></tr>')
        self.assertEqual(archive_rows(row)[2974], ("2026-11-19", "Board of Supervisors", True))
        result = monitor(self.path.parent, lambda url, path: path.write_text(row))
        self.assertEqual(result["carson-2026-11-19"], "review")
        self.assertEqual(result["carson-2026-11-02"], "unavailable")
        self.assertEqual(result["carson-agendas"], "unavailable")
        result = monitor(self.path.parent, lambda url, path: path.write_text("<html>challenge</html>"))
        self.assertTrue(all(state == "unavailable" for state in result.values()))

    def test_district_minutes_require_correct_form_and_digest(self):
        self.assertEqual(district_minutes_status("Just a moment..."), "unavailable")
        self.assertEqual(district_minutes_status("Board of Trustees Regular Meeting - Dec 08 2026 Agenda"), "unavailable")
        self.assertEqual(district_minutes_status("Board of Trustees Regular Meeting - Dec 08 2026 Minutes changed"), "review")

    def test_joint_minutes_and_school_watch(self):
        joint = dict(clip=2882, body="Board of Supervisors and Redevelopment Authority",
                     day="2026-05-21", documents=[])
        key = "carson-watch-" + joint["day"]
        root = "https://carsoncity.granicus.com/"
        row = '<tr><td>Name, ' + joint["body"] + ' Date, May 21, 2026 - 08:19 AM</td>' \
              '<td><a href="AgendaViewer.php?view_id=2&amp;clip_id=2882">Agenda</a></td>{}</tr>'
        docs = [root + 'MinutesViewer.php?view_id=2&clip_id=2882&doc_id=' + char * 36 for char in 'ab']
        dropdown = ''.join('<option value="' + u + '">Minutes</option>' for u in docs)
        self.assertEqual(tracked_minutes(row.format(""), "", [joint])[key], "unchanged")
        joint["documents"] = docs[:1]
        self.assertEqual(tracked_minutes(row.format(dropdown), "", [joint])[key], "review")
        joint["documents"] = docs
        self.assertEqual(tracked_minutes(row.format(dropdown), "", [joint])[key], "unchanged")
        self.assertEqual(tracked_minutes(row.format(dropdown).replace("May 21", "May 22"), "", [joint])[key], "review")
        school = dict(clip=2982, body="Carson City School Board", day="2026-12-08", documents=[])
        folder = '<tr data-id="verified" data-selectable><strong>2026-12-08 Approved Meeting Minutes.pdf</strong></tr>'
        self.assertEqual(tracked_minutes("", folder, [school])["carson-watch-2026-12-08"], "review")
        self.assertEqual(tracked_minutes("", "", [school])["carson-watch-2026-12-08"], "unavailable")

    def test_link_comparison_keeps_state_health_separate(self):
        base = "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn="
        report = dict(candidate="Example", period="Apr to Jun 2026 (Report 2)", filed="7/15/2026",
                      url=base + "A%2BB", amended=True)
        def entry(code, label="Report 2", filed="7/15/2026"):
            return f'<a href="{base}{code}">{label}<small>filed {filed}</small></a>'
        form = entry("A%252BB", "Report 2 (Amended)")
        def probe(links, indexes=()):
            card = '<div class="reps">' + links + '</div>'
            return secondary_filing_checks(card, [report], indexes)["secondary-0"]
        self.assertEqual(probe("challenge"), "unavailable")
        self.assertEqual(probe(form.replace("www.nvsos.gov", "example.org")), "unavailable")
        self.assertEqual(probe(entry("wrong")), "unavailable")
        self.assertEqual(probe(form + entry("X", "Financial disclosure 2026")), "matched")
        self.assertEqual(probe(form + entry("old")), "review")
        self.assertEqual(probe(form + entry("old"), [{"forms": [report["url"], base + "old"]}]), "matched")
        self.assertEqual(probe(form + entry("new", "Report 4", "1/15/2027")), "review")
        self.assertEqual(probe(form.replace("Report 2", "Report 1")), "review")
        self.assertEqual(probe(form + entry("new", "Report 2 (Amended)", "9/15/2026")), "review")

    def test_state_indexes_and_cents(self):
        idx = seed["indexes"][0]
        body = "\n".join('<a href="' + u + '">Report</a>' for u in idx["forms"])
        self.assertEqual(filing_status(body, idx), "unchanged")
        self.assertEqual(filing_status("<html>verification</html>", idx), "unavailable")
        self.assertEqual(filing_status(body + " ViewCCEReport.aspx?syn=new", idx), "review")
        self.assertEqual(filing_status(body.splitlines()[0], idx), "review")
        def row(kind, year):
            return f'<tr><td>{kind}</td><td>{year}</td><td><a href="ViewCCEReport.aspx?syn=other">View</a></td></tr>'
        self.assertEqual(filing_status(body + row("2026 Candidate Financial Disclosure", 2026), idx), "unchanged")
        self.assertEqual(filing_status(body + row("CE Report 2", 2024), idx), "unchanged")
        self.assertEqual(filing_status(body + row("CE Report 3", 2026), idx), "review")
        self.assertEqual(filing_status(body + row("2027 Annual CE Filing", 2026), idx), "review")
        self.assertEqual(filing_status(body + row("Unfamiliar form", 2026), idx), "review")
        self.assertEqual(cents("-100.41"), -10041)
        for text in ["1.005", "nan", "0x10", "1e8"]:
            with self.assertRaises(ValueError):
                cents(text)


def load_tests(loader, tests, pattern):
    # The scheduled collection already runs this file before it touches any ledgers.
    import test_timeline_discovery
    import test_timeline_queue
    tests.addTests(loader.loadTestsFromModule(test_timeline_discovery))
    tests.addTests(loader.loadTestsFromModule(test_timeline_queue))
    return tests


if __name__ == "__main__":
    unittest.main()
