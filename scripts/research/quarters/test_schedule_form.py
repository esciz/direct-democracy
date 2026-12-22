"""Synthetic schedules only, with no accounts, browser, or state archive required."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_quarter_form as fixture
from quarter_form import QuarterVersionMismatch, parse_form
from schedule_form import parse_schedules


COLUMNS = {
    "Contributions": ["Party", "DATE OF CONTRIBUTION", "AMOUNT OF CONTRIBUTION", "", "", ""],
    "Commitments": ["Party", "DATE OF COMMITMENT", "AMOUNT OF COMMITMENT"],
    "InKindContributions": ["Party", "DATE OF IN KIND CONTRIBUTION", "Detail",
                            "VALUE OR COST OF IN KIND CONTRIBUTION", "", "", ""],
    "InKindCommitments": ["Party", "DATE OF IN KIND WRITTEN COMMITMENT",
                          "VALUE OF IN KIND WRITTEN COMMITMENT"],
    "Expenses": ["Party", "Detail", "DATE OF EXPENSE", "AMOUNT OF EXPENSE"],
    "InKindExpenses": ["Party", "Detail", "DATE OF IN KIND EXPENSE", "VALUE OR COST OF IN KIND EXPENSE"],
}
PERIOD = [12534, 0, 0, 105, 25, 22, 500, 13186, 104, 25, 8, 137]


def table(name, body, prefix="ctl04"):
    heading = COLUMNS[name]
    def row(cls, cells):
        return f'<tr class="{cls}">' + "".join(f"<td>{c}</td>" for c in cells) + "</tr>"
    tid = f'{prefix}_mobj{name}_dg{name.removeprefix("InKind")}'
    return (f'<table id="{tid}"><tbody>' + row("CHeader",heading) +
            "".join(row("CUserData", cells) for cells in body) +
            row("CUserData", ["&nbsp;"]*len(heading)) + "</tbody></table>")


def nested(*values):
    return "<table><tbody>"+"".join(f"<tr><td>{v}</td></tr>" for v in values)+"</tbody></table>"


def build(q=2, redacted=False, small=False, empty=False, lines=PERIOD):
    day = f"{q*3:02}/11/2025"
    party = "" if redacted else "excluded@example.invalid"
    detail = "" if redacted else "excluded description"
    rows = {
        "Contributions": [[party,nested(day,day,day),nested("$ 65.17","$ 65.17","$-5.00"),"","",""]],
        "Commitments": [[party,day,"$1.05"]],
        "InKindContributions": [[party,day,detail,"$0.25","","",""]],
        "InKindCommitments": [[party,day,"$0.22"]],
        "Expenses": [[party,nested(detail,detail) if detail else "",
                      nested(day,day),nested("$0.04","$1.00")]],
        "InKindExpenses": [[party,detail,day,"$0.25"]],
    }
    if small:
        rows["Contributions"].append([party,day,"$5.00","","",""])
        rows["Expenses"].append([party,detail,day,"$0.08"])
    parts = "".join(table(k, [] if empty else v, "view" if redacted else "ctl04")
                    for k,v in rows.items())
    if empty:
        lines = [0]*12
    with patch.object(fixture,"PERIOD",lines), patch.object(fixture,"CUMULATIVE",lines):
        return fixture.make_form(q).replace("</body>",parts+"</body>")


class ScheduleTests(unittest.TestCase):
    def parse(self, html):
        return parse_schedules(html.encode(), fixture.URL)

    def reject(self, html):
        with self.assertRaisesRegex(ValueError,"^invalid_schedule$"):
            self.parse(html)

    def test_all_quarters_and_redacted_projection(self):
        for q in range(1,5):
            day = f"2025-{3*q:02}-11"
            html = build(q)
            result = self.parse(html)
            self.assertEqual(set(result), {"form", "events"})
            self.assertEqual(result["form"], parse_form(html.encode(),fixture.URL))
            self.assertEqual(result["events"], sorted([
                ["Monetary Contribution",day,6517],["Monetary Contribution",day,6517],
                ["Monetary Contribution",day,-500],["Written Commitment",day,105],
                ["In Kind Contribution",day,25],["In Kind Written Commitment",day,22],
                ["Monetary Expense",day,4],["Monetary Expense",day,100],["In Kind Expense",day,25],
            ]))
            self.assertNotIn("excluded",json.dumps(result))
            self.assertEqual(self.parse(build(q,redacted=True)),result)
            self.assertEqual(self.parse(html.replace("$-5.00","-$5.00")),result)

    def test_small_lines_reconcile_once(self):
        html = build(small=True)
        result = self.parse(html)
        self.assertEqual(len(result["events"]),11)
        self.assertIn(["Monetary Expense","2025-06-11",8],result["events"])
        self.assertIn(["Monetary Contribution","2025-06-11",500],result["events"])
        self.reject(html.replace("$5.00</td><td>", "$5.01</td><td>"))
        self.reject(html.replace("$0.08</td></tr>", "$0.09</td></tr>"))

    def test_empty_grids_and_summary_integrity(self):
        html = build(empty=True)
        self.assertEqual(self.parse(html)["events"],[])
        self.reject(html.replace(
            '<tr class="CUserData"><td>&nbsp;', '<tr class="CUserData"><td>excluded',1))
        self.reject(build(lines=[12534,5,0,105,25,22,500,13191,104,25,8,137]))
        self.reject(build(lines=[12534,0,0,105,24,23,500,13186,104,25,8,137]))

    def test_rejects_shape_and_content_drift(self):
        html = build()
        changes = [
            ("DATE OF IN KIND WRITTEN COMMITMENT","DATE OF COMMITMENT"),
            ("AMOUNT OF EXPENSE","AMOUNT OF CONTRIBUTION"),
            ("_mobjCommitments_dgCommitments","_mobjCommitments_dgExpenses"),
            ("_mobjContributions_dgContributions","_mobjAllocations_dgAllocations"),
            ('class="CHeader"','class="CUserData"'),
            ('class="CUserData"','class="unknown"'),
            ('<td>Party</td>','<td colspan="2">Party</td>'),
            ('<td>Party</td>',''),
            (nested("$ 65.17","$ 65.17","$-5.00"),nested("$ 65.17","$60.17")),
            (nested("$0.04","$1.00"),nested("$0.04","$1.00")+nested("$0.00")),
            (nested("$0.04","$1.00"),"$1.04"+nested("$0.04","$1.00")),
            (nested("$0.04","$1.00"),nested("$0.04",nested("$1.00"))),
            ("$-5.00","$-5.001"), ("$-5.00","$-5,0.00"), ("$-5.00","-$$5.00"),
            ("$-5.00","-$-5.00"), ("$-5.00","excluded@example.invalid"),
            ("06/11/2025","07/01/2025"), ("06/11/2025","06/31/2025"),
            ("06/11/2025","06/11/2024"), ("06/11/2025",""),
            ("</tbody></table>","</tbody>"),
        ]
        for old,new in changes:
            with self.subTest(change=old):
                self.assertIn(old,html)
                self.reject(html.replace(old,new,1))

    def test_incomplete_or_duplicated_inventory(self):
        html=build(empty=True)
        grid=table("Expenses",[])
        self.assertIn(grid,html)
        self.reject(html.replace(grid,""))
        self.reject(html.replace(grid,grid+grid))
        self.reject(html.replace(grid,grid.split('<tr class="CUserData">')[0]+"</tbody></table>"))
        self.reject(fixture.make_form())

    def test_version_guard_precedes_schedules(self):
        with self.assertRaises(QuarterVersionMismatch):
            self.parse(build().replace("Test%2BString","WrongVersion"))
        with self.assertRaisesRegex(ValueError,"^invalid_quarter_form$"):
            self.parse(build().replace("AD 23","AD 30"))


if __name__ == "__main__":
    unittest.main()
