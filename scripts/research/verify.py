"""Private cross-release investigations. Only affirmative evidence closes an open item."""

import json
import os
import re
import subprocess
import sys
from collections import Counter
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

import filing_audit
from finance import LEDGER
from payment_audit import audit_payments, follow_register
from planner import SEED, fingerprint, read, registry


def require(ok):
    if not ok:
        raise ValueError("inconsistent_evidence")


def download_city(path):
    # Fixed public export only. No redirects, mailbox, environment credentials or user-supplied URLs.
    result = subprocess.run(
        [
            "curl",
            "-q",
            "--silent",
            "--fail",
            "--proto",
            "=https",
            "--connect-timeout",
            "12",
            "--max-time",
            "150",
            "--max-filesize",
            "300000000",
            "--output",
            str(path),
            "--write-out",
            "%{http_code}",
            "--",
            LEDGER["carson"],
        ],
        timeout=160,
        env={"PATH": os.defpath},
        check=True,
        capture_output=True,
    )
    require(result.stdout == b"200")


def reviewed_city_detail(section):
    """Separate a verified extension of the ledger from an incomplete comparison."""
    comparison = section.get("reconciliation") or {}
    release = section["data"]
    if (
        section["status"] != "verified"
        or not isinstance(comparison, dict)
        or comparison.get("status") != "verified"
    ):
        return None
    detail = comparison["data"]
    if (
        not isinstance(detail, dict)
        or type(detail.get("reviewNeeded")) is not bool
        or detail.get("unavailableSources") != []
        or not all(
            isinstance(detail.get(k), dict) and detail[k]
            for k in ("sequence", "supplierInvoice", "purchaseOrder")
        )
        or detail.get("ledgerRowsSha256") != release["rowsSha256"]
        or detail.get("ledgerSha256") != release["sha256"]
        or detail.get("ledgerThrough") != release["latest"]
    ):
        return None
    # ledger_projection flags new grants and newer postings even when every
    # reviewed allocation, source page and register boundary still verifies.
    if detail["reviewNeeded"]:
        baseline = read(SEED / "carson-grant-review.json")
        through = date.fromisoformat(release["latest"])
        cutoff = date.fromisoformat(baseline["ledgerThrough"])
        if through < cutoff or release["rows"] < baseline["ledgerRows"]:
            return None
        if through == cutoff and release["rows"] == baseline["ledgerRows"]:
            return None
    return detail


def check_city(section, path=None, extra=None):
    release = section["data"]
    require(section["status"] == "verified")

    def compare(candidate):
        detail = reviewed_city_detail(section)
        ranges = detail["sequence"]["ranges"] if detail else None
        result = audit_payments(candidate, extra=extra, ranges=ranges)
        require(all(result[k] == release[k] for k in ("rows", "rowsSha256", "latest")))
        return result

    if path is not None:
        return compare(path)
    # Public exports occasionally arrive incomplete. Retry from byte zero once.
    # Neither attempt may change the published release or its accepted watermark.
    with TemporaryDirectory() as tmp:
        for attempt in (1, 2):
            candidate = Path(tmp) / f"checkbook-{attempt}.csv"
            try:
                download_city(candidate)
                return {**compare(candidate), "attempts": attempt}
            except (ValueError, OSError, subprocess.SubprocessError):
                if attempt == 2:
                    raise


def city_evidence(section):
    detail = reviewed_city_detail(section)
    require(detail is not None)
    payments = detail["grants"] + detail["payments"]
    by_check = {r["check"]: r for r in payments}
    require(len(by_check) == len(payments) and len(payments) > 0)
    for row in payments:
        require(
            re.fullmatch(r"\d+", row["check"])
            and row["status"] in ("issued", "cleared", "unconfirmed")
            and bool(row.get("cleared")) == (row["status"] == "cleared")
            and sum(i["cents"] for i in row["invoices"]) == row["cents"]
        )
    order = detail["purchaseOrder"]
    selected = [by_check[n] for n in order["checks"]]
    require(len(selected) == len(set(order["checks"])) > 0)
    ranges = detail["sequence"]["ranges"]
    missing = sum(r["references"] for r in ranges)
    require(missing == detail["sequence"]["references"])
    return {
        "references": missing,
        "ranges": ranges,
        "checks": {n: r["status"] for n, r in by_check.items()},
        "reviewNeeded": detail["reviewNeeded"],
        "unavailable": len(detail["unavailableSources"]),
        "solenis": {
            "approved": order["approvedCents"],
            "staff": order["staffCents"],
            "payment": sum(r["cents"] for r in selected),
            "checks": order["checks"],
            "cleared": all(r["status"] == "cleared" for r in selected),
        },
        "tylerPurchaseOrder": bool(detail["supplierInvoice"].get("po")),
    }


