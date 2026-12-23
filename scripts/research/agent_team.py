"""Coordinate private agents within the existing signed-off research and verification jobs.

No model may set evidence status, execute commands, invent a destination or publish.
"""
from collections import Counter
from datetime import date, datetime, timezone
import json
from pathlib import Path
import os
import sys
import re

from editorial_agent import draft
from engineering_agent import diagnose
from planner import fingerprint, read

# Each role chooses a focus from actual work, never an arbitrary action.
ROLES = ("research", "verification", "editorial", "engineering", "monitoring")
KINDS = ("minutes", "calendar", "spending", "meeting", "finance")
MAX_HOURS = 36


def verification(audit):
    """Recompute the current section digests and distinguish held from missing."""
    snapshots = audit["snapshots"]
    sections = audit["sections"]
    required = {"ledgers", "city", "payments", "nevada"}
    invalid = []
    for name in sorted(required | set(sections)):
        snap = snapshots.get(name, {})
        if (name not in sections or snap.get("day") != audit["day"]
                or snap.get("release") != audit["release"]
                or snap.get("digest") != fingerprint(sections[name])):
            invalid.append(name)
    current = Counter()
    for item in audit["issues"]:
        if item["current"]:
            group = item["key"].split("/")[0]
            current[group if group in {"provider", "filing", "nevada", "ledger", "clearance",
                                        "purchase", "register", "feed"} else "other"] += 1
    return {
        "status": "held" if invalid or audit["held"] else "checked",
        "incompleteSections": sorted(set(invalid + audit["held"])),
        "open": len(audit["issues"]), "current": dict(current),
        "unobserved": len(audit["issues"]) - sum(current.values()),
        "resolved": len(audit["resolved"]), "changed": len(audit["changed"]),
    }


def research_batch(research, audit):
    """Bind notes to their release. A link without a retrieved page is not a document."""
    if not research or research.get("day") != audit["day"] or research.get("release") != audit["release"]:
        return dict(status="waiting", cases=0, queue=[], documents=0, attempts=0, selections=0)
    rows = research["results"]
    seen = set()
    queue = []
    attempts = 0
    selections = 0
    documents = set()
    for row in rows:
        if (row["reviewed"] != audit["day"] or row["key"] in seen or row["kind"] not in KINDS
                or row["content"] != fingerprint([row["sources"], row["gaps"]])
                or type(row["attempts"]) is not int or not 0 <= row["attempts"] <= 3
                or date.fromisoformat(row["due"]) <= date.fromisoformat(audit["day"])):
            raise ValueError("research_integrity")
        seen.add(row["key"])
        attempts += row["attempts"]
        selections += bool(row.get("question"))
        for ref in row["sources"]:
            if re.fullmatch("[0-9a-f]{64}", ref.get("sha256", "")):
                documents.add(ref["sha256"])
        issue = {"blocked": "unreadable", "indexed evidence only": "original needed",
                 "possible extraction gap": "check parsing", "source comparison": "review source"}[row["outcome"]]
        queue.append(dict(kind=row["kind"], due=row["due"], need=issue,
                          case=fingerprint(row["key"])[:16]))
    queue.sort(key=lambda item: (item["due"], item["case"]))
    return dict(status="reviewed" if rows else "waiting", cases=len(rows), documents=len(documents),
                attempts=attempts, selections=selections, queue=queue)


def monitoring(audit, live, batch):
    stamp = datetime.fromisoformat(live["createdAt"].replace("Z", "+00:00"))
    age = (datetime.fromtimestamp(audit["started"] / 1000, timezone.utc) - stamp).total_seconds() / 3600
    providers = audit["providers"]
    alerts = []
    if age < 0 or age > MAX_HOURS:
        alerts.append("release_clock")
    if live.get("coverageComplete") is not True:
        alerts.append("partial_coverage")
    blocked = sum(x["blocking"] is not False for x in providers.values())
    if blocked:
        alerts.append("source_gaps")
    if audit["held"]:
        alerts.append("verification_held")
    if batch["status"] != "reviewed":
        alerts.append("batch_pending")
    if batch["cases"] > 10 or batch["selections"] > 6:
        alerts.append("workload_limit")
    return dict(status="attention" if alerts else "current", alerts=alerts,
                releaseAgeHours=round(age, 1), providers=len(providers), blocked=blocked,
                observedPaidModelCalls=0, audience="unmeasured")


