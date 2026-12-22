"""Synthetic fixtures. No live checks, accounts or archive access."""
from copy import deepcopy
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import monitor as m


def url(letter):
    return m.directory.REPORT + letter*22 + "%253d%253d"


def lines(n):
    return [n]+[0]*6+[n]+[0]*4


def form(q, label, n, total, stamp, amended=False):
    return dict(candidate="One Example",office=label,district="5",year=2026,quarter=q,
                amended=amended,filedOn=stamp,sourceUrl=url("AB"[q-1]),
                linesCents=lines(n),cumulativeCents=lines(total),
                quarterLinks=[url("A"),url("B"),None,None])


def seed():
    a=form(1,"Office Not Specified",112,112,"2026-04-15")
    b=form(2,"Test District 5",210,322,"2026-07-15")
    office=dict(office=b["office"], candidate=a["candidate"], profile="synthetic",
                urls=[url("A")], disclosure=None, source=next(iter(m.BALLOTS)), locator="Test")
    row=dict(sourceUrl=url("B"),name=b["candidate"],year=2026,quarter=2,
             office=b["office"],filedOn=b["filedOn"],amended=False)
    return dict(version=1,forms=[a,b],baseline=[dict(b,ytd=[322,0])],
                inventory=[row],disclosures=[dict(url=url("Z"))],
                checkedOn="2026-12-22",offices=[office])


class TestMonitor(unittest.TestCase):
    def setUp(self):
        self.seed=seed()
        self.day="2026-12-22"
        self.snapshot={"updates":[]}
        self.work,self.batch,_=m.queue(self.seed,self.snapshot,{},self.day)
        for name in ("read_public",):
            guard=patch.object(m,name,side_effect=AssertionError("unexpected external source"))
            guard.start()
            self.addCleanup(guard.stop)

    def test_linkage_does_not_assign_an_office(self):
        r=m.replay(self.seed)
        self.assertEqual(r["arithmetic"],{"agreement":1})
        self.assertEqual(r["offices"][0]["asFiled"],"Office Not Specified")
        self.assertIs(r["offices"][0]["includeInRace"],False)
        self.seed["offices"][0]["office"]="Test District 6"
        with self.assertRaises(ValueError):m.replay(self.seed)

    def test_disconnected_form_is_held(self):
        self.seed["forms"][1]["quarterLinks"][0]=url("C")
        with self.assertRaises(ValueError):m.replay(self.seed)

    def test_later_amendment_remains_flagged(self):
        a,b=self.seed["forms"]
        a["office"]=b["office"]
        self.seed["offices"]=[]
        old=dict(a,sourceUrl=url("Y"))
        a.update(amended=True,filedOn="2026-07-19",linesCents=lines(100),cumulativeCents=lines(100))
        self.seed["forms"].append(old)
        case,=m.replay(self.seed)["exceptions"]
        self.assertEqual((case["action"],case["status"],case["delta"]),("flag_only","late_amendment",[12,0]))

    def test_coverage_loss_never_discards_previous(self):
        prior=deepcopy(self.seed)
        prior["inventory"].append(dict(prior["inventory"][0],sourceUrl=url("C")))
        prior["inventoryAsOf"]="2026-12-21"
        def fetch(items):
            items.extend(self.seed["disclosures"])
            return self.seed["inventory"]
        with patch.object(m.directory,"discover",side_effect=fetch):
            result=m.scan(self.seed,prior)
        self.assertEqual(result["status"],"coverage_loss")
        self.assertEqual(len(result["inventory"]),2)
        self.assertEqual(result["asOf"],prior["inventoryAsOf"])
        self.assertEqual(result["updates"][0]["reason"],"removed")

    def test_unavailable_directory_and_all_forms_retained(self):
        with patch.object(m.directory,"discover",side_effect=ValueError):
            x=m.scan(self.seed,None)
        self.assertEqual(x["status"],"unavailable")
        self.assertEqual(x["inventory"],self.seed["inventory"])

    def test_amendment_priority_and_rotation(self):
        self.snapshot["updates"]=[dict(reason="added",row=dict(self.seed["inventory"][0],
              sourceUrl=url(c),amended=True)) for c in "CDEF"]
        history,batch,n=m.queue(self.seed,self.snapshot,self.work,self.day)
        self.assertEqual(n,5)
        self.assertEqual([history[k]["rank"] for k in batch],[0,0,2])
        with patch.object(m,"read_public",side_effect=OSError) as read:
            self.assertEqual(len(m.follow(history,batch,self.seed,self.day)),1)
            read.assert_called_once()
        self.assertEqual(history[batch[0]]["due"],"2026-12-29")
        _,later,_=m.queue(self.seed,self.snapshot,history,"2026-12-23")
        self.assertNotIn(batch[0],later)

    def test_changed_neighbor_and_held_observation(self):
        key=self.batch[0]
        a,b=self.seed["forms"]
        with patch.object(m,"read_public",side_effect=[a,dict(b,district="7")]):
            m.follow(self.work,self.batch,self.seed,self.day)
        self.assertEqual(self.work[key]["status"],"source_changed")
        before=deepcopy(self.work[key]["lastObservation"])
        with patch.object(m,"read_public",side_effect=OSError):
            m.follow(self.work,self.batch,self.seed,"2027-01-20")
        self.assertEqual(self.work[key]["lastObservation"],before)
        self.assertEqual(self.work[key]["observedOn"],self.day)

    def test_no_reassignment_after_switch(self):
        with patch.object(m,"read_public",side_effect=m.QuarterVersionMismatch(url("X"))):
            result=m.follow(self.work,self.batch,self.seed,self.day)
        self.assertEqual(result[0]["status"],"different_version")
        self.assertEqual(self.work[self.batch[0]]["row"]["sourceUrl"],url("A"))

    def test_reject_bad_parent(self):
        with self.assertRaises(ValueError):m.run(self.seed,{"day":self.day},self.day)

    def test_no_second_request_for_rejected_host(self):
        with patch.object(m.subprocess,"run") as invoke:
            with self.assertRaises(ValueError):m.ballot_check("https://unrelated.invalid","pin")
            invoke.assert_not_called()

    def test_good_day_private_only(self):
        def discover(items):
            items.extend(self.seed["disclosures"])
            return self.seed["inventory"]
        with patch.object(m.directory,"discover",side_effect=discover), \
                patch.object(m,"read_public",side_effect=self.seed["forms"]), \
                patch.object(m,"ballot_check",return_value={"status":"unchanged"}):
            record=m.run(self.seed,None,self.day)
        self.assertEqual(record["summary"]["outcomes"],{"office_review":1})
        self.assertNotIn("One Example",str(record["summary"]))
        self.assertEqual(record["summary"]["published"],0)
        self.assertEqual(record["inventoryAsOf"],self.day)
        self.assertEqual(m.queue(self.seed,self.snapshot,record["history"],"2026-12-23")[2],0)
