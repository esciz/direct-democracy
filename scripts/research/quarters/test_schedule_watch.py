"""No-network cloud schedule comparison and retry fixtures."""
from copy import deepcopy
from pathlib import Path
import json,sys,unittest
sys.path.insert(0,str(Path(__file__).resolve().parent))
import schedule_watch as w
from test_monitor import url


class ScheduleWatchTests(unittest.TestCase):
    def setUp(self):
        self.forms=[dict(candidate="Example",office="State Senate",district="4",quarter=i+1,
                 year=2026,amended=False,filedOn="2026-10-01",linesCents=[0]*12,
                 sourceUrl=url(c),ytd=[0,0]) for i,c in enumerate("ABC")]
        self.seed={"baseline":self.forms}
        self.rows=[["Monetary Contribution","2026-01-02",100]]*2
        self.ref=dict(version=1,verified="2026-12-20",forms={
            w.key(f["sourceUrl"]):w.fingerprint(f["sourceUrl"],self.rows) for f in self.forms})
        self.day="2026-12-23"

    def read(self,link):
        row=next(x for x in self.forms if x["sourceUrl"]==link)
        return dict(form=dict(row,raisedYtdCents=0,spentYtdCents=0),events=deepcopy(self.rows))

    def test_private_results_and_rotation(self):
        first=w.follow(self.seed,self.ref,None,self.day,fetch=self.read,limit=2)
        self.assertEqual(first["attempts"],{"agrees":2})
        self.assertNotRegex(json.dumps(first),r"Example|https|Contribution|2026-01-02")
        second=w.follow(self.seed,self.ref,first,"2026-12-24",fetch=self.read)
        self.assertEqual(second["attempts"],{"agrees":1})
        self.assertEqual(second["lastObserved"]["agrees"],3)
        self.assertFalse(w.follow(self.seed,self.ref,second,"2026-12-25",fetch=self.read)["attempts"])

    def test_signed_dates_duplicates(self):
        for change in [lambda v:v.pop(),lambda v:v[0].__setitem__(2,-100),
                       lambda v:v[0].__setitem__(1,"2026-02-01")]:
            def read(link):
                report=self.read(link)
                change(report["events"])
                return report
            self.assertEqual(w.follow(self.seed,self.ref,None,self.day,fetch=read)["attempts"],{"schedule_changed":3})
        self.assertNotEqual(w.fingerprint(url("A"),self.rows),w.fingerprint(url("B"),self.rows))

    def test_metadata_and_edition(self):
        def read(link):
            x=self.read(link)
            x["form"]["amended"]=True
            return x
        def changed(link):raise w.QuarterVersionMismatch(url("Z"))
        self.assertEqual(w.follow(self.seed,self.ref,None,self.day,fetch=read)["attempts"],{"form_changed":3})
        self.assertEqual(w.follow(self.seed,self.ref,None,self.day,fetch=changed)["attempts"],{"edition_changed":3})

    def test_blocked_is_not_a_pass(self):
        def blocked(link):raise OSError()
        first=w.follow(self.seed,self.ref,None,self.day,fetch=blocked)
        self.assertEqual(first["attempts"],{"unavailable":1})
        self.assertEqual(first["lastObserved"],{"unverified":3})
        ok=w.follow(self.seed,self.ref,None,self.day,fetch=self.read)
        next_run=w.follow(self.seed,self.ref,ok,"2027-01-22",fetch=blocked)
        self.assertEqual(next_run["attempts"],{"unavailable":1})
        self.assertEqual(next_run["lastObserved"]["agrees"],3)
        self.assertTrue(all(x["observed"]==self.day for x in next_run["history"].values()))

    def test_challenge_never_counts_as_a_live_success(self):
        def blocked(link):raise w.SourceChallenge()
        record=w.follow(self.seed,self.ref,None,self.day,fetch=blocked)
        self.assertEqual(record["attempts"],{"source_challenge":1})
        self.assertEqual(record["lastObserved"],{"unverified":3})

    def test_dated_comparison_requires_identical_release(self):
        root=w.digest(["nv-verified-release-v1","2026-12",self.ref["forms"]])
        self.assertEqual(w.replay_export(self.ref,"2026-12",root),{"matched":3,"release":"2026-12"})
        with self.assertRaises(ValueError):
            w.replay_export(self.ref,"2027-01",root)
        self.ref["forms"].popitem()
        with self.assertRaises(ValueError):
            w.replay_export(self.ref,"2026-12",root)

    def test_wrong_reference_fails_before_read(self):
        self.ref["forms"].popitem()
        with self.assertRaises(ValueError):
            w.follow(self.seed,self.ref,None,self.day,fetch=lambda url:self.fail("network"))


if __name__=="__main__":unittest.main()