def providers(folder):
    catalog = read(folder / "nevada-jurisdiction-meeting-coverage.json")["providerRows"]
    source_rows = {
        r["providerId"]: {
            "name": r["providerName"],
            "jurisdiction": r["jurisdiction"],
            "urls": r["configuredUrls"],
            "groups": r["requirementIds"],
        }
        for r in catalog
        if r["sourceConfigured"]
    }
    registered = registry(
        {"providers": source_rows}, read(SEED / "public-meeting-sources.json")
    )
    calendar = {
        r["providerId"]: r
        for r in read(folder / "upcoming-meeting-coverage-audit.json")["rows"]
    }
    require(registered)
    result = {}
    for key, source in registered.items():
        require(re.fullmatch("[a-zA-Z0-9_.-]{1,160}", key))
        row = calendar.get(key)
        result[key] = {
            "source": fingerprint(source),
            "state": (row.get("freshnessStatus") or row["status"])
            if row
            else "unobserved",
            "blocking": row["strictBlocking"] if row else True,
        }
    return result


def observations(sections, sources):
    # No inference from missing keys. To resolve, emit the SAME key with value None.
    found = {
        "provider/" + k: (s["state"] if s["blocking"] else None)
        for k, s in sources.items()
    }
    for name, obj in sections.items():
        if name == "nevada":
            found.update({"filing/" + k: None for k in obj["matchedLinks"]})
            found.update({"filing/" + g["key"]: g["issue"] for g in obj["gaps"]})
            summary = obj["summary"]
            if summary["blocked"]:
                found["nevada/access"] = "access_paused"
            elif summary["verified"]:
                found["nevada/access"] = None
            if obj.get("bulk") == "not_configured":
                found["nevada/bulk"] = "no_export"
            elif obj.get("bulk") == "checked":
                found["nevada/bulk"] = None
        elif name == "payments":
            for r in obj["checks"]:
                found["ledger/" + r["check"]] = (
                    None if r["status"] == "ledger_match" else r["status"]
                )
        elif name == "city":
            for n, state in obj["checks"].items():
                found["clearance/" + n] = None if state == "cleared" else state
            order = obj["solenis"]
            if len({order["approved"], order["staff"], order["payment"]}) > 1:
                found["purchase/solenis"] = "amount_conflict"
            found["purchase/tyler"] = (
                None if obj["tylerPurchaseOrder"] else "order_needed"
            )
            found["register/carson"] = "register_gaps" if obj["references"] else None
        elif name == "ledgers":
            for key, ledger in obj.items():
                found["feed/" + key] = (
                    None if ledger["status"] == "verified" else "held"
                )
    return found


def advance(prior, observed, day):
    before = {r["key"]: r for r in prior}
    issues, resolved = [], []
    for key in sorted(set(observed) | before.keys()):
        old = before.get(key)
        if key not in observed:
            issues.append({**old, "current": False})
        elif observed[key] is None:
            if old:
                resolved.append(
                    {"key": key, "first": old["first"], "previous": old["reason"]}
                )
        else:
            issues.append(
                {
                    "key": key,
                    "first": old["first"] if old else day,
                    "last": day,
                    "reason": observed[key],
                    "current": True,
                }
            )
    return issues, resolved


def ledger_inventory(runtime):
    ledger = {}
    for name, row in runtime.items():
        if not isinstance(row, dict) or not (
            name in LEDGER or "rowsSha256" in (row.get("data") or {})
        ):
            continue
        data = row.get("data") or {}
        require(re.fullmatch("[a-z0-9_-]+", name))
        if row["status"] == "verified":
            require(
                data.get("rows", 0) > 0
                and re.fullmatch("[0-9a-f]{64}", data.get("rowsSha256", ""))
            )
            date.fromisoformat(data["latest"])
        ledger[name] = {
            "status": row["status"],
            "through": data.get("latest"),
            "rows": data.get("rows"),
            "rowsSha256": data.get("rowsSha256"),
        }
    require(LEDGER.keys() <= ledger.keys())
    return ledger


