"""Offline repair triage. No source text, execution of generated code, or network access."""

import re
from collections import Counter, defaultdict
from datetime import date, timedelta

# The issue code is stable across runs. Reproduction commands are fixed, offline test
# suites and never interpolate titles, provider identifiers or attachment contents.
PLANS = {
    "integrity": (1, "journal", "The evidence journal and current observations disagree.",
                  "Replay the release offline. Compare blocked provider keys and the research counters before any repair.", "engineering_agent"),
    "held_ledger": (1, "payments", "A ledger, distribution or register check was held.",
                    "Replay the previous and current exports. Check row counts, digest, allocation sums and register continuity. Preserve the prior result.", "payment_audit"),
    "held_filings": (1, "filings", "Filing verification or archive validation was held.",
                     "Compare the archived form with its pinned digest and edition. Keep unconfirmed identity links separate.", "filing_audit"),
    "held": (1, "verification", "A verification adapter was held.",
             "Inspect the failed adapter offline and keep the prior dated evidence until a complete check passes.", "verify"),
    "removed": (1, "registry", "Previously registered sources disappeared.",
                "Review the registry diff and confirm retirement or a replacement before closing any source gap.", "verify"),
    "access_pause": (2, "filings", "The state collector reported an access pause.",
                     "Honor the pause. Keep the last verified date and wait for permitted collection or a free official export.", "verify"),
    "board": (2, "calendar", "An official board could not be confirmed.",
              "Verify the body ID, jurisdiction and timezone against the authority. Require a new automatic calendar trial.", "verify"),
    "adapter": (2, "calendar", "An active source has no confirmed parser result.",
                "Check the registry mapping and replay the last official listing as a fixture. Test empty and cancelled meetings separately.", "cloud"),
    "stale": (2, "calendar", "The last confirmed date is stale or missing.",
              "Compare the latest official event ID and local start against the release. Check year rollover and cancellations before refreshing.", "verify"),
    "calendar_fetch": (2, "calendar", "The release lacks a current live calendar confirmation.",
                       "Check the official listing and the last successful response format. Leave prior dates marked historical until confirmed.", "cloud"),
    "calendar_block": (2, "calendar", "Calendar coverage is blocked despite an inconclusive source status.",
                       "Inspect individual board coverage and strict blocking reasons in the calendar audit. Keep launch on hold.", "verify"),
    "extraction": (2, "documents", "A numbered fiscal item may be missing from extraction.",
                   "Compare the source page with parsed item numbers and test the page layout offline. Keep any payment conclusion pending.", "cloud"),
    "no_route": (3, "retrieval", "No readable evidence and no live request recorded.",
                 "Check for an approved source mapping, archived document and intentional access pause. Preserve the host restrictions.", "cloud"),
    "retrieval": (3, "retrieval", "A live attempt produced no readable evidence.",
                  "Inspect the document format offline. Leave retries to the bounded research schedule and respect access pauses.", "cloud"),
    "research": (3, "research", "No matching daily research batch is available.",
                 "Compare the release and Pacific day with the daily checkpoint. Wait for the next scheduled batch.", "cloud"),
}

CALENDAR = {
    "governing_body_unconfirmed": "board",
    **dict.fromkeys(("not_parsed", "source_gap", "adapter_gap", "unobserved"), "adapter"),
    **dict.fromkeys(("stale_latest_meeting", "stale_calendar_review", "unknown_latest_meeting"), "stale"),
    **dict.fromkeys(("retained_after_failed_check", "retained_without_live_dates", "source_failure"), "calendar_fetch"),
}
HELD = {"archive": "held_filings", "nevada": "held_filings", "payments": "held_ledger",
        "register": "held_ledger", "city": "held_ledger", "ledgers": "held_ledger"}