def focus_options(team):
    # A short, private menu from current observations. No text copied from a source.
    pending = Counter(r["kind"] for r in team["research"]["queue"] if r["need"] != "review source")
    verify = team["verification"]
    return {
        "research": [(k, f"Revisit {n} {k} cases needing evidence") for k, n in pending.most_common()],
        "verification": [(k, f"Reconcile {n} open {k} observations") for k, n in
                         Counter(verify["current"]).most_common()],
        "editorial": [(row["sha256"], row["question"]) for row in team["editorial"]["drafts"]],
        "engineering": [(row["code"], row["problem"]) for row in team["engineering"]["tickets"]
                        if row["priority"] == team["engineering"]["tickets"][0]["priority"]],
        "monitoring": [(code, code.replace("_", " ")) for code in team["monitoring"]["alerts"]],
    }


def coordinate(audit, live, research=None, recommendations=None):
    if (not re.fullmatch("[0-9a-f]{64}", audit["release"]) or audit["release"] != live["id"]
            or audit["createdAt"] != live["createdAt"] or not audit["providers"]):
        raise ValueError("mismatched_release")
    checked = verification(audit)
    batch = research_batch(research, audit)
    repairs = diagnose(audit, research)
    monitor = monitoring(audit, live, batch)
    if checked["status"] == "held" and "verification_held" not in monitor["alerts"]:
        monitor["alerts"].append("verification_held")
        monitor["status"] = "attention"
    # An incomplete input can never be turned into a publishable or current claim.
    unsafe = (checked["status"] == "held" or repairs["status"] == "unavailable"
              or any(t["code"] == "integrity" for t in repairs["tickets"])
              or {"release_clock", "workload_limit"}.intersection(monitor["alerts"]))
    editorial = draft(research, {**audit, "held": ["review"]} if unsafe else audit)
    team = dict(release=audit["release"], day=audit["day"], research=batch, verification=checked,
                engineering=repairs, monitoring=monitor, editorial=editorial, focus={})
    for role, options in focus_options(team).items():
        if not options:
            continue
        chosen = (recommendations or {}).get(role)
        if not isinstance(chosen, str) or chosen not in dict(options):
            selected, method = options[0][0], "rules"
        else:
            selected, method = chosen, "model"
        team["focus"][role] = dict(key=selected, method=method, action=dict(options)[selected])
    return team


def current_audit(folder):
    return read(folder / "verification.json") or read(folder / "verification-state.json", {}).get("previous")


def propose(folder, select):
    """Optional CPU-model step using only local structured signals and bounded choices."""
    audit = current_audit(folder)
    answers = read(folder / "answers.json")
    if not audit:
        return
    if answers:
        state = read(folder / "planned.json")["state"]
        research = dict(day=state["today"], release=state["release"], results=answers,
                        metrics=dict(reviewed=len(answers), blocked=sum(a["outcome"] == "blocked" for a in answers),
                                     gaps=sum(len(a["gaps"]) for a in answers)))
    else:
        research = read(folder / "state.json")
    team = coordinate(audit, read(folder / "live.json"), research)
    choices = {}
    for role, options in focus_options(team).items():
        if len(options) < 2:
            continue
        menu = {chr(65 + n): value for n, (_, value) in enumerate(options[:10])}
        chosen = select(role, menu)
        if isinstance(chosen, str) and chosen in menu:
            choices[role] = options[ord(chosen) - 65][0]
            tmp = folder / "focus.tmp"
            tmp.write_text(json.dumps(choices), encoding="utf-8")
            tmp.replace(folder / "focus.json")


