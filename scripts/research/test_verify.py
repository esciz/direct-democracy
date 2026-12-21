"""No secrets or network. Disappearing evidence must never resolve a question."""

import json
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import verify as v
from evidence import public_endpoint


class Investigations(TestCase):
    def extended_city(self):
        baseline = v.read(v.SEED / "carson-grant-review.json")
        through = date.fromisoformat(baseline["ledgerThrough"]) + timedelta(days=1)
        data = {
            "rows": baseline["ledgerRows"] + 1,
            "latest": through.isoformat(),
            "rowsSha256": "a" * 64,
            "sha256": "b" * 64,
        }
        detail = {
            "ledgerThrough": data["latest"],
            "ledgerSha256": data["sha256"],
            "ledgerRowsSha256": data["rowsSha256"],
            "reviewNeeded": True,
            "unavailableSources": [],
            "sequence": {"ranges": [{"references": 1}], "references": 1},
            "supplierInvoice": {"po": None},
            "purchaseOrder": {"checks": ["1"], "approvedCents": 50, "staffCents": 60},
            "grants": [],
            "payments": [
                {"check": "1", "status": "issued", "cents": 60, "invoices": [{"cents": 60}]}
            ],
        }
        return {
            "status": "verified",
            "data": data,
            "reconciliation": {"status": "verified", "data": detail},
        }

    def test_verified_extensions_keep_prior_gaps_open_and_check_ranges(self):
        for same_day in (True, False):
            section = self.extended_city()
            detail = section["reconciliation"]["data"]
            if same_day:
                day = v.read(v.SEED / "carson-grant-review.json")["ledgerThrough"]
                section["data"]["latest"] = detail["ledgerThrough"] = day
            with patch.object(v, "audit_payments", return_value=section["data"]) as audit:
                v.check_city(section, Path("never-read"))
                self.assertEqual(audit.call_args.kwargs["ranges"], detail["sequence"]["ranges"])
            city = v.city_evidence(section)
            self.assertTrue(city["reviewNeeded"])
            observed = v.observations({"city": city}, {})
            self.assertEqual(observed["clearance/1"], "issued")
            self.assertEqual(observed["register/carson"], "register_gaps")
            self.assertEqual(observed["purchase/solenis"], "amount_conflict")
            self.assertEqual(observed["purchase/tyler"], "order_needed")

    def test_extension_does_not_override_missing_or_changed_proof(self):
        for change in [
            {"unavailableSources": ["approval-1234"]},
            {"unavailableSources": ["register-1234567"], "reviewNeeded": False},
            {"supplierInvoice": None},
            {"purchaseOrder": None},
            {"sequence": None},
            {"ledgerRowsSha256": "c" * 64},
            {"ledgerSha256": "c" * 64},
            {"ledgerThrough": "2020-01-01"},
            {"reviewNeeded": "false"},
        ]:
            with self.subTest(change=change):
                section = self.extended_city()
                section["reconciliation"]["data"].update(change)
                with self.assertRaises(ValueError):
                    v.city_evidence(section)
                with patch.object(v, "audit_payments", return_value=section["data"]) as audit:
                    v.check_city(section, Path("never-read"))
                    self.assertIsNone(audit.call_args.kwargs["ranges"])
        section = self.extended_city()
        section["reconciliation"]["status"] = "held"
        with self.assertRaises(ValueError):
            v.city_evidence(section)
        section = self.extended_city()
        baseline = v.read(v.SEED / "carson-grant-review.json")
        section["data"].update(rows=baseline["ledgerRows"], latest=baseline["ledgerThrough"])
        section["reconciliation"]["data"]["ledgerThrough"] = baseline["ledgerThrough"]
        with self.assertRaises(ValueError):
            v.city_evidence(section)

    def test_worker_prioritizes_release_specific_gaps(self):
        from cloud import prioritize_gaps

        source = {
            "sourceUrl": "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn=test1234%253d"
        }
        record = {
            "entityType": "candidate",
            "entityId": "x",
            "campaignFinance": {"officialReports": [source]},
        }
        report = {
            "release": "current",
            "sections": {
                "nevada": {
                    "gaps": [
                        {"key": v.filing_audit.key(source), "issue": "no_saved_form"}
                    ]
                },
                "ledgers": {"carson": {"rowsSha256": "a" * 64}},
            },
        }
        work = {
            "finance-candidate-x": {"signature": "y"},
            "case": {"watch": True, "ledger": "carson", "signature": "z"},
        }
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "nevada-financial-coverage.json").write_text(
                json.dumps({"records": [record]})
            )
            (p / "verification-state.json").write_text(json.dumps({"previous": report}))
            prioritize_gaps(p, {"id": "other"}, work)
            self.assertEqual(work["case"]["signature"], "z")
            prioritize_gaps(p, {"id": "current"}, work)
            self.assertNotEqual(work["case"]["signature"], "z")
            self.assertTrue(work["finance-candidate-x"]["filing_gap"])
            self.assertNotIn("sourceUrl", str(work))

    def test_transition(self):
        issues, _ = v.advance(
            [], {"ledger/1": "missing", "ledger/2": "review"}, "2026-12-19"
        )
        more, closed = v.advance(issues, {"ledger/1": "review"}, "2026-12-20")
        self.assertFalse(closed)
        self.assertTrue(more[0]["current"])
        self.assertFalse(more[1]["current"])
        self.assertEqual(more[0]["first"], "2026-12-19")
        again, closed = v.advance(
            more, {"ledger/1": None, "ledger/2": None}, "2026-12-21"
        )
        self.assertEqual(len(closed), 2)
        self.assertFalse(again)
        opened, closed = v.advance(again, {"ledger/1": "missing"}, "2026-12-22")
        self.assertEqual(opened[0]["first"], "2026-12-22")
        self.assertFalse(closed)

    def test_empty_source_cannot_close(self):
        before = {
            "filing/a": "no_saved_form",
            "nevada/access": "access_paused",
            "provider/b": "unknown",
        }
        prior, _ = v.advance([], before, "2026-12-20")
        now = v.observations(
            {
                "nevada": {
                    "matchedLinks": [],
                    "gaps": [],
                    "summary": {"blocked": False, "verified": 0},
                }
            },
            {},
        )
        rows, closed = v.advance(prior, now, "2026-12-21")
        self.assertFalse(closed)
        self.assertEqual(len(rows), 3)
        self.assertFalse(any(r["current"] for r in rows))

    def test_positive_closure_and_conflict(self):
        nv = {
            "matchedLinks": ["a", "b"],
            "gaps": [{"key": "b", "issue": "competing_quarter"}],
            "summary": {"blocked": False, "verified": 1},
        }
        observed = v.observations({"nevada": nv}, {"city": {"blocking": False}})
        self.assertEqual(
            observed,
            {
                "filing/a": None,
                "filing/b": "competing_quarter",
                "provider/city": None,
                "nevada/access": None,
            },
        )

    def test_ledger_digest_and_date_required(self):
        release = {
            "status": "verified",
            "data": {"rows": 1, "latest": "2026-12-01", "rowsSha256": "a" * 64},
        }
        with patch.object(
            v,
            "audit_payments",
            return_value={**release["data"], "ledgerSha256": "b" * 64},
        ):
            v.check_city(release, Path("never-read"))
            for k, value in [
                ("rowsSha256", "b" * 64),
                ("rows", 2),
                ("latest", "2026-12-02"),
            ]:
                changed = {**release, "data": {**release["data"], k: value}}
                with self.assertRaises(ValueError):
                    v.check_city(changed, Path("never-read"))
            with self.assertRaises(ValueError):
                v.check_city(
                    {"data": release["data"], "status": "held"}, Path("never-read")
                )

    def test_generic_research_respects_pause(self):
        for host in (
            "nvsos.gov",
            "www.nvsos.gov",
            "www.nvsos.gov.",
            "portal.nvsos.gov",
        ):
            with self.assertRaises(ValueError):
                public_endpoint(f"https://{host}/example", {host})
        self.assertEqual(
            public_endpoint("https://example.gov/file", {"example.gov"}), "example.gov"
        )

    def test_new_jurisdiction_and_ledger_are_discovered(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)

            def save(key, data):
                (folder / (key + ".json")).write_text(json.dumps(data))

            save(
                "nevada-jurisdiction-meeting-coverage",
                {
                    "providerRows": [
                        {
                            "providerId": "new-city",
                            "providerName": "New City",
                            "jurisdiction": "City",
                            "configuredUrls": [],
                            "requirementIds": [],
                            "sourceConfigured": True,
                        }
                    ]
                },
            )
            save("upcoming-meeting-coverage-audit", {"rows": []})
            self.assertTrue(v.providers(folder)["new-city"]["blocking"])
            save(
                "upcoming-meeting-coverage-audit",
                {
                    "rows": [
                        {
                            "providerId": "new-city",
                            "strictBlocking": False,
                            "status": "upcoming_found",
                        }
                    ]
                },
            )
            self.assertFalse(v.providers(folder)["new-city"]["blocking"])
            entry = {
                "status": "verified",
                "data": {"rows": 2, "latest": "2026-12-02", "rowsSha256": "a" * 64},
            }
            self.assertEqual(
                v.ledger_inventory(
                    {"new-city": entry, "carson": entry, "washoe": entry}
                )["new-city"]["rows"],
                2,
            )

    def test_truncated_file_is_retried_once(self):
        data = {"rows": 2, "latest": "2026-11-02", "rowsSha256": "b" * 64}
        release = {"status": "verified", "data": data}
        with (
            patch.object(v, "download_city") as get,
            patch.object(v, "audit_payments", side_effect=[ValueError(), data]),
        ):
            self.assertEqual(v.check_city(release)["attempts"], 2)
            self.assertEqual(len({call.args[0] for call in get.call_args_list}), 2)
        with patch.object(v, "download_city", side_effect=OSError()) as get:
            with self.assertRaises(OSError):
                v.check_city(release)
            self.assertEqual(get.call_count, 2)

    def test_bad_response_fails_closed(self):
        with patch.object(v.subprocess, "run") as run:
            run.return_value.stdout = b"302"
            with self.assertRaises(ValueError):
                v.download_city(Path("unused"))
            args = run.call_args.args[0]
            self.assertNotIn("-L", args)
            self.assertEqual(
                args[-1], "https://carsoncity.spending.socrata.com/api/ledger.csv"
            )

    def test_incomplete_run_keeps_issues_and_has_no_inferred_matches(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            prior, _ = v.advance(
                [], {"ledger/1": "review", "filing/a": "no_saved_form"}, "2026-12-19"
            )
            for f, data in [
                (
                    "live",
                    {
                        "id": "a" * 64,
                        "createdAt": "2026-12-20T19:00:00Z",
                        "metrics": {"financialEntities": 1},
                    },
                ),
                (
                    "verification-state",
                    {
                        "previous": {"issues": prior},
                        "day": "2026-12-20",
                        "started": 1,
                        "parent": "f" * 64,
                    },
                ),
                ("nevada-financial-records-runtime", {}),
                ("nevada-financial-coverage", {"records": [{}]}),
            ]:
                (folder / (f + ".json")).write_text(json.dumps(data))
            with patch.object(v, "providers", return_value={}):
                out = v.investigate(folder)
            self.assertEqual(
                sorted(out["held"]),
                ["city", "ledgers", "nevada", "payments", "register"],
            )
            self.assertEqual(len(out["issues"]), 2)
            self.assertEqual(out["resolved"], [])
            self.assertNotIn("ledger allocations", out["report"])
