"""Offline, worker-only suggestions. Never infer identity, ownership or payment for a vote."""
from collections import Counter, defaultdict
import csv
from datetime import date
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
import re

GENERATED = Path(__file__).resolve().parents[2] / "data/generated"
LEDGERS = {k: f"https://{slug}.spending.socrata.com/api/ledger.csv"
           for k, slug in (("carson", "carsoncity"), ("washoe", "washoecounty"))}
COLUMNS = {
    "carson": "date vendorid vendorname uniqueid description actual entity accounttype invoicestatus employee entrytype".split(),
    "washoe": ["Posting Date", "Vendor Number", "Vendor Name", "Payment Doc No", "Payment Budget",
               "Acct Grp", "Vendor Account Group", "Clearing Doc", "Clearing Date"],
}
# Keep legal suffixes, ampersands and hyphens. No partial, phonetic or similar-name joins.
BUSINESS = re.compile(r"[A-Z0-9][A-Z0-9 '&-]{2,100} (?:LLC|PLLC|LLP|LP|INC|INCORPORATED|CORP|CORPORATION|COMPANY|CO|LTD)")
NUMBER = r"[1-9][0-9]{7}(?:-[A-Z0-9]{1,4})?(?![\w/-])"
MEMO_ID = re.compile(r"(?<![\w/-])(" + NUMBER + ")")
CONTRACT = re.compile(r"\b(?:CONTRACT|AGREEMENT)\s*(?:NO\.?|#|NUMBER)\s*(" + NUMBER + ")")
QUARTERS = ("Jan to Mar", "Apr to Jun", "Jul to Sep", "Oct to Dec")


def normalize(value):
    return " ".join(value.upper().replace(".", "").replace(",", " ").split())


def company(value):
    name = normalize(value)
    if BUSINESS.fullmatch(name) and not re.search(r"\b(?:DBA|ATTN|PAC|C/O|EMPLOYEE)\b|\d{7}", name):
        return name
    return None


def local_office(config, office):
    # Some county directory rows actually describe city or school district races.
    if not office or re.search(r"\b(?:school|court|improvement|trustee|judge)\b", office, re.I):
        return False
    jurisdiction = re.escape(config["name"])
    title = r"(?:commissioner|supervisor|mayor|council|assessor|clerk|recorder|treasurer|district attorney|public administrator|sheriff)"
    prefix = "County" if config["name"].endswith(" County") else "City"
    return bool(re.fullmatch(rf"(?:{jurisdiction}|{prefix}) (?:County )?{title}(?:,? (?:District|Ward) [0-9A-Z]+)?"
                             rf"|(?:County )?{title}, {jurisdiction}", office, re.I))


def filing_entries(config, seed):
    """Quarterly versions and row identities follow stateReceipts in campaign-funding.ts."""
    through = date.fromisoformat(seed["through"])
    groups = defaultdict(dict)
    for i, report in enumerate(seed["reports"]):
        if report["scope"] != config["scope"] or not local_office(config, report["office"]):
            continue
        groups[report["candidate"], report["office"], report["period"]][report["url"]] = i
    selected = set()
    for group in groups.values():
        amended = [i for i in group.values() if seed["reports"][i]["amended"]]
        versions = list(group.values()) if len(group) == 1 else amended
        if len(versions) == 1:
            selected.add(versions[0])
    seen = set()
    for gift in seed["gifts"]:
        if gift["report"] not in selected or gift["type"] not in ("Monetary", "In-kind"):
            continue
        report = seed["reports"][gift["report"]]
        source = report["url"]
        day = date.fromisoformat(gift["date"])
        q = (day.month - 1) // 3
        label = company(gift["name"])
        identity = (source, gift["type"], gift["row"], gift["entry"])
        if (not label or identity in seen or day > through or day.year != through.year
                or report["period"] != f"{QUARTERS[q]} {day.year} (Report {q + 1})"
                or not all(type(gift[k]) is int and gift[k] > 0 for k in ("row", "entry", "cents"))
                or not re.fullmatch(r"https://www\.nvsos\.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport\.aspx\?syn=[\w%+./=-]+", source, re.I)):
            continue
        seen.add(identity)
        yield label, dict(kind="filing-entry", url=source, row=gift["row"], entry=gift["entry"],
                          date=day.isoformat(), cents=gift["cents"], type=gift["type"])


