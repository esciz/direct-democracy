"""Offline test cases for the read-only financial evidence lookup."""

import unittest
from unittest.mock import patch
import finance

URL = "https://example.gov/"
BOARD = "washoe-county-commission"


class Evidence(unittest.TestCase):
    def test_repeated_organization_is_a_lead_only(self):
        a = dict(
            kind="finance",
            aggregate=URL + "a",
            jurisdiction="A",
            name="Candidate 1",
            leads=[dict(name="Sample LLC", type="ENTITY")],
        )
        b = dict(a, aggregate=URL + "b", jurisdiction="B", name="Candidate 2")
        refs = finance.investigate("finance-1", a, {"finance": {"finance-2": b}})
        self.assertEqual(len(refs), 2)
        self.assertIn("No amounts combined", refs[1]["text"])
        b["leads"] = [dict(name="Sample LLC", type="PERSON")]
        self.assertEqual(
            len(finance.investigate("finance-1", a, {"finance": {"finance-2": b}})), 1
        )

    def setUp(self):
        self.report = dict(
            url=URL + "form",
            office="County Clerk",
            period="Jan to Mar 2026 (Report 1)",
            candidate="Fixture Candidate",
            filed="4/3/2026",
            raised=1299,
            spent=100,
            amended=True,
        )
        self.gift = dict(
            name="Fixture Entity LLC",
            report=0,
            date="2026-03-03",
            row=3,
            entry=2,
            cents=549,
            type="Monetary",
        )
        self.grant = dict(
            title="Fixture Center",
            item="2.A",
            day="2026-03-03",
            approved=20000,
            district=1,
            vendor="33",
            source=URL + "summary",
            agenda=URL + "staff",
        )
        self.seed = dict(
            reports=[self.report],
            gifts=[self.gift],
            indexes=[dict(url=URL + "search", forms=[self.report["url"]])],
            filings={self.gift["name"]: [URL + "entity"]},
            followups=[self.grant],
        )
        profile = dict(
            candidate=self.report["candidate"], office=self.report["office"], id="unit"
        )
        pair = dict(
            original=URL + "original",
            amended=self.report["url"],
            contributor=URL + "donor",
            index=URL + "history",
        )
        roles = dict(
            labels=[self.gift["name"]],
            name=self.gift["name"],
            role="Manager",
            officers=["Fixture Manager"],
            updated="2026-06-01",
            id="NV00000000",
        )
        seed_files = {
            finance.RECORDS: self.seed,
            "nevada-records-coverage": dict(profiles=[profile]),
            "nevada-filing-review": dict(
                fixture=pair, commission=[dict(candidate=profile["candidate"], forms=1)]
            ),
            "nevada-company-roles": dict(companies=[roles]),
        }
        fake = patch.object(
            finance, "_read", lambda k: (seed_files.get(k, {}), "fixture")
        )
        fake.start()
        self.addCleanup(fake.stop)
        self.link = dict(doc="998", posted="2026-03-05", cleared="2026-03-10")
        self.ledger = dict(
            status="verified",
            data=dict(latest="2026-03-15", grantLinks={"0": self.link}),
        )
        self.data = dict(
            financial_checks=dict(schema=1, seed="fixture", washoe=self.ledger),
            events={
                "m": dict(
                    day=self.grant["day"],
                    provider=BOARD,
                    body="Board of County Commissioners",
                )
            },
        )

    def test_amendment_gift_and_registry(self):
        refs = finance.investigate(
            "fixture-receipt-2026-03-03", dict(kind="finance"), self.data
        )
        self.assertTrue(
            {URL + "form", URL + "original", URL + "entity", URL + "donor"}.issubset(
                {r["url"] for r in refs}
            )
        )
        text = " ".join(r["text"] for r in refs)
        self.assertIn("$12.99", text)
        self.assertEqual(1, text.count("$5.49"))
        self.assertIn("Fixture Manager", text)
        self.assertIn("cannot identify", text)
        self.assertEqual(
            [],
            finance.investigate(
                "fixture-receipt-2026-04-01", dict(kind="finance"), self.data
            ),
        )

    def test_quarter_absence_is_not_nonfiling(self):
        item = dict(title="Fixture Candidate · Q3", kind="finance")
        refs = finance.investigate("q3-fixture-2026", item, self.data)
        self.assertEqual([URL + "search"], [r["url"] for r in refs])
        self.assertIn("does not establish nonfiling", refs[0]["text"])

    def test_scope_and_missing_records(self):
        item = dict(
            title="Fixture Candidate", kind="finance", jurisdiction="Different County"
        )
        self.assertFalse(finance.investigate("finance-candidate-unit", item, self.data))
        self.assertFalse(finance.investigate("unrelated", {}, {}))
        self.assertFalse(
            finance.investigate("finance-new", dict(primary="http://example.com"), {})
        )
        self.assertFalse(
            finance.investigate("finance-new", dict(primary=URL + "?token=private"), {})
        )
        self.assertEqual(
            URL, finance.investigate("finance-new", dict(primary=URL), {})[0]["url"]
        )

    def test_ledger_guards(self):
        def lookup():
            return finance.investigate(
                "grant", dict(event="m", provider=BOARD), self.data
            )

        refs = lookup()
        self.assertIn("$200.00", refs[0]["text"])
        self.assertIn("Possible match", refs[1]["text"])
        self.assertIn("998", refs[1]["locator"])
        self.assertNotIn("$200", refs[1]["text"])
        self.ledger["data"]["grantLinks"]["1"] = self.link
        self.assertNotIn("998", str(lookup()))
        self.ledger["data"]["grantLinks"].pop("1")
        self.ledger["status"] = "held"
        self.assertNotIn("998", str(lookup()))
        self.ledger["status"] = "verified"
        self.data["financial_checks"]["seed"] = "other"
        self.assertNotIn("998", str(lookup()))
        self.data["events"]["m"]["body"] = "Committee"
        self.assertFalse(lookup())
        self.assertFalse(finance.investigate("x", dict(provider=BOARD), self.data))

    def test_signed_invoice_and_city_approval(self):
        invoice = dict(
            company="Vendor",
            title="Service",
            invoice="INV123",
            portal=URL + "invoice",
            invoiceCents=1234,
            status="Reversed",
            lines=[dict(doc="1", cents=1234), dict(doc="2", cents=-1234)],
        )
        self.seed["invoices"] = [invoice]
        rows = finance.investigate(
            "x", dict(provider=BOARD, title="Invoice INV123"), self.data
        )
        self.assertIn("$12.34", rows[0]["text"])
        self.assertIn("$0.00", rows[1]["text"])
        self.seed["payments"] = [
            dict(
                project="Repair",
                supplier="Vendor",
                limit=10000,
                paid=3500,
                note="",
                evidence=[dict(doc="201")],
                approval=URL + "motion",
            )
        ]
        rows = finance.investigate(
            "x",
            dict(provider="carson-city-board-of-supervisors", title="Repair"),
            self.data,
        )
        self.assertIn("$100.00", rows[0]["text"])
        self.assertIn("$35.00", rows[1]["text"])


if __name__ == "__main__":
    unittest.main()