def investigate(folder, ledger=None):
    prior = read(folder / "verification-state.json")
    last = prior["previous"] or {}
    live = read(folder / "live.json")
    require(
        re.fullmatch("[a-f0-9]{64}", live["id"])
        and live["createdAt"] >= last.get("createdAt", "")
    )
    coverage = read(folder / "nevada-financial-coverage.json")
    runtime = read(folder / "nevada-financial-records-runtime.json")
    require(len(coverage["records"]) == live["metrics"]["financialEntities"])
    sources = providers(folder)
    sections, held = {}, []
    tracking = last.get("tracking", {})
    try:
        tracking = follow_register(runtime["carson"], tracking)
    except (ValueError, KeyError, TypeError):
        held.append("register")
    adapters = {
        "ledgers": lambda: ledger_inventory(runtime),
        "nevada": lambda: dict(
            **filing_audit.audit(coverage), bulk=coverage["auroraBulk"]["status"]
        ),
        "city": lambda: city_evidence(runtime["carson"]),
        "payments": lambda: check_city(runtime["carson"], ledger, tracking),
    }
    for name, adapter in adapters.items():
        if name == "payments" and "register" in held:
            held.append("payments")
            continue
        try:
            sections[name] = adapter()
        except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError):
            held.append(name)
    if sections.get("nevada", {}).get("summary", {}).get("archiveErrors"):
        held.append("archive")
    if "payments" in sections and "city" in sections:
        require(
            not set(sections["city"]["checks"]).intersection(
                r["check"] for r in sections["payments"]["checks"]
            )
        )
    day = prior["day"]
    observed = observations(sections, sources)
    issues, resolved = advance(last.get("issues", []), observed, day)
    old = {r["key"]: r["reason"] for r in last.get("issues", [])}
    changed = [i["key"] for i in issues if i["reason"] != old.get(i["key"])]
    previous = last.get("providers", {})
    changes = {
        "added": sorted(sources.keys() - previous.keys()) if last else [],
        "removed": sorted(previous.keys() - sources.keys()),
        "changed": sorted(
            k for k in previous.keys() & sources.keys() if previous[k] != sources[k]
        ),
    }
    # Preserve the previous accepted result when a source fails. Dates prevent stale evidence
    # being interpreted as a new verification or automatically releasing a prior issue.
    snapshots = dict(last.get("snapshots", {}))
    for name, section in sections.items():
        snapshots[name] = {
            "day": day,
            "release": live["id"],
            "digest": fingerprint(section),
        }
    result = {
        "version": 1,
        "day": day,
        "started": prior["started"],
        "parent": prior["parent"],
        "release": live["id"],
        "createdAt": live["createdAt"],
        "revision": os.getenv("GITHUB_SHA", "local"),
        "run": os.getenv("GITHUB_RUN_ID", "local"),
        "providers": sources,
        "providerChanges": changes,
        "sections": sections,
        "tracking": tracking,
        "held": held,
        "issues": issues,
        "resolved": resolved,
        "changed": changed,
        "snapshots": snapshots,
    }
    result["report"] = brief(result)
    return result


def money(cents):
    return "$" + "{:,}.{:02d}".format(*divmod(cents, 100))