def top_lists(config, records):
    """One profile per source URL. An aggregate list is never an itemized receipt."""
    profiles = {}
    for row in records:
        f = row.get("campaignFinance") or {}
        s = f.get("snapshot") or {}
        url, year = s.get("sourceUrl") or "", s.get("cycleYear")
        entries = s.get("topContributors")
        if (row.get("entityType") not in ("candidate", "official") or not row.get("name")
                or (row.get("jurisdiction") or "").removesuffix(", Nevada") not in config["jurisdictions"]
                or not local_office(config, row.get("office"))
                or f.get("status") != "derived_totals" or f.get("matchConfidence") != 1
                or s.get("sourceKind") != "transparency_usa" or type(year) is not int
                or year != row.get("electionYear") or s.get("periodStart") != f"{year - 1}-01-01"
                or not re.fullmatch(rf"https://www\.transparencyusa\.org/nv/candidate/[a-z0-9-]+\?cycle={year}-election-cycle", url, re.I)
                or not isinstance(entries, list) or not 1 <= len(entries) <= 10):
            continue
        amounts = {}
        for item in entries:
            name, kind, value = item["name"].strip(), item["type"], item.get("amount")
            if not name or name in amounts or kind not in ("INDIVIDUAL", "ENTITY") or type(value) not in (int, float):
                break
            amount = Decimal(str(value)) * 100
            if not amount.is_finite() or amount <= 0 or amount != int(amount):
                break
            amounts[name] = (kind, int(amount))
        else:
            profile = (year, row["name"], amounts)
            profiles[url] = profile if profiles.get(url, profile) == profile else None
    latest = max((p[0] for p in profiles.values() if p), default=None)
    for url, profile in profiles.items():
        if profile and profile[0] == latest:
            for label, (kind, cents) in profile[2].items():
                name = company(label) if kind == "ENTITY" else None
                if name:
                    yield name, dict(kind="top-list", url=url, cycle=latest, listedCents=cents)


def stream_items(path):
    """Decode the large JSON array a record at a time. Fail on truncation or LFS pointers."""
    decoder = json.JSONDecoder()
    with path.open(encoding="utf-8-sig") as fp:
        buf = ""
        def more():
            nonlocal buf
            part = fp.read(65536)
            if not part or len(buf) > 4 * 1024 * 1024:
                raise ValueError("missing or oversized meeting evidence")
            buf += part

        def token():
            nonlocal buf
            while not buf.strip():
                buf = ""
                more()
            buf = buf.lstrip()
            return buf[0]

        if token() != "[":
            raise ValueError("expected meeting array")
        buf = buf[1:]
        if token() != "]":
            while True:
                if token() != "{":
                    raise ValueError("invalid meeting item")
                while True:
                    try:
                        item, end = decoder.raw_decode(buf)
                        break
                    except json.JSONDecodeError:
                        more()
                yield item
                buf = buf[end:]
                if token() == "]":
                    break
                if token() != ",":
                    raise ValueError("invalid meeting array")
                buf = buf[1:]
        if buf[1:].strip() or any(chunk.strip() for chunk in iter(lambda: fp.read(65536), "")):
            raise ValueError("trailing meeting data")


