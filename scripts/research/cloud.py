"""Build a private batch. The runner never accepts machine findings as verified decisions."""

import datetime as dt
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from planner import (
    daily_target,
    SEED,
    choose,
    fingerprint,
    leads,
    materialize,
    read,
    registry,
)
from evidence import inspect
from finance import investigate


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")


def prioritize_gaps(folder, live, work):
    """Route identity questions into the existing finance slot. Never merge profiles."""
    from filing_audit import key as filing_key

    report = read(folder / "verification.json")
    if not report:
        report = (read(folder / "verification-state.json", {}) or {}).get("previous")
    if not report or report["release"] != live["id"]:
        return
    sections = report["sections"]
    issues = {r["key"]:r["issue"] for r in sections.get("nevada", {}).get("gaps", [])}
    if issues:
        for r in read(folder / "nevada-financial-coverage.json")["records"]:
            c = r["campaignFinance"]
            links = c.get("officialReportLeads", []) + c.get("officialReports", [])
            gaps = {k:issues[k] for k in map(filing_key,links) if k in issues}
            item = work.get("finance-"+r["entityType"]+"-"+r["entityId"])
            if not gaps or not item:
                continue
            item.update(
                filing_gap=True,
                signature=fingerprint([item["signature"],gaps]),
                question=("Check the report version, filing date, printed name, office and quarter. "
                          "Keep totals separate while the filing link is unresolved."),
            )
    # Reopen watched ledger work when a distribution changes, even if the
    # summary total is unchanged. Ignore file ordering and retrieval times.
    for item in work.values():
        ledger = sections.get("ledgers", {}).get(item.get("ledger"))
        if ledger and item.get("watch"):
            item["signature"] = fingerprint([item["signature"],ledger["rowsSha256"]])


def plan(folder):
    state = read(folder / "state.json")
    day = state["today"]
    live = read(folder / "live.json")
    if state.get("prior_checked", "") > live["createdAt"]:
        raise ValueError("older_release")
    data = materialize(folder)
    if (
        len(data["events"]) != live["metrics"]["meetings"]
        or len(data["finance"]) != live["metrics"]["financialEntities"]
    ):
        raise ValueError("release_count_mismatch")
    providers = registry(data, read(SEED / "public-meeting-sources.json"))
    for p in providers:
        state["first"].setdefault(p, day)
    work = leads(data, providers, state["watches"])
    prioritize_gaps(folder, live, work)
    flags = state.get("pending", {})
    previous = set(state["previous_minutes"])
    minutes = [k for k, r in work.items() if r.get("links", {}).get("minutes_url")]
    for k, row in work.items():
        if row["signature"] != state["signatures"].get(k):
            flags[k] = [
                "minutes added" if k in minutes and k not in previous else "changed",
                day,
            ]
    state.update(
        pending=flags,
        release=live["id"],
        prior_checked=live["createdAt"],
        signatures={k: r["signature"] for k, r in work.items()},
        previous_minutes=minutes,
    )
    target = daily_target(
        len(providers), os.environ.get("CIVIC_RESEARCH_DAILY_TARGET", "").strip()
    )
    prior_team = state.pop("agents", {})
    yesterday = (dt.date.fromisoformat(day) - dt.timedelta(days=1)).isoformat()
    focus = None
    if prior_team.get("day") == yesterday:
        focus = prior_team.get("focus", {}).get("research", {}).get("key")
    tasks = choose(
        work, providers, state["first"], flags, state["history"], day, target, focus
    )
    # Include one backlog item on partial days when a local review already filled a slot.
    if len(tasks) < 4:
        covered = {work[k]["provider"] for k in tasks.values()}
        done = {r["key"] for r in state["history"]}
        extra = [
            k
            for k, r in work.items()
            if r.get("watch")
            and r["kind"] != "finance"
            and k not in done
            and k not in tasks.values()
            and r["provider"] not in covered
        ]
        if extra:
            tasks["backlog"] = min(extra, key=lambda k: work[k].get("rank", 20))
    # Reserve one deep read even on a day dominated by access gaps.
    if len(tasks) < target and not any(work[k].get("hashes") for k in tasks.values()):
        touched = {r["key"] for r in state["history"]}
        candidates = [
            k
            for k, r in work.items()
            if r.get("hash_urls")
            and r.get("kind") == "meeting"
            and r.get("day", "") <= day
            and k not in touched
            and k not in tasks.values()
        ]
        if candidates:
            tasks["document"] = max(
                candidates,
                key=lambda k: (
                    bool(work[k]["links"].get("minutes_url")),
                    work[k]["day"],
                    work[k]["fiscal"],
                ),
            )
    if not tasks:
        raise ValueError("empty_batch")
    batch = []
    hashes = []
    for slot, key in tasks.items():
        item = work[key]
        hashes.extend(item.get("hashes", [])[:3])
        refs = investigate(key, item, data)
        batch.append(
            dict(
                key=key,
                item=item,
                slot=slot,
                provider=providers.get(item["provider"], {}),
                refs=refs,
            )
        )
    save(folder / "requests.json", list(dict.fromkeys(hashes))[:10])
    state["metrics"] = dict(
        providers=len(providers),
        dailyTarget=target,
        catalog=len({g for v in providers.values() for g in v["groups"]}),
        coverageComplete=live["coverageComplete"],
    )
    save(folder / "planned.json", dict(state=state, batch=batch))
    print("Research tasks selected", len(batch))


