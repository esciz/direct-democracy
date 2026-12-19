"""Private research cross-references from reviewed public records. No network or writes."""

from collections import Counter
from datetime import date
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

SEED = Path(__file__).resolve().parents[2] / "data/seed"
RECORDS = "nevada-records-dec-2026"
LEDGER = {
    "washoe": "https://washoecounty.spending.socrata.com/api/ledger.csv",
    "carson": "https://carsoncity.spending.socrata.com/api/ledger.csv",
}


def _read(name):
    try:
        raw = (SEED / (name + ".json")).read_bytes()
        obj = json.loads(raw)
        if isinstance(obj, dict):
            return obj, hashlib.sha256(raw).hexdigest()
    except (OSError, ValueError):
        pass
    return {}, None


def _money(n):
    return f"${Decimal(n) / 100:,.2f}" if type(n) is int else "amount unknown"


def _entity(add, gift, records, registry):
    name = gift["name"]
    links = records.get("filings", {}).get(name, [])
    company = next(
        (c for c in registry.get("companies", []) if name in c.get("labels", [])), None
    )
    for i, url in enumerate(links[:2]):
        row = (
            company
            if not i
            else next(
                (
                    m
                    for m in registry.get("management", [])
                    if company and company.get("next") == m.get("id")
                ),
                None,
            )
        )
        if not row:
            add(
                url,
                f"Registry lead · {name}",
                "Name match only. Legal identity, ownership and source of funds remain unverified.",
            )
            continue
        people = ", ".join(row.get("officers") or [row.get("officer", "")])
        updated = row.get("updated")
        if row.get("officerDates"):
            people = ", ".join(
                f"{person} ({stamp})"
                for person, stamp in zip(row["officers"], row["officerDates"])
            )
        add(
            url,
            f"Registry · {row['name']} · {row['id']}",
            f"{row['role']} listing · {people}. Update {updated}. Check roles as of {gift['date']}. "
            "A registry listing alone cannot identify the payer or beneficial owner.",
        )


def _campaign(add, key, item, records, runtime):
    review, _ = _read("nevada-filing-review")
    coverage, _ = _read("nevada-records-coverage")
    registry, _ = _read("nevada-company-roles")
    profiles = coverage.get("profiles", [])
    identity = next(
        (r for r in profiles if key == "finance-candidate-" + r["id"]), None
    )
    title = item.get("title", "")
    name = item.get("candidate") or item.get("name") or title.split(" · ")[0]
    primary = item.get("primary")
    if primary and re.match(r"https://[a-z0-9.-]+\.gov/", primary, re.I):
        add(
            primary,
            f"Official search · {name}",
            f"{item.get('office', '')} · {item.get('jurisdiction', '')}. "
            "A search route alone establishes no period totals or itemized gifts.",
        )
    if (item.get("jurisdiction") or "Washoe County") not in (
        "Washoe County",
        "Washoe County, Nevada",
    ):
        return
    subject = identity or next(
        (p for p in profiles if p.get("candidate") == name), None
    )
    if subject and item.get("office") and subject.get("office") != item["office"]:
        return
    # Reviewed amendment pairs are keyed by case. The exact filing URL and receipt day must agree.
    pairs = {
        tag: pair
        for tag, pair in review.items()
        if isinstance(pair, dict) and pair.get("amended")
    }
    pair = next((v for tag, v in pairs.items() if key.startswith(tag + "-")), None)
    stamp = re.search(r"\b\d{4}-\d{2}-\d{2}\b", key)
    day = item.get("day") or (stamp.group() if stamp else None)
    if not subject and not (pair and day):
        return
    candidate = subject["candidate"] if subject else None
    q = re.search(r"\bq([1-4])\b", f"{key} {title}", re.I)
    year = re.search(r"\b20\d\d\b", key)
    cycle = (
        year.group()
        if year
        else str(item.get("electionYear") or item.get("cycle") or "")
    )
    reports = []
    for i, r in enumerate(records.get("reports", [])):
        if candidate and r["candidate"] != candidate:
            continue
        if pair and pair["amended"] != r["url"]:
            continue
        if identity and r.get("scope") == "Other office":
            continue
        if cycle and cycle not in r["period"]:
            continue
        if q and f"(Report {q.group(1)})" not in r["period"]:
            continue
        reports.append((i, r))
    for i, c in enumerate(review.get("commission", [])):
        if c["candidate"] != candidate or i >= len(records.get("indexes", [])):
            continue
        index = records["indexes"][i]
        if c.get("forms") != len(index.get("forms", [])):
            continue
        status = (
            runtime.get("probes", {}).get("sources", {}).get(f"filing-{i}", "unknown")
        )
        note = (
            "Requested quarter absent from reviewed forms. This does not establish nonfiling."
            if q and not reports
            else "Check filing dates and amendments before comparing periods."
        )
        add(
            index.get("url"),
            f"State filing index · {candidate}",
            f"{c['forms']} forms indexed at {review.get('checkedOn')}. Latest probe {status}. {note}",
        )
    for i, report in reversed(reports):
        amendments = next(
            (v for v in pairs.values() if v["amended"] == report["url"]), {}
        )
        gifts = [
            g
            for g in records.get("gifts", [])
            if g.get("report") == i and (not day or g["date"] == day)
        ]
        if day and not gifts:
            continue
        if (
            day
            and pair
            and (
                len(gifts) != 1
                or not gifts[0]["name"]
                .casefold()
                .startswith(key.split("-")[0].casefold() + " ")
            )
        ):
            continue
        label = f"{report['candidate']} · {report['period']}"
        amended = "amendment" if report.get("amended") else "selected filing"
        add(
            report["url"],
            label,
            f"{report['office']} · {amended} filed {report['filed']}. "
            f"Period receipts {_money(report['raised'])}, expenses {_money(report['spent'])}. Keep amendments and original totals separate.",
        )
        add(
            amendments.get("original"),
            label + " · original",
            "Compare office and schedule with the selected amendment. Do not count both versions.",
        )
        add(
            amendments.get("index"),
            label + " · index",
            "State filing history for checking later amendments.",
        )
        for gift in sorted(gifts, key=lambda g: -g["cents"])[:3]:
            add(
                report["url"],
                f"{label} · row {gift['row']}, entry {gift['entry']}",
                f"{gift['date']} · {gift['type']} · {gift['name']} · {_money(gift['cents'])}. Included in this form.",
            )
            if day:
                add(
                    amendments.get("contributor"),
                    "State contributor record",
                    "Check legal identity independently before attributing the receipt to another entity or person.",
                )
            _entity(add, gift, records, registry)