def posted_rows(path, fmt):
    city = fmt == "carson"
    with path.open(encoding="utf-8-sig", newline="") as fp:
        reader = csv.reader(fp, strict=True)
        names = [v.strip() for v in next(reader)]
        cols = {k: i for i, k in enumerate(names)}
        if len(cols) != len(names) or not set(COLUMNS[fmt]).issubset(cols):
            raise ValueError("unexpected ledger schema")
        for row in reader:
            if len(row) != len(names):
                raise ValueError("unexpected ledger row")
            def field(key):
                return row[cols[key]].strip()
            if city:
                if (field("entity") != "City" or field("accounttype") != "Expense" or
                        field("invoicestatus") != "Paid" or field("employee").lower() != "false"):
                    continue
            elif field("Acct Grp") != "Expenses" or field("Vendor Account Group") != "Z001":
                continue
            label = company(field("vendorname" if city else "Vendor Name"))
            vendor = field("vendorid" if city else "Vendor Number")
            if not label or not re.fullmatch(r"[0-9]{1,16}", vendor) or int(vendor) == 0:
                continue
            numbers = set(MEMO_ID.findall(field("description").upper())) if city else set()
            when = date.fromisoformat(field("date" if city else "Posting Date")[:10]).isoformat()
            amount = Decimal(field("actual" if city else "Payment Budget")) * 100
            if not amount.is_finite() or amount != int(amount):
                raise ValueError("unexpected ledger amount")
            if city and not ((field("entrytype") == "D" and amount >= 0) or (field("entrytype") == "C" and amount <= 0)):
                raise ValueError("unexpected credit")
            doc = field("uniqueid" if city else "Payment Doc No")
            if not re.fullmatch(r"[0-9]+(?:-[0-9]+)*", doc) or len(doc) > 64:
                doc = None
            cleared = city or bool(field("Clearing Date") and field("Clearing Doc"))
            yield label, vendor, numbers, when, int(amount), doc, cleared


def ledger_hits(path, fmt, funding, counts):
    buckets = {}
    vendors, contracts = defaultdict(set), defaultdict(set)
    for name, vendor, numbers, day, cents, doc, cleared in posted_rows(path, fmt):
        counts["eligibleBusinessRows"] += 1
        vendors[name].add(vendor)
        if not numbers and name not in funding:
            continue
        for number in numbers:
            contracts[number].add((name, vendor))
        targets = [None] if name in funding else []
        if len(numbers) == 1:
            targets.extend(numbers)
        for number in targets:
            group = buckets.setdefault((name, number), dict(vendor=vendor, first=day, last=day, rows=0,
                                                           netPostedCents=0, unclearedRows=0, documents=[]))
            group["rows"] += 1
            group["netPostedCents"] += cents
            group["unclearedRows"] += int(not cleared)
            group["first"] = min(day, group["first"])
            group["last"] = max(day, group["last"])
            if doc:
                group["documents"] = sorted(set(group["documents"]) | {doc})[:8]
    if not counts["eligibleBusinessRows"]:
        raise ValueError("no eligible vendor rows")
    return {(name, number): hit for (name, number), hit in buckets.items()
            if len(vendors[name]) == 1 and (not number or len(contracts[number]) == 1) and hit["documents"]}


def mentions(text, name, number):
    # The full contract (including any suffix) and the legal name must occur nearby.
    # Separate numbered projects in the same meeting are not interchangeable.
    # Require a name boundary, avoiding e.g. "North Valley Electric LLC" as
    # supporting evidence for a different entity named "Valley Electric LLC".
    pattern = re.compile(r"(?:^|[;:(] |\b(?:WITH|TO|BY|FROM|FOR|THAT|VENDOR|CONTRACTOR|BETWEEN) )"
                         + re.escape(name) + r"(?=$|[ ;:)])")
    if not number:
        return bool(pattern.search(normalize(text)))
    for match in CONTRACT.finditer(text):
        if match[1] != number:
            continue
        nearby = text[max(0, match.start() - 320):match.end() + 320]
        if pattern.search(normalize(nearby)) and set(CONTRACT.findall(nearby)) == {number}:
            return True
    return False