def diagnose(audit, research):
    """Group observed failures and independently replay two checkpoint invariants."""
    counts, examples = Counter(), defaultdict(set)
    missing = dict(status="unavailable", tickets=[], ticketCount=0, researchState="unknown",
                   blockedProviders=None)
    if not isinstance(audit, dict) or not isinstance(audit.get("providers"), dict) or not audit["providers"]:
        return missing
    try:
        today = date.fromisoformat(audit["day"])
    except (ValueError, KeyError, TypeError):
        return missing
    providers = audit["providers"]
    changes = audit.get("providerChanges", {})
    if (not isinstance(audit.get("release"), str) or not audit["release"]
            or not isinstance(audit.get("held"), list) or not isinstance(audit.get("issues"), list)
            or not isinstance(changes, dict) or not isinstance(changes.get("removed", []), list)
            or any(not isinstance(k, str) for k in providers)
            or any(not isinstance(v, dict) or type(v.get("blocking")) is not bool
                   or not isinstance(v.get("state"), str) for v in providers.values())):
        return missing

    def flag(code, provider=None):
        counts[code] += 1
        if (isinstance(provider, str) and provider in providers and
                re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,99}", provider)):
            examples[code].add(provider)

    for name in audit["held"]:
        flag(HELD.get(name, "held") if isinstance(name, str) else "held")
    for _ in changes.get("removed", []):
        flag("removed")
    blocked = {}
    for key, row in providers.items():
        if row["blocking"]:
            flag(CALENDAR.get(row["state"], "calendar_block"), key)
            blocked["provider/" + key] = row["state"]
    # Missing observations remain open historically. Compare current ones only.
    journal = {}
    for issue in audit["issues"]:
        if not isinstance(issue, dict) or not isinstance(issue.get("key"), str):
            return missing
        if issue.get("current") is True:
            if issue["key"].startswith("provider/"):
                journal[issue["key"]] = issue.get("reason")
            elif issue["key"] == "nevada/access" and issue.get("reason") == "access_paused":
                flag("access_pause")
            elif issue["key"].startswith("feed/"):
                flag("held_ledger")
    if journal != blocked:
        flag("integrity")

    state = "missing"
    if isinstance(research, dict):
        if research.get("release") != audit["release"] or research.get("day") != audit["day"]:
            state = "different_snapshot"
        elif (isinstance(research.get("results"), list) and research["results"]
              and all(isinstance(r, dict) and r.get("reviewed") == audit["day"]
                      and isinstance(r.get("gaps"), list) for r in research["results"])):
            state = "current"
        else:
            state = "incomplete"
    if state != "current":
        flag("research")
    else:
        rows = research["results"]
        metrics = research.get("metrics", {})
        # A retry can only be suggested for a future planner slot. Never enqueue
        # requests, bypass a pause, or move a deadline forward.
        tally = dict(reviewed=len(rows), blocked=0, gaps=0)
        for row in rows:
            provider = row.get("provider")
            if row["gaps"]:
                tally["gaps"] += len(row["gaps"])
                flag("extraction", provider)
            if row.get("outcome") != "blocked":
                continue
            tally["blocked"] += 1
            attempts = row.get("attempts")
            if type(attempts) is not int or not 0 <= attempts <= 3:
                flag("integrity")
            elif attempts == 0:
                flag("no_route", provider)
            else:
                flag("retrieval", provider)
            try:
                due = date.fromisoformat(row["due"])
                interval = 3 if row.get("kind") in ("calendar", "meeting", "minutes") else 7
                retries = row["retries"]
                if type(retries) is not int or retries < 0 or due != today + timedelta(
                        days=min(30, interval * 2 ** min(retries, 4))):
                    flag("integrity")
            except (ValueError, TypeError, KeyError, OverflowError):
                flag("integrity")
        if not isinstance(metrics, dict) or any(metrics.get(k) != v for k, v in tally.items()):
            flag("integrity")

    tickets = []
    for code in sorted(counts, key=lambda k: (PLANS[k][0], -counts[k], k)):
        priority, area, problem, action, suite = PLANS[code]
        tickets.append(dict(code=code, area=area, priority=priority, problem=problem,
                            next=action, test=f"python3 -B -m unittest discover -s scripts/research -p test_{suite}.py",
                            count=counts[code], examples=sorted(examples[code])[:3]))
    return dict(status="attention" if tickets else "clear", tickets=tickets, ticketCount=len(tickets),
                researchState=state, blockedProviders=len(blocked))