def _probable(link, award, latest):
    try:
        return (
            bool(award.get("vendor"))
            and re.fullmatch(r"\d{1,18}", link["doc"])
            and 0
            < (
                date.fromisoformat(link["posted"]) - date.fromisoformat(award["day"])
            ).days
            <= 90
            and date.fromisoformat(link["posted"])
            <= date.fromisoformat(link["cleared"])
            <= date.fromisoformat(latest)
        )
    except (TypeError, ValueError, KeyError):
        return False


def _county(add, item, day, records, ledger):
    title = item.get("title", "")
    links = ledger.get("grantLinks", {})
    counts = Counter(row.get("doc") for row in links.values())
    for index, grant in enumerate(records.get("followups", [])):
        if (
            not day
            or grant["day"] != day
            or (item.get("item") and item["item"] != grant["item"])
        ):
            continue
        label = f"{day} · {grant['item']} · {grant['title']}"
        add(
            grant["source"],
            label,
            f"District {grant['district']} allocation {_money(grant['approved'])} in the county summary. Verify the vote in clerk minutes.",
        )
        link = links.get(str(index), {})
        if _probable(link, grant, ledger.get("latest")) and counts[link["doc"]] == 1:
            add(
                LEDGER["washoe"],
                f"{grant['title']} · document {link['doc']}",
                f"Possible match posted {link['posted']}, clearing date {link['cleared']}. A voucher or common award ID is still needed to attribute the payment.",
            )
        elif grant.get("agenda"):
            add(
                grant["agenda"],
                label + " · staff file",
                "No verified ledger link in this comparison. Payment remains unknown.",
            )
    for row in records.get("grants", []):
        if (
            day
            and row["day"] == day
            and (not item.get("item") or item["item"] == row["item"])
        ):
            add(
                row.get("minutes") or row.get("source"),
                f"{day} · {row['item']}",
                row["supplier"] + " · check the approval against the signed minutes.",
            )
            add(
                LEDGER["washoe"],
                f"Document {row['doc']} · {row['posted']}",
                f"{row['supplier']} · {_money(row['cents'])} posted. No shared award ID. Attribution remains provisional.",
            )
    for row in records.get("invoices", []):
        if not (row["invoice"] in title or row["title"].casefold() in title.casefold()):
            continue
        add(
            row["portal"],
            f"{row['company']} · invoice {row['invoice']}",
            f"Invoice {_money(row['invoiceCents'])}. {row['status']}.",
        )
        docs = ", ".join(r["doc"] for r in row["lines"])
        net = sum(r["cents"] for r in row["lines"])
        add(
            LEDGER["washoe"],
            "Accounting documents · " + docs,
            f"Selected signed postings net {_money(net)}. Check offsets and separate settlement.",
        )


