import unittest
from unittest.mock import patch
from pathlib import Path
from tempfile import TemporaryDirectory
from datetime import date, timedelta
import json
from planner import choose, registry
from evidence import check_source, fiscal_gaps, fetch_public, public_endpoint
import cloud

TODAY = "2026-12-18"


class Research(unittest.TestCase):
    def test_discovery(self):
        raw = [
            dict(
                id="new-city",
                name="New City",
                jurisdiction="County",
                sourceUrl="https://example.org/",
            ),
            dict(id="old", active=False),
        ]
        providers = registry({"providers": {"old": {}}}, raw)
        self.assertEqual(set(providers), {"new-city"})
        work = {
            k: dict(provider=k, kind="calendar", signature="a")
            for k in ["new-city", "other"]
        }
        plan = choose(
            work, providers, {"new-city": TODAY, "other": "2026-01-01"}, {}, [], TODAY
        )
        self.assertEqual(plan["change"], "new-city")

    def test_changed_reopens(self):
        history = [
            dict(
                key="m",
                provider="p",
                kind="meeting",
                signature="a",
                reviewed="2026-12-17",
                due="2027-01-01",
            )
        ]
        w = {"m": dict(provider="p", kind="meeting", signature="a")}
        pick = lambda: choose(w, {"p": {}}, {"p": TODAY}, {}, history, TODAY)
        self.assertFalse(pick())
        w["m"]["signature"] = "b"
        self.assertIn("m", pick().values())
        history[0].update(reviewed=TODAY, slot="rotation")
        self.assertFalse(pick())

    def test_scaling(self):
        from planner import daily_target

        self.assertEqual(
            [daily_target(n) for n in [1, 19, 20, 62, 900]], [4, 4, 5, 7, 10]
        )
        self.assertEqual(daily_target(62, "5"), 5)
        for v in ("1", "11", "00", "infinite"):
            with self.assertRaises(ValueError):
                daily_target(62, v)
        providers = {str(n): {} for n in range(20)}
        work = {k: dict(provider=k, kind="calendar", signature=k) for k in providers}
        for k in range(7):
            work["f" + str(k)] = dict(
                provider="finance" + str(k),
                kind="finance",
                jurisdiction=str(k),
                signature=str(k),
            )
        for target in range(4, 11):
            slots = choose(
                work, providers, dict.fromkeys(providers, TODAY), {}, [], TODAY, target
            )
            self.assertEqual(len(slots), target)
            self.assertEqual(len({work[k]["provider"] for k in slots.values()}), target)
            if target >= 6:
                self.assertGreaterEqual(
                    sum(work[k]["kind"] == "finance" for k in slots.values()), 2
                )

    def test_rotation(self):
        p = {str(i): {} for i in range(65)}
        w = {k: dict(provider=k, kind="calendar", signature=k) for k in p}
        w.update(
            {
                f"watch{i}": dict(
                    provider=str(i), watch=True, kind="minutes", signature=str(i)
                )
                for i in range(20)
            }
        )
        history = []
        for n in range(66):
            day = date.fromisoformat(TODAY) + timedelta(days=n)
            keys = choose(w, p, dict.fromkeys(p, TODAY), {}, history, str(day))
            for slot, k in keys.items():
                history.append(
                    dict(
                        **w[k],
                        slot=slot,
                        reviewed=str(day),
                        key=k,
                        due=str(day + timedelta(days=7)),
                    )
                )
        self.assertEqual(set(p), {r["provider"] for r in history})
        self.assertEqual(set(w), {r["key"] for r in history})

    def test_fiscal_gaps(self):
        text = "Minutes\n13. Award $2,000\n14. Consider invoice for $550\n15. Other"
        self.assertEqual([x["item"] for x in fiscal_gaps([text], {"13"})], ["14"])

    def test_scope(self):
        for url in (
            "file:///tmp/f",
            "http://example.gov",
            "https://name@example.gov/",
            "https://other.gov/",
            "https://example.gov/?sig=test",
        ):
            with self.assertRaises(ValueError):
                public_endpoint(url, {"example.gov"})
        with patch(
            "evidence.socket.getaddrinfo",
            return_value=[(0, 0, 0, 0, ("127.0.0.1", 443))],
        ):
            with self.assertRaises(ValueError):
                fetch_public("https://example.gov", {"example.gov"})
        with self.assertRaises(ValueError):
            check_source(b"Access denied " * 20, "https://example.gov", set())
        r, _, _ = check_source(
            b"<html>" + b"Public school board meeting material " * 8 + b"</html>",
            "https://example.gov/",
            set(),
            True,
        )
        self.assertTrue(r)
        self.assertNotIn("meeting material", str(r))

    def test_report_and_retry(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            seed = dict(
                state=dict(
                    today=TODAY,
                    history=[],
                    pending={},
                    prior_checked=TODAY,
                    release="0" * 64,
                    metrics={"providers": 1, "coverageComplete": False},
                ),
                batch=[
                    dict(
                        key="c",
                        provider={},
                        refs=[],
                        slot="rotation",
                        item=dict(
                            title="Public calendar",
                            kind="calendar",
                            provider="test",
                            signature="v",
                        ),
                    )
                ],
            )
            cloud.save(folder / "planned.json", seed)
            cloud.review(folder, offline=True)
            cloud.finish(folder)
            d = json.loads((folder / "next.json").read_text())
            self.assertEqual(d["metrics"]["blocked"], 1)
            self.assertGreater(d["history"][0]["due"], TODAY)
            self.assertIn("unresolved", d["report"])
            self.assertEqual(d["metrics"]["questions"], 0)


if __name__ == "__main__":
    unittest.main()
