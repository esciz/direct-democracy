"""Offline quarter discovery tests. No account, donor data or networking."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import campaign_directory as directory

def anchor(url,label,day):
    stamp=f"<small>filed {day}</small>" if day else ""
    return f'<a class="chip" href="{url}" target="_blank" rel="noopener">{label}{stamp}</a>'


def page(area="legislature",year=2026):
    county=area=="county"
    title="Nevada County Races " if county else "Nevada Legislature Campaign Finance "
    caption="candidates in 2 county races" if county else "candidates on the ballot"
    ids=["A"*20+"%252b%2F%253d%3D","B"*22+"==","C"*22+"==","D"*22+"=="]
    chips=[anchor(directory.REPORT+ids[0],"Report 2",f"7/12/{year}"),
           anchor(directory.REPORT+ids[1],"Report 2 (amended)",f"9/4/{year}"),
           anchor(directory.REPORT+ids[2],"Report 4",f"1/14/{year+1}"),
           anchor(directory.REPORT+ids[3],"Report 2 (Amended)",f"10/3/{year}")]
    search=anchor(directory.SEARCH,"Search SOS for all filings","")
    cards=[]
    for n in (1,2):
        code=("WAS","CC")[n-1] if county else ("AD8","SD9")[n-1]
        office=("Washoe County Clerk · Democrat","Carson City Sheriff · Nonpartisan")[n-1] if county else (
            "Democrat · Assembly District 8","Republican · Senate District 9")[n-1]
        label="reps" if county else "actions"
        links="".join(chips[:3] if n==1 else chips[3:])+("" if county else search)
        cards.append(f'<details class="car"><summary><span class="pos">{n}</span><span class="num D">{code}</span>'
                     f'<span class="nm">Filer {n}</span><span class="meta">{office}</span></summary>'
                     f'<div class="{label}">{links}</div></details>')
    return (f'<html><title>{title}{year} sample</title><b>2</b><span>{caption}</span>'
            +''.join(cards)+f'<script>{cards[0]}</script></html>').encode()


class QuarterDiscovery(unittest.TestCase):
    def test_version_preservation(self):
        for area in ("county","legislature"):
            rows=directory.parse(area,page(area))
            self.assertEqual(len(rows),4)
            self.assertEqual(set(rows[0]),{"name","office","filedOn","year","area","amended","quarter","sourceUrl"})
            self.assertEqual([r["amended"] for r in rows],[False,True,False,True])
            self.assertEqual(rows[0]['office'],"Assembly District 8" if area=="legislature" else "Washoe County Clerk")
            self.assertEqual(rows[2]['year'],2026)
            self.assertEqual(rows[2]['filedOn'],'2027-01-14')
            self.assertEqual(directory.identifier(rows[0]['sourceUrl']),"A"*20+"+/==")
            self.assertEqual(directory.identifier(directory.REPORT+"A"*20+"+/=="),"A"*20+"+/==")

    def test_new_edition_and_late_amendment(self):
        self.assertEqual(directory.parse("county",page("county",2028))[2]["filedOn"],"2029-01-14")

    def test_truncated_or_changed(self):
        raw=page()
        for defect in (raw[:-8],raw.replace(b'2</b>',b'3</b>'),raw.replace(b"chip",b"v2",1),
                       raw.replace(b'Report 2',b'Report 5'),raw.replace(b'AD8',b'AD4'),
                       raw.replace(b'9/4/2026',b'2/5/2026'),raw.replace(b'9/4/2026',b'2/30/2026'),
                       raw.replace(b'<details class="car">',b'<details class="new">'),
                       raw.replace(b'Filer 1',b'Filer 2'),b'\xff',b''):
            with self.subTest(size=len(defect)), self.assertRaises(ValueError):
                directory.parse("legislature",defect)

    def test_bad_url_duplicate_alias(self):
        for defect in (page().replace(b"www.nvsos.gov",b"www.nvsos.gov.example"),
                       page().replace(b"www.nvsos.gov",b"www.nvsos.gov:8081"),
                       page().replace(b"%252b",b"%2520"),
                       page().replace(b"%252b",b"%25252b"),
                       page().replace(b"B"*22+b"==",b"A"*20+b"+/==")):
            with self.assertRaises(ValueError):
                directory.parse("legislature",defect)

    def test_county_coherence(self):
        for defect in (page('county').replace(b'WAS',b'CLK'),page('county').replace(b'Carson City',b'Clark County')):
            with self.assertRaises(ValueError):
                directory.parse("county",defect)

    def test_search_and_nonquarter_excluded(self):
        raw=page().replace(b'Report 2 (amended)',b'2025 Annual (amended)').replace(b'Report 2 (Amended)',b'Financial disclosure 2026')
        with self.assertRaises(ValueError): # Second profile would have no quarterly evidence.
            directory.parse("legislature",raw)
        self.assertEqual(len(directory.parse("legislature",page().replace(b'Report 2 (amended)',b'2025 Annual'))),3)

    def test_floor_and_cross_scope(self):
        with patch.object(directory,'fetch',side_effect=page),self.assertRaisesRegex(ValueError,'coverage_loss'):
            directory.discover()
        with patch.object(directory,'fetch',side_effect=lambda a:page(a,2028)),self.assertRaisesRegex(ValueError,'duplicate_across'):
            directory.discover()

    def test_transport(self):
        with patch.object(directory.subprocess,'run',side_effect=OSError("do not expose")):
            with self.assertRaisesRegex(ValueError,"^directory_unavailable$"):
                directory.discover()


if __name__=="__main__":
    unittest.main()