def report(t):
    r, v, e, g, m = (t[k] for k in ROLES)
    lines = [
        "## Private agent review", "",
        f"Research reviewed {r['cases']} cases with {r['documents']} distinct cited documents and "
        f"{r['attempts']} public retrieval attempts. Batch status is {r['status']}.",
        f"Verification is {v['status']}. {v['open']} open items include {v['unobserved']} without a new observation. "
        f"{v['resolved']} closed with evidence.",
        f"Monitoring found {m['blocked']} blocked sources among {m['providers']}. "
        f"The release was {m['releaseAgeHours']} hours old at verification. "
        "This job uses no paid model API. Audience size and total hosting costs are unmeasured.",
        f"Editorial prepared {len(e['drafts'])} private drafts. {e['held']} cases were held.",
        f"Engineering prepared {len(g['tickets'])} repair plans.", "",
    ]
    if v["incompleteSections"]:
        lines += ["Some checks did not finish. Keep previously confirmed evidence dated.", ""]
    if m["alerts"]:
        lines += ["Monitoring flags include " + ", ".join(k.replace("_", " ") for k in m["alerts"]) + ".", ""]
    for name, choice in t["focus"].items():
        lines.append(f"- {name.title()} ({choice['method']}) — {choice['action']}")
    for row in r["queue"]:
        lines += ["", f"Research case {row['case']} ({row['kind']}) needs a check on or after {row['due']}. "
                   f"Next step is {row['need']}."]
    for ticket in g["tickets"]:
        lines += ["", f"### {ticket['area'].title()} review ({ticket['count']})",
                  "", ticket["problem"] + " " + ticket["next"], "", "`" + ticket["test"] + "`"]
        if ticket["examples"]:
            lines.append("Examples include " + ", ".join(ticket["examples"]) + ".")
    for item in e["drafts"]:
        lines += ["", "### Draft for review — " + item["title"], "", item["brief"], "",
                  item["question"], "", item["followup"], "", item["locator"], item["url"]]
    return "\n".join(lines) + "\n"


def attach(target, audit, live, research, recommendations=None):
    team = coordinate(audit, live, research, recommendations)
    target["agents"] = team
    target["report"] += "\n" + report(team)
    # Only bounded counts cross the public workflow log boundary.
    print("Private agents completed. Roles / reviewed / open / drafts / repair plans / alerts / AI priorities",
          len(ROLES), team["research"]["cases"], team["verification"]["open"],
          len(team["editorial"]["drafts"]), team["engineering"]["ticketCount"],
          len(team["monitoring"]["alerts"]), sum(x["method"] == "model" for x in team["focus"].values()))


def process(folder, phase):
    target_name = {"release": "verification.json", "daily": "next.json"}[phase]
    path = folder / target_name
    target = read(path)
    if "agents" in target:
        raise ValueError("duplicate_agent_review")
    audit = target if phase == "release" else current_audit(folder)
    research = target if phase == "daily" else read(folder / "state.json")
    attach(target, audit, read(folder / "live.json"), research, read(folder / "focus.json", {}))
    staging = path.with_suffix(".agents.tmp")
    with staging.open("x", encoding="utf-8") as out:
        json.dump(target, out, ensure_ascii=False)
    staging.replace(path)
    if (target["agents"]["verification"]["incompleteSections"] and not audit["held"]
            or "workload_limit" in target["agents"]["monitoring"]["alerts"]
            or target["agents"]["engineering"]["status"] == "unavailable"
            or any(t["code"] == "integrity" for t in target["agents"]["engineering"]["tickets"])):
        (folder / "agents-held").touch(mode=0o600)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        process(Path(sys.argv[2]), sys.argv[1])
    except Exception as error:
        # The caller saves the original journal first, then reports this failure.
        print("Agent review unavailable.", type(error).__name__, file=sys.stderr)
        sys.exit(1)