def review(folder, offline=False):
    prepared = read(folder / "planned.json")
    state = prepared["state"]
    day = state["today"]
    prior = {r["key"]: r for r in state["history"]}
    answers = []
    prompts = []
    for job in prepared["batch"]:
        row, key, provider, refs = job["item"], job["key"], job["provider"], job["refs"]
        allowed = {urlsplit(u).hostname for u in provider.get("urls", [])}
        allowed.update(
            [
                "www.fec.gov",
                "www.sec.gov",
                "carsoncity.granicus.com",
                "washoe-nv.legistar.com",
                "www.washoecounty.gov",
                "washoelife.washoecounty.gov",
            ]
        )
        for src in read(SEED / "public-meeting-sources.json"):
            if src["id"] == row["provider"]:
                allowed.update(src.get("allowedHosts", []))
        found, gaps, attempts = inspect(
            folder, row, provider, refs, set(row.get("parsed", [])), allowed, offline
        )
        evidence = found + refs
        # Keep a failed attempt separate from an unchanged document or a release-only comparison.
        status = (
            "source comparison"
            if found
            else "indexed evidence only"
            if refs
            else "blocked"
        )
        if gaps:
            status = "possible extraction gap"
        last = prior.get(key, {})
        content = fingerprint([evidence, gaps])
        same = (
            last.get("content") == content and last.get("signature") == row["signature"]
        )
        retries = (last.get("retries", 0) + 1) if same else 0
        days = min(
            30,
            (3 if row["kind"] in ("minutes", "calendar", "meeting") else 7)
            * 2 ** min(retries, 4),
        )
        due = (dt.date.fromisoformat(day) + dt.timedelta(days=days)).isoformat()
        if evidence and not same and "school" not in row["provider"]:
            prompts.append(
                dict(
                    id=key,
                    kind=row["kind"],
                    text="\n".join(r["text"] for r in evidence)[:3000],
                )
            )
        answers.append(
            dict(
                key=key,
                title=row["title"],
                kind=row["kind"],
                slot=job["slot"],
                provider=row["provider"],
                jurisdiction=row.get("jurisdiction"),
                signature=row["signature"],
                reviewed=day,
                followup=bool(last or row.get("watch")),
                due=due,
                outcome=status,
                content=content,
                retries=retries,
                same=same,
                attempts=attempts,
                sources=evidence,
                gaps=gaps,
                check=row.get("question")
                or "Check the original record, related attachments and subsequent corrections.",
                start=next(iter(row.get("links", {}).values()), None)
                or row.get("primary")
                or next(iter(provider.get("urls", [])), None),
            )
        )
    save(folder / "prompts.json", prompts)
    save(folder / "answers.json", answers)


def plain(s):
    return (
        " ".join(str(s).split())
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("[", "&#91;")
        .replace("]", "&#93;")
    )


def finish(folder):
    state = read(folder / "planned.json")["state"]
    answers = read(folder / "answers.json")
    questions = read(folder / "model.json", {})
    day = state.pop("today")
    run = os.environ.get("GITHUB_RUN_ID", "local-test")
    metrics = state["metrics"]
    metrics.update(
        reviewed=len(answers),
        documents=len(
            {s["sha256"] for a in answers for s in a["sources"] if "sha256" in s}
        ),
        sources=sum(len(a["sources"]) for a in answers),
        blocked=sum(a["outcome"] == "blocked" for a in answers),
        questions=len(questions),
        gaps=sum(len(r["gaps"]) for r in answers),
    )
    lines = [
        "# Private research · " + day,
        "",
        f"Release {state['release']} · {state['prior_checked']}",
        f"{metrics['providers']} registered sources · {metrics['reviewed']} cases · {metrics['documents']} source documents with excerpts · {metrics['blocked']} blocked",
        "",
        "Machine review only. Confirm every vote, identity and transaction in the underlying record. Check publication dates before drawing conclusions.",
    ]
    if not metrics["coverageComplete"]:
        lines += ["", "The published release still has coverage gaps."]
    for row in answers:
        key = row["key"]
        state["pending"].pop(key, None)
        question = questions.get(key)
        if question:
            row["question"] = question
        lines += [
            "",
            f"## {plain(row['title'])} · {row['outcome']}",
            "",
            plain(row["check"]),
        ]
        if row["same"]:
            lines += ["", "The selected evidence is unchanged since the last check."]
        if row["outcome"] == "blocked":
            lines += [
                "",
                "No readable evidence in this pass. The record remains unresolved.",
            ]
        if row["start"] and str(row["start"]).startswith("https://"):
            lines += ["", "Source to check · " + plain(row["start"])]
        for gap in row["gaps"]:
            lines += [
                "",
                f"Possible missed fiscal item {gap['item']} · p. {gap['page']} · {plain(gap['excerpt'])}",
            ]
        for ref in row["sources"]:
            lines += [
                "",
                f"- {plain(ref['locator'])} · {plain(ref['text'])}",
                "  " + plain(ref["url"]),
            ]
        if question:
            lines += ["", "Suggested question · " + plain(question)]
        lines += ["", "Recheck from " + row["due"] + "."]
        state["history"].append(
            {
                k: v
                for k, v in row.items()
                if k not in ("sources", "gaps", "check", "start", "question")
            }
        )
    state.update(day=day, run=run, results=answers, report="\n".join(lines) + "\n")
    save(folder / "next.json", state)
    print(
        "Cases / source excerpts / blocked cases / draft questions",
        len(answers),
        metrics["sources"],
        metrics["blocked"],
        metrics["questions"],
    )


if __name__ == "__main__":
    os.umask(0o077)
    try:
        operation, folder = sys.argv[1:]
        {"plan": plan, "review": review, "finish": finish}[operation](Path(folder))
    except Exception as ex:
        print("Research stage failed.", type(ex).__name__, file=sys.stderr)
        sys.exit(1)
