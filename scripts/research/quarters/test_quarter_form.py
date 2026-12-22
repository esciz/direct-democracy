"""Synthetic Nevada reports. The fixtures contain no actual state data."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parent))
from quarter_form import parse_form, QuarterVersionMismatch


URL="https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn=Test%252bString%253d"
CONTROL="uid_mobjReportSummary_"
PERIOD=[12534,0,0,0,25,0,500,13059,104,25,8,137]
CUMULATIVE=[132534,0,0,0,25,0,500,133059,504,25,8,537]


def make_form(q=2,amended=True,office="State Assembly, District 23",district="AD 23"):
    def amount(v):
        return f"$ {v//100:,}.{v%100:02}"
    current=CUMULATIVE if q!=1 else PERIOD
    title=f"2025 Contributions &amp; Expenses Report #{q}"+(" (Amended)" if amended else "")
    period=["Jan 01, 2025 - Mar 31, 2025","Apr 01, 2025 - Jun 30, 2025",
            "Jul 01, 2025 - Sep 30, 2025","Oct 01, 2025 - Dec 31, 2025"][q-1]
    due=["April 15, 2025","July 15, 2025","October 15, 2025","January 15, 2026"][q-1]
    stamp=["Apr 15 2025","Jul <b>15</b> 2025","Oct 15 2025","Jan 15 2026"][q-1]
    flags="checked" if amended else ""
    start=f"""<!doctype html><html><head><title>{title} - Secretary of State of Nevada</title></head>
    <body><input type="hidden" value="excluded-secret-value">
    <script>let literal='<td id="{CONTROL}tdOfficeCell">Test</td>'</script>
    <table><tr><td><table>
    <tr><td>FILED</td></tr><tr><td>{stamp}</td></tr></table></td></tr>
    <tr><td id="{CONTROL}tdCandidateNameCell">Ada Example</td>
    <td id="{CONTROL}tdOfficeCell">{office}</td><td id="{CONTROL}tdDistrictCell">{district}</td></tr>
    <tr><td id="{CONTROL}tdAddressCell">excluded-mailing-text</td></tr>
    <tr><td><input type="checkbox" id="{CONTROL}chkCANDIDATE" checked="checked" />
    <input type="checkbox" id="{CONTROL}chkLEGALDEFENSE" />
    <input type="checkbox" id="{CONTROL}chkAMENDED" {flags} /></td></tr>
    <tr><td><input type="checkbox" disabled id="other"></td><td>Other Period: another year</td></tr>
    <tr><td><input type="checkbox" disabled checked id="chk123"></td>
    <td><strong><a href="ViewCCEReport.aspx?syn=Test%2BString%3D">Report #{q} - Due {due}</a></strong>
    <br />Period: {period}</td></tr>
    <tr><td colspan="2">CONTRIBUTIONS SUMMARY</td><td>This Period</td><td>Cumulative From Beginning</td></tr>"""
    for i,(value,ytd) in enumerate(zip(PERIOD,current),1):
        if i==9:
            start+='<tr><td colspan="4">EXPENSES SUMMARY</td></tr>'
        label={8:"Total Amount of All Contributions (Add Lines 1 through 7)",
               12:"Total Amount of All Expenses (Add Lines 9 through 11)"}.get(i,"Sample line")
        blank="" if i in (2,3) else "<td>&nbsp;</td>"
        start+=f"<tr><td>{i}. {label}</td>{blank}<td>{amount(value)}</td><td>{amount(ytd)}</td></tr>"
    return start+f"""<tr><td id="{CONTROL}trAffirmationsAndSignature">excluded-signature</td></tr>
    <tr><td><input type="checkbox" id="{CONTROL}chkOath" checked>excluded-payee</td></tr>
    </table></body></html>"""


class TestQuarterForm(unittest.TestCase):
    def invalid(self,raw,url=URL):
        with self.assertRaisesRegex(ValueError,"^invalid_quarter_form$"):
            parse_form(raw.encode(),url)

    def degrade(self,edits):
        for old,new in edits:
            with self.subTest(change=old):
                raw=make_form()
                self.assertIn(old,raw)
                self.invalid(raw.replace(old,new,1))

    def test_projection_and_quarters(self):
        for q in range(1,5):
            for flag in (True,False):
                record=parse_form(make_form(q,flag).encode(),URL)
                self.assertEqual(record["sourceUrl"],URL)
                self.assertEqual(record["candidate"],"Ada Example")
                self.assertEqual(record["quarter"],q)
                self.assertEqual(record["year"],2025)
                self.assertIs(record["amended"],flag)
                self.assertEqual(record["linesCents"],PERIOD)
                self.assertEqual(record["raisedYtdCents"],(PERIOD if q==1 else CUMULATIVE)[7])
                self.assertEqual(record["spentYtdCents"],(PERIOD if q==1 else CUMULATIVE)[11])
                self.assertEqual(set(record),set("candidate office district quarter year amended filedOn sourceUrl linesCents cumulativeCents quarterLinks raisedYtdCents spentYtdCents".split()))
                self.assertNotIn("excluded",str(record))

    def test_explicit_crosslinks(self):
        row='<tr><td><input type="checkbox" disabled></td><td><a href="ViewCCEReport.aspx?syn=ValidQ1String">Report #1 - Due April 15, 2025</a><br>Period: Jan 01, 2025 - Mar 31, 2025</td></tr>'
        def form(add):
            return make_form().replace('<tr><td colspan="2">CONTRIBUTIONS',add+'<tr><td colspan="2">CONTRIBUTIONS')
        out=parse_form(form(row).encode(),URL)
        self.assertEqual(out["cumulativeCents"],CUMULATIVE)
        prefix=URL.split("syn=")[0]+"syn="
        self.assertEqual(out["quarterLinks"],[prefix+"ValidQ1String",prefix+"Test%2BString%3D",None,None])
        self.invalid(form(row+row))
        self.invalid(form(row.replace("ValidQ1String","Test%2BString%3D")))
        self.invalid(form(row.replace("Mar 31","Mar 30")))
        with self.assertRaises(QuarterVersionMismatch) as caught:
            parse_form(form(row).replace("Test%2BString","NewVersion").encode(),URL)
        self.assertEqual(caught.exception.canonical_url,prefix+"NewVersion%3D")
        self.assertNotIn("NewVersion",str(caught.exception))

    def test_preserve_unknown_office(self):
        out=parse_form(make_form(office="Office Not Specified",district="&nbsp;").encode(),URL)
        self.assertEqual((out["office"],out["district"],out["filedOn"]),("Office Not Specified","","2025-07-15"))
        out=parse_form(make_form(office="Office Not Specified",district="District 1").encode(),URL)
        self.assertEqual(out["office"],"Office Not Specified")

    def test_identity(self):
        self.degrade([("AD 23","AD 22"),("AD 23","SD 23"),("AD 23","23 23"),
                      ('tdOfficeCell">State','unknown">State'),("tdDistrictCell","unknown"),
                      ("Ada Example",""),("Ada Example",'Duplicate</td><td id="x_mobjReportSummary_tdCandidateNameCell">Ada Example'),
                      ("chkCANDIDATE","chkPAC"),('chkLEGALDEFENSE" />','chkLEGALDEFENSE" checked />'),
                      ('chkAMENDED" checked','chkAMENDED"'),(" (Amended)",""),("Report #2","Report #1"),
                      ("ViewCCEReport.aspx","https://other.invalid/ViewCCEReport.aspx"),
                      ('id="other"','id="other" checked'),("disabled checked","disabled")])

    def test_money_and_layout(self):
        self.degrade([("This Period","Cumulative"),("$ 125.34","$ 125.35"),("$ 1,325.34","$ 1,325.35"),
                      ("$ 125.34","$ 125.340"),("$ 125.34","$12,5.34"),("$ 125.34",""),
                      ("1. Sample line","2. Sample line"),("9. Sample line","8. Sample line"),
                      ("8. Total","8. Other"),("12. Total","12. Other"),
                      ("EXPENSES SUMMARY","OTHER"),("trAffirmationsAndSignature","Other"),
                      ("</html>","")])

    def test_time(self):
        self.degrade([("Jul <b>15</b>","Jun 29"),("Jul <b>15</b>","Feb 29"),("Jun 30, 2025","Jun 29, 2025"),
                      ("Apr 01, 2025","Apr 02, 2025"),("Report #2 - Due","Report #1 - Due"),
                      ("FILED","PENDING"),("FILED","FILED</td></tr><tr><td>Jul 10 2025</td></tr><tr><td>FILED")])

    def test_non_state_and_untrusted_input(self):
        for url in [URL.replace("https:","http:"),URL.replace("nvsos.gov","nvsos.gov.other.invalid"),URL+"#other",URL+"&x=1"]:
            self.invalid(make_form(),url)
        self.invalid("Access denied")
        self.invalid("x"*(8*1024*1024+1))
        self.invalid(make_form().replace("CandidateName","Candidate\0Name"))


if __name__=="__main__":
    unittest.main()