def _city(add, item, records, ledger):
    title = item.get("title", "").casefold()
    rows = records.get("payments", [])
    selected = [
        r
        for r in rows
        if r["project"].casefold() in title
        or r["supplier"].casefold() in title
        or (r.get("contract") and r["contract"] in title)
    ]
    if (
        not selected
        and item.get("ledger") == "carson"
        and item.get("kind") == "spending"
    ):
        selected = rows
    for r in selected:
        extra = ledger.get("added", {}).get(r["project"], [])
        add(
            r["approval"],
            r["project"] + " · authorization",
            f"Reviewed limit {_money(r['limit'])}. {r['note']}",
        )
        ids = ", ".join(dict.fromkeys(row["doc"] for row in r["evidence"]))[:90]
        note = f"Reviewed postings {_money(r['paid'])} as of {records.get('asOf')}. "
        if ledger:
            note += f"Ledger through {ledger['latest']}. {len(extra)} additional lines to check separately. "
        add(
            LEDGER["carson"],
            f"{r['project']} · documents {ids}",
            note + "Reconcile credits and scope before interpreting the difference.",
        )


def _compare_entities(add, key, row, inventory):
    """Keep aggregate names as leads. A repeated name is not an identity or an additional receipt."""
    if not row.get("aggregate"):
        return

    def names(source):
        return {
            " ".join(x["name"].casefold().split()): x["name"]
            for x in source.get("leads", [])
            if x.get("type") == "ENTITY"
            and isinstance(x.get("name"), str)
            and len(x["name"]) > 3
        }

    for label, name in list(names(row).items())[:3]:
        add(
            row["aggregate"],
            f"Aggregate lead · {name}",
            f"{row.get('name')} · {row.get('period') or 'period unclear'}. Check the itemized filing before treating this as a receipt.",
        )
        for other, match in inventory.items():
            if (
                other == key
                or not match.get("aggregate")
                or match["aggregate"] == row["aggregate"]
            ):
                continue
            if not match.get("jurisdiction") or match["jurisdiction"] == row.get(
                "jurisdiction"
            ):
                continue
            if label in names(match):
                add(
                    match["aggregate"],
                    f"Same reported name · {name}",
                    f"{match.get('name')} · {match['jurisdiction']} · {match.get('period') or 'period unclear'}. Check legal identity and period independently. No amounts combined.",
                )
                break


def investigate(key: str, item: dict, data: dict) -> list[dict]:
    """Find up to ten specific source references. Unmatched subjects yield no claims."""
    refs = []

    def add(url, locator, text):
        if not url or len(refs) >= 10:
            return
        try:
            parsed = urlsplit(url)
            if (
                parsed.scheme != "https"
                or not parsed.hostname
                or parsed.username is not None
                or re.search(
                    r"(?i)[?&](token|key|sig|access_token|x-amz-signature)=", url
                )
            ):
                return
        except ValueError:
            return
        ref = dict(url=url, locator=locator, text=text)
        if ref not in refs:
            refs.append(ref)

    records, digest = _read(RECORDS)
    runtime = data.get("financial_checks") or {}
    if not digest or runtime.get("schema") != 1 or runtime.get("seed") != digest:
        runtime = {}  # A different snapshot can point to a different award at the same row number.
    if item.get("kind") == "finance" or key.startswith("finance-"):
        _campaign(
            add, key, {**data.get("finance", {}).get(key, {}), **item}, records, runtime
        )
        _compare_entities(add, key, item, data.get("finance", {}))
    else:
        event = data.get("events", {}).get(item.get("event") or key, {})
        provider = item.get("provider") or event.get("provider")
        area = {
            "washoe-county-commission": "washoe",
            "carson-city-board-of-supervisors": "carson",
        }.get(provider)
        if (
            not area
            or event.get("provider", provider) != provider
            or item.get("ledger", area) != area
        ):
            return []
        section = runtime.get(area) or {}
        ledger = (
            (section.get("data") or {}) if section.get("status") == "verified" else {}
        )
        if not ledger.get("latest"):
            ledger = {}
        day = item.get("day") or event.get("day")
        if area == "washoe":
            if event.get("body") and not re.search(
                r"board of county commissioners", event["body"], re.I
            ):
                return []
            _county(add, item, day, records, ledger)
        else:
            _city(add, item, records, ledger)
    return refs
