"""Plan a bounded round of evidence checks from an authenticated release."""

import collections
import datetime as dt
import json
import hashlib
import re
from pathlib import Path
from zoneinfo import ZoneInfo

PACIFIC = ZoneInfo("America/Los_Angeles")
SEED = Path(__file__).resolve().parents[2] / "data/seed"


def read(path, default=None):
    return json.loads(path.read_bytes()) if path.exists() else default


def fingerprint(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()


def materialize(folder):
    def get(name):
        return read(folder / (name + ".json"))

    coverage = get("nevada-jurisdiction-meeting-coverage")
    providers = {
        r["providerId"]: dict(
            name=r["providerName"],
            jurisdiction=r["jurisdiction"],
            urls=r["configuredUrls"],
            groups=r["requirementIds"],
        )
        for r in coverage["providerRows"]
        if r["sourceConfigured"]
    }
    calendar = {
        x["providerId"]: {
            k: x.get(k) for k in ("status", "strictBlocking", "nextAction")
        }
        for x in get("upcoming-meeting-coverage-audit")["rows"]
    }
    bodies = {x["id"]: x["seed_source_id"] for x in get("public-meeting-bodies")}
    topic = collections.defaultdict(list)
    for i in get("public-meeting-items-runtime"):
        topic[i["meeting_id"]].append(i)
    events = {}
    for e in get("events-runtime"):
        items = topic.get(e["id"], [])
        urls = {
            k: e[k]
            for k in (
                "minutes_url",
                "agenda_url",
                "packet_url",
                "video_url",
                "transcript_url",
            )
            if e.get(k)
        }
        hashes = sorted(
            {r["source_document_hash"] for r in items if r.get("source_document_hash")}
        )
        date = dt.datetime.fromisoformat(e["meeting_date"])
        day = (date.astimezone(PACIFIC) if date.tzinfo else date).date().isoformat()
        # Retain the original timestamp so calendar-only dates and local times can be checked.
        events[e["id"]] = dict(
            provider=bodies.get(e["public_body_id"]),
            title=e["title"],
            body=e["governing_body"],
            day=day,
            timestamp=e["meeting_date"],
            links=urls,
            other=e.get("source_urls", [])[:6],
            hashes=hashes,
            item_count=len(items),
            parsed=sorted(
                {
                    str(i["item_number"]).strip(". ")
                    for i in items
                    if i.get("item_number")
                }
            ),
            hash_urls={
                i["source_document_hash"]: i["source_url"]
                for i in items
                if i.get("source_document_hash") and i.get("source_url")
            },
            fiscal=any(
                re.search(
                    r"\$[\d,]+|\b(contract|grant|invoice|appropriation|award|purchase order)\b",
                    " ".join(
                        str(i.get(k) or "")
                        for k in ("title", "source_snippet", "fiscal_impact_summary")
                    ),
                    re.I,
                )
                for i in items
            ),
            signature=fingerprint([e["meeting_date"], e["title"], urls, hashes]),
        )
    finance = {}
    for r in get("nevada-financial-coverage")["records"]:
        c = r["campaignFinance"]
        snap = c.get("snapshot") or {}
        row = {
            k: r.get(k)
            for k in ("name", "office", "jurisdiction", "entityType", "electionYear")
        }
        row.update(
            status=c.get("status"),
            primary=c.get("primarySourceUrl"),
            aggregate=c.get("aggregateSourceUrl"),
            cycle=snap.get("cycleYear"),
            period=snap.get("reportingPeriod"),
            raised=snap.get("totalRaised"),
            spent=snap.get("totalSpent"),
            leads=[
                t for t in snap.get("topContributors", []) if t.get("type") == "ENTITY"
            ],
        )
        key = "finance-" + r["entityType"] + "-" + r["entityId"]
        row["signature"] = fingerprint(row)
        finance[key] = row
    return dict(
        providers=providers,
        calendar=calendar,
        events=events,
        finance=finance,
        financial_checks=get("nevada-financial-records-runtime"),
    )


SLOTS = ("follow-up", "finance", "change", "rotation")
CARSON = "carson-city-board-of-supervisors"
WASHOE = "washoe-county-commission"


def registry(data, sources):
    providers = dict(data["providers"])
    for p in sources:
        key = p["id"]
        if not p.get("active", True):
            providers.pop(key, None)
            continue
        old = providers.get(key, {})
        urls = [
            p.get(k)
            for k in (
                "meetingIndexUrl",
                "minutesArchiveUrl",
                "agendaArchiveUrl",
                "packetArchiveUrl",
                "sourceUrl",
                "website",
            )
        ]
        providers[key] = dict(
            name=p["name"],
            jurisdiction=p["jurisdiction"],
            groups=sorted(
                set(p.get("coverageJurisdictionIds", [])) | set(old.get("groups", []))
            ),
            urls=list(dict.fromkeys(u for u in old.get("urls", []) + urls if u)),
        )
    return providers


def leads(data, providers, previous_watches):
    work = {}
    for p, source in providers.items():
        cal = data["calendar"].get(p, {})
        work["archive-" + p] = dict(
            provider=p,
            title=source["name"],
            kind="calendar",
            question="Check the public calendar, clerk archive and latest packet against the release.",
            calendar=cal,
            signature=fingerprint(
                [source, cal.get("status"), cal.get("strictBlocking")]
            ),
        )
    for key, item in data["events"].items():
        if item["provider"] in providers:
            work[key] = dict(**item, kind="meeting")
    for key, item in data["finance"].items():
        work[key] = dict(
            **item,
            provider="finance-" + item["jurisdiction"],
            kind="finance",
            title=" · ".join(str(item[x]) for x in ("name", "office", "jurisdiction")),
        )
    checks = data["financial_checks"]
    probes = checks["probes"]["sources"]
    watches = dict(previous_watches)
    for row in read(SEED / "carson-minutes-watch.json", {}).get("pending", []):
        key = "carson-watch-" + row["day"]
        if any(key in case.get("probes", []) for case in watches.values()):
            continue
        watches.setdefault(
            key,
            dict(
                provider="carson-city-school-district"
                if "School" in row["body"]
                else CARSON,
                kind="minutes",
                title=row["day"] + " · " + row["body"],
                question=row["note"],
                clip=row["clip"],
                probes=[key],
                seed="data/seed/carson-minutes-watch.json",
            ),
        )
    for key, item in watches.items():
        if key in work:
            raise ValueError("Duplicate key " + key)
        target = data["events"].get(item.get("event"), {})
        hints = {k: probes.get(k) for k in item.get("probes", [])}
        if item.get("ledger"):
            section = checks.get(item["ledger"], {})
            ledger = section.get("data") or {}
            hints.update(
                state=section.get("status"),
                grants=ledger.get("grantLinks"),
                added=ledger.get("added"),
            )
        work[key] = dict(
            **item,
            watch=True,
            signals=hints,
            links=target.get("links", {}),
            hashes=target.get("hashes", []),
            parsed=target.get("parsed", []),
            hash_urls=target.get("hash_urls", {}),
            signature=fingerprint([item, hints, target.get("signature")]),
        )
    return work


def daily_target(count, override=""):
    if override and override not in {str(n) for n in range(4, 11)}:
        raise ValueError("daily_target_out_of_range")
    return int(override) if override else min(10, 4 + count // 20)


def choose(work, providers, first, changes, history, today, target=4, focus=None):
    latest = {x["key"]: x for x in history}
    out = {
        x["slot"]: x["key"]
        for x in history
        if x["reviewed"][:10] == today and x.get("slot") in SLOTS
    }
    used = {x["provider"] for x in history if x["reviewed"][:10] == today}
    last = {x["provider"]: x["reviewed"] for x in history if x["kind"] != "finance"}
    reviewed_groups = {
        x.get("jurisdiction"): x["reviewed"] for x in history if x["kind"] == "finance"
    }
    acted = {x["key"] for x in history if x["reviewed"][:10] == today}

    def changed(k):
        return (
            (latest[k]["signature"] != work[k]["signature"])
            if k in latest
            else k in changes
        )

    def due(k):
        if k in acted:
            return False
        if k not in latest:
            return work[k].get("due", today) <= today
        if changed(k):
            return True
        return bool(latest[k].get("due") and latest[k]["due"] <= today)

    pool = [k for k in work if due(k)]

    def follow_rank(k):
        item = work[k]
        # A pending first review ages from discovery. Keeping it at 'today' starves older gaps.
        waiting = item.get("due") or first.get(item["provider"], today)[:10]
        return (
            not changed(k),
            latest.get(k, {}).get("due") or waiting,
            item.get("rank", 20),
            last.get(item["provider"], ""),
            k,
        )

    def priority(k):
        item = work[k]
        p = item["provider"]
        # Always give incoming documents, new jurisdictions and newly linked minutes a way in.
        if p not in last and first.get(p, "") > min(first.values(), default=today):
            weight = 1
        elif changed(k) and changes.get(k, [None])[0] == "minutes added":
            weight = 2
        elif changed(k):
            weight = 3
        elif item.get("calendar", {}).get("strictBlocking"):
            weight = 4
        elif (
            item.get("links", {}).get("minutes_url")
            and item.get("day", "")
            >= (dt.date.fromisoformat(today) - dt.timedelta(days=90)).isoformat()
        ):
            weight = 5
        elif item.get("fiscal"):
            weight = 6
        elif item["kind"] == "meeting" and item.get("links"):
            weight = 7
        else:
            weight = 8
        day = dt.date.fromisoformat(item.get("day") or today)
        diff = (dt.date.fromisoformat(today) - day).days
        return (
            weight,
            last.get(p, ""),
            diff < -7,
            abs(diff),
            not bool(item.get("links", {}).get("minutes_url")),
            not item.get("fiscal"),
            item["kind"] == "calendar",
            k,
        )

    for slot in SLOTS:
        if slot in out:
            continue
        if slot == "follow-up":
            keys = [
                k
                for k in pool
                if work[k]["kind"] != "finance"
                and (work[k].get("watch") or k in latest)
            ]
            order = follow_rank
        elif slot == "finance":
            keys = [k for k in pool if work[k]["kind"] == "finance"]
            last_finance = next(
                (x for x in reversed(history) if x.get("slot") == "finance"), {}
            )
            want_open = not last_finance.get("followup")

            def order(k):
                v = work[k]
                # Alternate unresolved named leads with wider filing research.
                pending = v.get("watch") or k in latest
                return (
                    not changed(k),
                    bool(pending) != want_open,
                    not v.get("filing_gap"),
                    follow_rank(k)
                    if pending
                    else (
                        reviewed_groups.get(v.get("jurisdiction"), ""),
                        not any(
                            re.search(
                                r"\b(LLC|trust|partners|inc)\b",
                                str(t.get("name")),
                                re.I,
                            )
                            for t in v.get("leads", [])
                        ),
                        v.get("status") == "derived_totals",
                        k,
                    ),
                )
        else:
            keys = [
                k
                for k in pool
                if work[k]["kind"] in ("calendar", "meeting")
                and not work[k].get("watch")
                and (k not in latest or changed(k))
            ]
            if slot == "rotation":
                keys = [k for k in keys if work[k]["provider"] in providers]

                def order(k):
                    has_doc = bool(work[k].get("links"))
                    return (last.get(work[k]["provider"], ""), not has_doc, priority(k))
            else:
                order = priority
        if not keys:
            continue
        if slot in ("change", "rotation"):
            keys = [k for k in keys if work[k]["provider"] not in used] or keys
        key = min(keys, key=order)
        out[slot] = key
        used.add(work[key]["provider"])
        pool.remove(key)
    # Fill spare capacity without copying one workflow or ledger per jurisdiction.
    # Preserve the four core slots. Select the least recently visited providers first.
    used_groups = {
        work[k].get("jurisdiction")
        for k in out.values()
        if k in work and work[k]["kind"] == "finance"
    }
    remaining = max(0, target - len(out))
    for i in range(remaining):
        visits = [
            k
            for k in pool
            if work[k]["provider"] in providers
            and work[k]["provider"] not in used
            and work[k]["kind"] != "finance"
        ]
        money = [
            k
            for k in pool
            if work[k]["kind"] == "finance"
            and work[k].get("jurisdiction") not in used_groups
        ]
        if money and (i % 3 == 1 or not visits):
            key = min(
                money,
                key=lambda k: (
                    not changed(k),
                    k in latest,
                    reviewed_groups.get(work[k].get("jurisdiction"), ""),
                    not bool(work[k].get("leads")),
                    k,
                ),
            )
            used_groups.add(work[key].get("jurisdiction"))
            label = "filing"
        elif visits:
            want_pdf = not any(
                work[k].get("hash_urls") for k in out.values() if k in work
            )

            def rank(k):
                r = work[k]
                return (
                    want_pdf and not r.get("hash_urls"),
                    last.get(r["provider"], ""),
                    not changed(k),
                    not (r.get("watch") or k in latest),
                    # Only break ties in spare capacity. Never override due times or required slots.
                    r["kind"] != focus,
                    not r.get("links"),
                    priority(k),
                )

            key = min(visits, key=rank)
            label = "provider"
        else:
            break
        out[f"{label}-{i + 1}"] = key
        used.add(work[key]["provider"])
        pool.remove(key)
    return {slot: k for slot, k in out.items() if k not in acted}