def brief(state):
    s = state["sections"]
    pending = state["issues"]
    changes = state["providerChanges"]
    lines = [
        f"# Verification brief · {state['day']}",
        "",
        f"Release {state['release']} · {state['createdAt']}",
        "",
        f"{len(pending)} open items · {len(state['changed'])} new or changed · {len(state['resolved'])} resolved by evidence",
        f"{sum(not i['current'] for i in pending)} prior items lack a new observation and remain open.",
    ]
    if state["held"]:
        lines += [
            "",
            "**Incomplete checks** · " + ", ".join(state["held"]),
            "Compare the next complete source with the published release before updating any claims.",
        ]
    if "payments" in s:
        audit = s["payments"]
        a = audit["summary"]
        tracked = [
            c
            for c in audit["checks"]
            if c["cohort"] == "tracked" and c["status"] != "ledger_match"
        ]
        cleared = [c for c in tracked if c["cleared"]]
        lines += [
            "",
            "## Carson City payments",
            "",
            f"The [checkbook]({LEDGER['carson']}) matches the release through {audit['latest']}.",
            (
                f"{a['historicalMatched']} of {a['historical']} earlier checks match their ledger allocations. "
                f"{a['trackedMatched']} of {a['tracked']} additional checks have a ledger match."
            ),
            (
                f"{len(tracked)} still need invoice detail for {money(a['trackedOpenCents'])} in whole checks. "
                f"{len(cleared)} carry a clearing date. Check payments against remittances before assigning contracts."
            ),
            "",
            "### Largest open checks",
            "",
        ]
        for c in sorted(tracked, key=lambda r: -r["cents"])[:5]:
            lines.append(
                f"- [{c['check']}]({c['sourceUrl']}) · {money(c['cents'])} · "
                + (
                    "absent from checkbook"
                    if c["status"] == "missing"
                    else "allocations need review"
                )
                + " · "
                + (
                    "cleared " + c["cleared"]
                    if c["cleared"]
                    else "no clearing date shown"
                )
            )
        if "registerGaps" in audit:
            gaps = audit["registerGaps"]
            existing = s.get("city", {}).get("checks", {})
            lines += [
                "",
                "### Ledger references between register entries",
                "",
                f"{len(gaps['leads'])} of {gaps['references']} numbers involve monitored vendors. "
                "These need register pages or void records. Keep them separate from the checks above. "
                "Ledger postings alone do not establish clearance or a contract allocation.",
                "",
            ]
            for lead in gaps["leads"][:20]:
                note = " · already in the clearance review" if lead["check"] in existing else ""
                detail = (
                    "review required"
                    if lead["reasons"]
                    else f"vendor {lead['vendor']} · {money(lead['ledgerCents'])} · "
                    f"{len(lead['invoices'])} ledger invoice references"
                )
                lines.append(f"- {lead['check']} · {detail}{note}")
        exceptions = [
            c
            for c in audit["checks"]
            if c["cohort"] == "historical" and c["status"] != "ledger_match"
        ]
        if exceptions:
            lines += ["", "**Prior matches requiring review**", ""]
            lines.extend(
                f"- [{c['check']}]({c['sourceUrl']}) · {c['status']} · "
                + ", ".join(c["reasons"])
                for c in exceptions[:10]
            )
        postdated = [c for c in audit["checks"] if c["postdated"]]
        if postdated:
            lines += ["", "**Checks dated after register preparation**", ""]
            lines.extend(
                f"- [{c['check']}]({c['sourceUrl']}) · dated {c['issued']} · register prepared {c['registerGenerated']}"
                for c in postdated[:10]
            )
    if "city" in s:
        city = s["city"]
        o = city["solenis"]
        lines += [
            "",
            "## Purchase documentation",
            "",
            (
                f"{city['references']} ledger check numbers lack a register entry across {len(city['ranges'])} intervals. "
                "Check supplemental registers and voids."
            ),
            (
                f"Solenis · {money(o['approved'])} in minutes, {money(o['staff'])} in staff material, "
                f"{money(o['payment'])} in reviewed payments. Confirm the signed order and billed quantities."
            ),
            "Tyler · "
            + (
                "Review the purchase order."
                if city["tylerPurchaseOrder"]
                else "The purchase authorization remains unverified."
            ),
            "[Review checks and source pages](https://www.directyourdemocracy.com/records?section=payments#invoice-evidence)",
        ]
        if city.get("reviewNeeded"):
            lines.append(
                "New ledger entries need review. The comparison covers previously reviewed purchases and grants only."
            )
    if "nevada" in s:
        a = s["nevada"]["summary"]
        lines += [
            "",
            "## Nevada campaign reports",
            "",
            (
                f"{a['forms']} accepted forms · {a['verified']} fresh verifications · {a['deferred']} deferred · "
                f"{a['unmatchedLinks']} unmatched links · {a['disputed']} disputed."
            ),
            (
                f"{a['scheduleEntries']:,} entries across {a['scheduleForms']} archived schedules. "
                f"Already included in those schedules are {money(a['embeddedSmallContributionsCents'])} of small contributions "
                f"and {money(a['embeddedSmallExpensesCents'])} of small expenses. Avoid adding them twice."
            ),
            (
                f"Previously reviewed ballot links · {a['ballotLinksUnchanged']} unchanged · "
                f"{a['ballotLinksChanged']} changed · {a['ballotLinksAbsent']} absent. "
                "The ballot confirms the race only. Verify each filing separately."
            ),
            "Check filing version, name, office and period against the [state reports](https://www.directyourdemocracy.com/records/state-filings).",
        ]
        for reason, n in sorted(
            Counter(g["issue"] for g in s["nevada"]["gaps"]).items()
        ):
            lines.append(f"- {reason.replace('_', ' ')} · {n}")
        if a["blocked"]:
            lines.append(
                "State access was paused at collection. Check the next permitted collection or an authorized state export."
            )
    lines += [
        "",
        "## Source coverage",
        "",
        (
            f"{len(state['providers'])} registered sources · {len(changes['added'])} added · {len(changes['removed'])} removed. "
            "Registration covers meeting discovery. Each new payment or filing format needs a tested adapter."
        ),
    ]
    for key, row in s.get("ledgers", {}).items():
        lines.append(
            f"- {key} · {row['status']} · through {row['through'] or 'unknown'}"
        )
    if state["resolved"]:
        lines += ["", "### Resolved since the previous review", ""]
        lines.extend(
            f"- {row['key']} · previously {row['previous']}"
            for row in state["resolved"][:20]
        )
    for key, row in sorted(state["providers"].items()):
        if row["blocking"]:
            lines.append(f"- {key} · {row['state'].replace('_', ' ')}")
    lines += [
        "",
        "[Review source status](https://www.directyourdemocracy.com/data-health)",
        "Private machine review. Missing evidence alone establishes neither wrongdoing nor nonpayment.",
    ]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    os.umask(0o077)
    try:
        root = Path(sys.argv[1])
        report = investigate(root, Path(sys.argv[2]) if len(sys.argv) > 2 else None)
        with (root / "verification.json").open("x", encoding="utf-8") as target:
            json.dump(report, target, ensure_ascii=False)
    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
        print("Private verification failed.", type(error).__name__, file=sys.stderr)
        sys.exit(1)
