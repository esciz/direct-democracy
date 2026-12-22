"""Synthetic cross-jurisdiction checks, offline and independent of state files."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from funding_paths import Edition, FundingPaths, Name, Recipient


class FundingTest(unittest.TestCase):
    def setUp(self):
        self.recipients = {
            "c1": Recipient("Candidate A", "candidate", "Clerk", "North", local=True),
            "c2": Recipient("Candidate B", "candidate", "Mayor", "South", local=True),
            "c3": Recipient("Candidate C", "candidate", "Judge", "East", local=True, conflict=True),
            "c4": Recipient("Candidate D", "candidate", "Assembly", "State agency"),
            "g1": Recipient("Group A", "group"),
        }
        self.reports = {k: Edition(k, 1, "2026-04-10", False) for k in self.recipients}
        self.reports["q2"] = Edition("c1", 2, "2026-07-14", True)
        self.a = FundingPaths(self.recipients, self.reports)
        self.names = {"private-id": Name("Maple   llc", True)}

    def add(self, report, contact="private-id", value=100):
        self.a.add(report, contact, "2026-04-11" if report=="q2" else "2026-03-20", value)

    def test_multiple_periods_and_identical_gifts_do_not_multiply_recipients(self):
        for k in ["c1","c1","q2"]:
            self.add(k)
        self.assertEqual(self.a.summarize(self.names)["cards"], [])
        self.add("g1")
        result = self.a.summarize(self.names)
        self.assertNotIn("private-id", json.dumps(result))
        card, = result["cards"]
        self.assertEqual((card["total"],card["campaigns"],card["groups"],card["scopes"]), (400,1,1,["North"]))

    def test_jurisdictions(self):
        for k in ["c1","c3","c4","g1"]:
            self.add(k)
        self.assertEqual(self.a.summarize(self.names)["metrics"]["cross"],0)
        self.add("c2")
        result = self.a.summarize(self.names)
        self.assertEqual(result["metrics"]["llcCross"],1)
        self.assertEqual(result["cards"][0]["scopes"],["North","South"])

    def test_same_spelling_no_merge_or_assumption_of_ownership(self):
        self.names.update({"second":Name("MAPLE LLC",True),"third":Name("Maple, LLC",True)})
        self.add("c1")
        self.add("c2","second")
        self.add("c2","third")
        result = self.a.summarize(self.names, ["maple llc"])
        self.assertEqual(len(result["cards"]),2)
        self.assertEqual(result["metrics"]["cross"],0)
        self.assertEqual(result["metrics"]["splitLLC"],1)
        self.assertTrue(all(c["registry"] and c["total"]==100 and c["spellings"]==2 for c in result["cards"]))

    def test_scope_and_adjustments(self):
        self.add("c1")
        self.add("c2",value=-50)
        self.add("c2",value=0)
        self.names["private-id"]=Name("Maple LLC",False)
        self.assertFalse(self.a.summarize(self.names,["Maple LLC"])["cards"])
        self.add("c2")
        result=self.a.summarize(self.names,["Maple LLC"])
        self.assertEqual(result["metrics"]["adjustmentCents"],-50)
        self.assertEqual(result["metrics"]["zero"],1)
        self.assertFalse(result["cards"][0]["llc"] or result["cards"][0]["registry"])
        self.assertEqual(result["cards"][0]["total"],200)

    def test_held_names(self):
        for key in ["Anonymous","N/A","unknown","Various","cash","name@invalid","<script>","775-555-0123"]:
            self.names[key]=Name(key,True)
            self.add("c1",key)
            self.add("c2",key)
        result=self.a.summarize(self.names)
        self.assertEqual(result["metrics"]["heldRows"],16)
        self.assertEqual(result["cards"],[])

    def test_invalid_inputs(self):
        with self.assertRaises(ValueError):
            FundingPaths(self.recipients, dict(self.reports, dup=self.reports["c1"]))
        for report,value in [("missing",100),("c1",0.1),("c1",True)]:
            with self.assertRaises(ValueError):
                self.add(report,value=value)


if __name__=="__main__":
    unittest.main()