def related_items(config, folder, hits):
    meetings = {r["id"]: r for r in json.loads((folder / "public-meetings.json").read_bytes())
                if r["public_body_id"] in config["bodyIds"]}
    by_item = defaultdict(list)
    for action in json.loads((folder / "public-meeting-action-results.json").read_bytes())["records"]:
        if action["meetingId"] in meetings:
            by_item[action["meetingId"], action["meetingItemId"]].append(action)
    business = [(name, None) for name, n in hits if not n]
    contracts = {n: (name, n) for name, n in hits if n}
    refs = defaultdict(dict)
    for item in stream_items(folder / "public-meeting-items.json"):
        meeting = meetings.get(item["meeting_id"])
        text = (item.get("source_text") or "").upper()
        url = item.get("source_url") or ""
        # Avoid unverified packet snippets and draft minutes copied into later meetings.
        if not meeting or not text or not re.fullmatch(r"https://[a-zA-Z0-9.-]+/[^\s]+", url):
            continue
        if url not in (meeting["minutes_url"], meeting["agenda_url"]):
            continue
        number = item.get("item_number") or ""
        if not re.fullmatch(r"[0-9A-Za-z.-]{1,24}", number):
            continue
        item_key = (item["meeting_id"], item["id"])
        actions = by_item[item_key]
        for key in business + [contracts[n] for n in set(CONTRACT.findall(text)) if n in contracts]:
            if not mentions(text, *key):
                continue
            # A passed motion could be a denial or continuance. Require a distinct
            # unambiguous approval record tied to this exact item and evidence.
            a = actions[0] if len(actions) == 1 else {}
            approved = (url == meeting["minutes_url"] and a.get("sourceUrl") == url
                        and a.get("bodyId") == meeting["public_body_id"] and a.get("agendaItemId") == number
                        and a.get("needsReview") is False and (a.get("confidence") or 0) >= .9
                        and (a.get("outcome") or "").strip().lower() in ("approved", "approved unanimously")
                        and mentions((a.get("motionText") or "").upper(), *key))
            refs[key][item_key] = dict(meetingId=meeting["id"], itemId=item["id"], item=number,
                                       day=date.fromisoformat(meeting["meeting_date"][:10]).isoformat(),
                                       source="minutes" if url == meeting["minutes_url"] else "agenda",
                                       url=url, result="approval-record" if approved else "unknown")
    return refs


def discover(jurisdiction, path, seed, *, generated=GENERATED):
    """Return a private review queue only. Use registry-approved geographic and body IDs."""
    key = jurisdiction["id"]
    fmt = jurisdiction.get("ledgerFormat", key)
    url = jurisdiction.get("ledgerUrl", LEDGERS.get(key, ""))
    if not jurisdiction.get("bodyIds") or not jurisdiction.get("jurisdictions"):
        raise ValueError("missing jurisdiction evidence settings")
    if fmt not in COLUMNS or not re.fullmatch(r"https://[a-z0-9-]+\.spending\.socrata\.com/api/ledger\.csv", url):
        raise ValueError("unsupported ledger")
    counts = Counter(eligibleBusinessRows=0, filingEntries=0, topListEntries=0, covered=0,
                     businessLeads=0, contractLeads=0, matchedItems=0, approvalRecords=0, unknown=0)
    funding = defaultdict(list)
    for name, entry in filing_entries(jurisdiction, seed):
        funding[name].append(entry)
        counts["filingEntries"] += 1
    profiles = json.loads((generated / "nevada-financial-coverage.json").read_bytes())["records"]
    for name, entry in top_lists(jurisdiction, profiles):
        funding[name].append(entry)
        counts["topListEntries"] += 1

    hits = ledger_hits(path, fmt, funding, counts)
    references = related_items(jurisdiction, generated, hits)
    known_companies = {company(t["company"]) for t in seed["trails"]} if key == "washoe" else set()
    known_contracts = {p["contract"] for p in seed["payments"] if p["contract"]} if key == "carson" else set()
    candidates = []
    for (name, contract), ledger in sorted(hits.items(), key=lambda pair: (pair[0][0], pair[0][1] or "")):
        items = list(references[name, contract].values())
        if contract and not items:
            continue
        if contract in known_contracts or not contract and name in known_companies:
            counts["covered"] += 1
            continue
        counts["contractLeads" if contract else "businessLeads"] += 1
        counts["matchedItems"] += len(items)
        counts["approvalRecords"] += sum(i["result"] == "approval-record" for i in items)
        identity = json.dumps([key, name, ledger["vendor"], contract]).encode()
        candidates.append(dict(id=sha256(identity).hexdigest()[:24], status="review-only", company=name,
                               kind="contract-reference" if contract else "business-label",
                               contract=contract, ledger=dict(url=url, **ledger),
                               campaign=funding.get(name, []), items=sorted(items, key=lambda i: (i["day"], i["itemId"]))))
    counts["unknown"] = counts["matchedItems"] - counts["approvalRecords"]
    return dict(jurisdiction=key, counts=dict(counts), candidates=candidates)
