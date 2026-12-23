"""Synthetic checkpoints only. No network, subprocess, storage or model access."""

import json
import unittest

from engineering_agent import diagnose


class Engineering(unittest.TestCase):
    def setUp(self):
        common = dict(day="2026-09-30", release="d" * 64)
        self.audit = dict(**common, issues=[], held=[],
                          providers={"board": dict(blocking=False, state="official_calendar_empty")})
        self.row = dict(reviewed=common["day"], gaps=[], outcome="source comparison", provider="board")
        self.batch = dict(**common, results=[self.row], metrics=dict(reviewed=1, blocked=0, gaps=0))

    def tickets(self):
        result = diagnose(self.audit, self.batch)
        return {r["code"]: r for r in result["tickets"]}

    def test_nonblocking_empty_and_unobserved_history(self):
        self.audit["issues"].append(dict(key="provider/old", reason="source_failure", current=False))
        self.assertEqual(diagnose(self.audit, self.batch)["status"], "clear")
        self.assertEqual(diagnose({}, self.batch)["status"], "unavailable")
        broken = dict(self.audit, providerChanges=None)
        self.assertEqual(diagnose(broken, self.batch)["status"], "unavailable")
        self.assertEqual(diagnose(self.audit, None)["researchState"], "missing")

    def test_current_provider_and_journal_disagreement(self):
        self.audit["providers"]["board"].update(blocking=True, state="stale_calendar_review")
        self.assertEqual(list(self.tickets()), ["integrity", "stale"])
        self.audit["issues"].append(dict(key="provider/board", reason="stale_calendar_review", current=True))
        self.assertEqual(list(self.tickets()), ["stale"])
        self.audit["providers"]["board"]["state"] = "current"
        self.assertIn("calendar_block", self.tickets())

    def test_regression_and_redaction(self):
        self.audit["held"] = ["register", "payments", "archive", "unknown leak"]
        self.audit["providerChanges"] = dict(removed=["hidden"])
        self.audit["issues"] = [dict(key="nevada/access", reason="access_paused", current=True)]
        self.row.update(provider="unknown leak", title="hidden", gaps=[{"excerpt": "hidden"}])
        self.batch["metrics"]["gaps"] = 1
        tickets = self.tickets()
        self.assertEqual(tickets["held_ledger"]["count"], 2)
        self.assertEqual(tickets["extraction"]["examples"], [])
        self.assertIn("access_pause", tickets)
        self.assertEqual(list(tickets.values())[0]["priority"], 1)
        for text in ("unknown leak", "hidden"):
            self.assertNotIn(text, json.dumps(tickets))

    def test_stale_batch_does_not_reopen_repairs(self):
        self.row.update(outcome="blocked")
        for field, value in (("day", "2026-09-29"), ("release", "e" * 64)):
            previous = self.batch[field]
            self.batch[field] = value
            self.assertEqual(list(self.tickets()), ["research"])
            self.batch[field] = previous

    def test_blocked_retry_budget_and_research_counters(self):
        self.row.update(outcome="blocked", attempts=0, kind="minutes", retries=1, due="2026-10-06")
        self.assertIn("integrity", self.tickets())
        self.batch["metrics"]["blocked"] = 1
        self.assertEqual(list(self.tickets()), ["no_route"])
        self.row.update(attempts=3, retries=8, due="2026-10-30")
        self.assertEqual(list(self.tickets()), ["retrieval"])
        self.row.update(attempts=4)
        self.assertEqual(list(self.tickets()), ["integrity"])
        self.row.update(attempts=2, due="2026-10-01")
        self.assertIn("integrity", self.tickets())

    def test_deterministic_size_bound(self):
        for n in range(80):
            key = f"p{n:02d}"
            self.audit["providers"][key] = dict(blocking=True, state="not_parsed")
            self.audit["issues"].append(dict(key="provider/" + key, current=True, reason="not_parsed"))
        ticket = self.tickets()["adapter"]
        self.assertEqual(ticket["count"], 80)
        self.assertEqual(ticket["examples"], ["p00", "p01", "p02"])


if __name__ == "__main__":
    unittest.main()
