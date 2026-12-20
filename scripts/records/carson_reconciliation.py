"""Verify the reviewed Carson City allocations against whole checks and original attachments."""
from collections import Counter
import csv
from datetime import date, datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

from carson_register import CHECK, cents, day, reconcile

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "data/seed/carson-grant-review.json"
TIMELINE = ROOT / "data/seed/carson-timeline.json"
AP_BASE = "https://carsoncity.granicus.com/services/legistar/download/pdf/"
# Pinned AP attachments for the 2024–26 checks in the five reviewed projects and grants.
# Each row records the issue window, meeting, staff total in cents, document and digest.
REGISTERS = (
    ("2024-08-05", "2024-09-06", "2024-09-19", 1590018365, "2846071",
     "4a65a655c4389624e0d570494eb25d41ceb8a77f3a9b4388ce698cc5fa7346a0"),
    ("2024-09-09", "2024-10-04", "2024-10-17", 1832656353, "2901139",
     "c570f71ab16c674d1c36edfb4450020b7f6338012acc3bd779db4d80ecc9e092"),
    ("2024-10-07", "2024-11-08", "2024-11-21", 1683498491, "2970075",
     "3aefa92969ba1f1c831061e16da4dd67f4c64bbdcfa37772ede8041fd813fa2d"),
    ("2024-11-11", "2024-12-06", "2024-12-19", 1218645201, "3028613",
     "1f3b6025f62fa3236c9d50e5b6451f642c47f2eb5607352a813c9ed04829c205"),
    ("2024-12-09", "2025-01-03", "2025-01-16", 1052322105, "3065252",
     "b2de306bc378ed0559ad79bba179a6b1581c40e4f092c592bbc7df1cc102bfec"),
    ("2025-01-06", "2025-02-07", "2025-02-20", 1542959734, "3136188",
     "816da660c0426eb2ecc162a153f5ff7a45f0b77a9488a143c0e2e5f93ef165a7"),
    ("2025-02-10", "2025-03-07", "2025-03-20", 1542274434, "3193239",
     "d3fb0a89168bccb7706340207e033ce93d250fbc6607814b15b9019a4b3dd06a"),
    ("2025-03-10", "2025-04-04", "2025-04-17", 1402795093, "3258426",
     "2e75ff7f9628af62f590f1be3b8bcd2f2e6df40db013acf8547f30581395f791"),
    ("2025-04-07", "2025-05-02", "2025-05-15", 1395724516, "3324751",
     "07c11d16d09fdd0afacd7b9cf6addd331bd0ae6d7506bd34cfd5812747e97662"),
    ("2025-05-05", "2025-06-06", "2025-06-20", 2201730389, "3405453",
     "223f37e0de06b6d08e2af68a3e4beb40cc4fa308bdbb0651248b4824af99c64e"),
    ("2025-06-09", "2025-07-03", "2025-07-17", 840237430, "3460374",
     "aaafbc967dfbe06a51b5f6ba3231b31d8a59a9a01017e44c1a653504d01aee31"),
    ("2025-07-07", "2025-08-08", "2025-08-21", 1769003775, "3527284",
     "f9655143c64a8ce766e38d26281514fb4b0a4e385f18bd796450c50914dd1c23"),
    ("2025-08-11", "2025-09-05", "2025-09-18", 1204755652, "3590956",
     "9d9eab93fc5e2b08d29960077499598951220796d833780a50075b06fd63a589"),
    ("2025-09-08", "2025-10-03", "2025-10-16", 1784184143, "3649447",
     "ec5fcbd31abfcaf02b86f93c75714a9a018ff8e79993f3b644be73677dc35215"),
    ("2025-10-06", "2025-11-07", "2025-11-20", 1703107727, "3730188",
     "f4856fc2a0b74d4da7b99e0492ee42c1873e54b8341b90da55e4f7d3345247c1"),
    ("2025-11-10", "2025-12-05", "2025-12-18", 1569978347, "3787196",
     "9ec969ed0da3f095fa955e765aed599922df8352a72fbfd1dcf4bfda518a5aae"),
    ("2025-12-08", "2026-01-02", "2026-01-15", 1021552070, "3825495",
     "ca881447bd4c6c5bca16c352225395d9ebf5ea53ccf5bc39fe541c2aa6031df1"),
    ("2026-01-05", "2026-02-06", "2026-02-19", 1947103365, "3901967",
     "de13da135d296d014e5bd5a628682c0ca1fd3373dac9a87cd753509af4adf571"),
    ("2026-02-09", "2026-03-06", "2026-03-19", 1678265809, "3963028",
     "8427a9261ac11e24336fd2c7985c50c06bcfaa5c739ca1c5710f7c2fb59e6b77"),
    ("2026-03-09", "2026-04-03", "2026-04-16", 1403156255, "4018921",
     "d2e5b7b9baf9b5ad4003f0b5586e8884148e990664979774dc42ae7f58c61eba"),
    ("2026-04-06", "2026-05-08", "2026-05-21", 1953814086, "4099103",
     "ffdd51b3e31e1d37da097e022e51def6e02bd077e4e759b1e0f6aa24aec955f9"),
    ("2026-05-11", "2026-06-05", "2026-06-18", 2034920266, "4164790",
     "f4ec14a5a2e7d84be8e51a125d6a01596daaaab9cc5b031a86b3150cbf0470a1"),
    ("2026-06-08", "2026-07-03", "2026-07-16", 1408580653, "4218206",
     "4882203b9c8ff6087c46490ddedf6e45ada30fcb92e1abb438b5286161645223"),
    ("2026-07-06", "2026-08-07", "2026-08-20", 1979924524, "4291697",
     "2bc3dbb86136f00bdd1f67b81a14267ef4566a970905495944241758d1dfb10d"),
    ("2026-08-10", "2026-09-04", "2026-09-17", 1440593831, "4349316",
     "d0a8c9982f1e9005d57385b6df4c668d3cba2a70fadacb480e06ce27b585584b"),
    ("2026-09-07", "2026-10-02", "2026-10-15", 2007623238, "4407424",
     "d464fc80630964245345cdc82091ff3a94484e1495ce99bc78c6e938937f7a83"),
    ("2026-10-05", "2026-11-06", "2026-11-19", 2750400497, "4485847",
     "a29b9050a2cb24d3b1a2968a3b57ce84791928816dddc1f2d0262dd541e6548a"),
    ("2026-11-09", "2026-12-04", "2026-12-17", 1485637161, "4546835",
     "ebe49718e97bfe3bcad1aa27724590550302145334f45b661efe1ae94e861973"),
)
APPROVALS = {
    "2717": "7357a191664201a9889fec7b8f59300e7a8c73e2730c3d0537aed852b81fb862",
    "2723": "30150d4c1ca799c1fce8b413d2553cb3dc2a2295e8b5267cb8a70daafab35a46",
    "2864": "4134f8a306296250800509d453825674b0c5614cfde00162f71f5800d7597dd6",
    "2912": "28e8ec0d5b74489297a23c487eb0377a69f6de2cf7b1114b1191e072c049f4d9",
}
TYLER = AP_BASE + "4018620/Tyler_FY26_Invoice_CI100-00252376.pdf"
TYLER_HASH = "5eb1ac4185a5e446658eb13d684c867ccd6cdc0378202a760f903085459c68db"
SOLENIS = "https://d2kbkoa27fdvtw.cloudfront.net/carsoncity/8610a6ad3721b267dadd55870bbcab170.pdf"
SOLENIS_HASH = "59b910019eb3a4df7ea3a3593b8c407a8e5a503b0b9106fe312c35ab7fed900a"
# All 130 distributions (including 54 other allocations on shared checks).
# Independent of row order. Never expose the other invoices in the projection.
CHECK_FIELDS = ("uniqueid", "invoiceid", "paymentchecknumber", "vendorid", "organizationcode",
                "objectcode", "entrytype", "actual", "date")
CHECK_HASH = "4aa01a77ccdeb9b757aa83eeace7d9b51a833b65d1820c5e9409ec780f7220e8"


def require(condition, message):
    if not condition:
        raise ValueError(message)


SEQUENCES = ROOT / "data/seed/carson-register-sequence.json"
QUOTE = AP_BASE + "4260971/Solenis_2026_Carson_City_Pricing.pdf"
QUOTE_SHA = "72072e49b5006317900f40d774e4933e2bf9aec1013e6dfc5c81a3889150c6af"


def register_url(document):
    suffix = "_Final" if document == "3590956" else ""
    return AP_BASE + document + "/Ratify_the_Bills_Backup" + suffix + ".pdf"


def sequence_evidence(path, entries):
    """A reference gap measures coverage. Neither file establishes nonpayment."""
    reference = json.loads(SEQUENCES.read_bytes())
    require(len(REGISTERS) == reference["registers"] and len(entries) == reference["entries"], "AP count")
    groups = {}
    for i, record in enumerate(reference["ranges"]):
        for side in ("before", "after"):
            edge = record[side]
            require(entries.get(int(edge["number"])) == (edge["issued"], edge["page"], edge["url"]), "AP edge")
        low, high = (int(record[k]["number"]) for k in ("before", "after"))
        require(1 < high-low < 1000 and low//1000000 == high//1000000, "Number interval")
        for number in range(low+1, high):
            require(number not in entries and number not in groups, "AP match or overlapping ranges")
            groups[number] = i
    lines, counts, refs = [], Counter(), set()
    fields = ("uniqueid", "paymentchecknumber", "date", "vendorid", "invoiceid", "actual",
              "accounttype", "entrytype", "organizationcode", "objectcode")
    with path.open(encoding="utf-8-sig", newline="") as stream:
        records = csv.DictReader(stream, strict=True)
        records.fieldnames = [s.strip() for s in records.fieldnames or []]
        for row in records:
            raw = row["paymentchecknumber"]
            if not raw.isdecimal() or int(raw) not in groups:
                continue
            require(row["entity"] == "City" and row["employee"].lower() == "false" and
                    row["invoicestatus"] == "Paid" and row["vendorid"] and row["invoiceid"], "Changed status")
            refs.add(int(raw))
            counts[groups[int(raw)]] += 1
            lines.append([row[k] for k in fields])
    require(len(refs) == reference["references"] and len(lines) == reference["rows"] and
            sha256(json.dumps(sorted(lines), separators=(",", ":")).encode()).hexdigest() ==
            reference["rowsSha256"], "Changed ledger rows")
    for i, record in enumerate(reference["ranges"]):
        require(counts[i] == record["rows"] and sum(groups[k] == i for k in refs) == record["references"],
                "Changed coverage")
    return reference


def ledger_projection(path, review, projects=()):
    """Use composite identities. A city invoice ID can recur under another vendor."""
    grants = {c["check"]: c for c in review["checks"]}
    pending = {(c["check"], i["invoice"]): i["cents"] for c in grants.values() for i in c["invoices"]}
    require(len(grants) == 5 and len(pending) == 6, "Unexpected grant groups")
    owners, expected = {}, {}
    for project in projects:
        require(sum(i["cents"] for i in project["evidence"]) == project["paid"], "Project total changed")
        for line in project["evidence"]:
            key = line["doc"]
            require(key not in grants and owners.setdefault(key, project) is project and
                    line["id"] not in expected, "Repeated project allocation")
            expected[line["id"]] = line
    reviewed_ids = set(expected)
    seen, rows, latest, excluded, additional = set(), 0, "", 0, False
    paid, shares, selected = Counter(), {}, []
    with path.open(encoding="utf-8-sig", newline="") as stream:
        records = csv.DictReader(stream, strict=True)
        headers = [s.strip() for s in records.fieldnames or []]
        require(len(headers) == len(set(headers)) and set(CHECK_FIELDS) <= set(headers), "Unexpected columns")
        records.fieldnames = headers
        for r in records:
            require(None not in r and None not in r.values(), "Partial distribution")
            rows += 1
            posted = date.fromisoformat(r["date"][:10]).isoformat()
            latest = max(latest, posted)
            key, invoice = r["paymentchecknumber"], r["invoiceid"]
            account = r["organizationcode"] + "-" + r["objectcode"]
            if key not in grants and key not in owners:
                require(r["uniqueid"] not in reviewed_ids, "Project distribution on another check")
                if invoice == "1940298594" and r["vendorid"].zfill(6) == "000356":
                    excluded += 1
                    require(r["invoicestatus"] == "Approved" and key == "0" and
                            account == "2086550-501280" and r["actual"] == "8000.00",
                            "Meals on Wheels exclusion changed")
                if r["fiscalyear"] == "2027" and (
                        "CSSG" in r["description"].upper() or account == "2545012-501444"):
                    additional = True
                continue
            grant, project = grants.get(key), owners.get(key)
            owner = grant or project
            vendor = grant["name"].upper() if grant else project["supplier"]
            uid = r["uniqueid"]
            require(uid and uid not in seen and r["entity"] == "City" and r["employee"].lower() == "false"
                    and r["invoicestatus"] == "Paid" and r["entrytype"] == "D"
                    and r["vendorid"].zfill(6) == owner["vendor"] and r["vendorname"] == vendor
                    and re.fullmatch(r"\d{1,12}\.\d{2}", r["actual"]), "Changed or duplicate check distribution")
            seen.add(uid)
            amount = cents(r["actual"])
            paid[key] += amount
            if grant:
                require(posted == grant["posted"] and account == grant["account"] and
                        r["description"] == grant["description"] and r["fiscalyear"] == "2027" and
                        pending.pop((key, invoice), None) == amount, "Grant invoice changed")
            else:
                selected.append([r[k] for k in CHECK_FIELDS])
                line = expected.pop(uid, None)
                if not line:
                    continue  # Other allocations affect only the whole check.
                require((key, posted, invoice, account, amount) == tuple(line[k] for k in
                        ("doc", "day", "invoice", "account", "cents")), "Reviewed allocation changed")
                contract = project["contract"]
                if contract:
                    require(re.search(r"(?<!\d)" + re.escape(contract) + r"(?!\d)", r["description"]),
                            "Contract reference changed")
                else:
                    require(r["description"] in {
                        "002057": {"1010710-500433: Munis Renewal"},
                        "001896": {"Praestol Qty 6 - partial rcvd", "Praestol Qty 6 of 6"},
                    }[project["vendor"]], "Purchase description changed")
            shares.setdefault(key, Counter())[invoice] += amount
    require(rows >= review["ledgerRows"] and latest >= review["ledgerThrough"], "Incomplete ledger")
    require(not expected and not pending and excluded == 1, "Missing allocations or changed exclusion")
    if projects:
        fingerprint = sha256(json.dumps(sorted(selected), separators=(",", ":")).encode()).hexdigest()
        require(fingerprint == CHECK_HASH, "Whole-check distributions changed")

    def summary(key):
        invoices = [dict(id=i, cents=n) for i, n in sorted(shares[key].items())]
        contract = owners[key]["contract"] if key in owners else None
        return dict(check=key, contract=contract or None,
                    invoices=invoices, cents=sum(shares[key].values()), checkCents=paid[key],
                    status="unconfirmed", issued=None, cleared=None, page=None, sha256=None, sourceUrl=None)

    return dict(grants=[summary(k) for k in grants], payments=[summary(k) for k in owners],
                reviewNeeded=additional or latest != review["ledgerThrough"], ledgerThrough=latest)


def pdf_pages(path, expected):
    require(sha256(path.read_bytes()).hexdigest() == expected, "Official attachment changed")
    return subprocess.run(["pdftotext", "-layout", "-l", "50", str(path), "-"], check=True,
                          capture_output=True, timeout=30).stdout.decode().rstrip("\f").split("\f")


def expected_checks(review, projects):
    expected = {c["check"]: c for c in review["checks"]}
    timeline = json.loads(TIMELINE.read_bytes())["registers"]
    for project in projects:
        for r in project["evidence"]:
            register = timeline.get(r["doc"])
            if register:
                require(register["source"] in project["checks"], "Unreviewed check reference")
            posted = max(r["day"], expected.get(r["doc"], {}).get("posted", ""))
            expected[r["doc"]] = dict(vendor=project["vendor"], posted=posted,
                                      issued=register and register["issued"], cleared=register and register["cleared"])
    return expected


def verify_register(pages, spec, expected, checks, review, entries=None):
    start, end, meeting, stated, document, fingerprint = spec
    url = register_url(document)
    summary = reconcile(pages, start, end, meeting, stated,
                        scope="Cleared and Uncleared" if document in ("3028613", "3460374", "3787196", "3825495")
                        else "All Except Stale")
    required = {key for key, item in expected.items() if item["issued"] and start <= item["issued"] <= end}
    for page, text in enumerate(pages[:summary["page"] - 1], 1):
        for line in text.splitlines():
            row = CHECK.fullmatch(" ".join(line.split()))
            if row and entries is not None:
                number = int(row[1])
                require(number not in entries, "Duplicate AP number")
                entries[number] = (day(row[2]), page, url)
            if not row or str(int(row[1])) not in checks:
                continue
            key = str(int(row[1]))
            entry, source = checks[key], expected[key]
            issued, cleared = day(row[2]), day(row[6]) if row[6] else None
            # The older project registers predate the original timeline.
            # Bind their exact check ID, payee ID, issue date and whole amount
            # to pinned, balanced AP files. Never infer a missing grant match.
            historical = not source["issued"] and "register" not in source
            require(entry["status"] == "unconfirmed" and row[3] != "VOID" and
                    source["vendor"] == line.split()[3] and cents(row[5]) == entry["checkCents"] and
                    source["posted"] <= issued and (not cleared or issued <= cleared),
                    "Register entry changed or ambiguous")
            if not historical:
                require(key in required and source["issued"] == issued and source["cleared"] == cleared,
                        "Register dates changed")
                required.remove(key)
            if source.get("register"):
                require(review["documents"][source["register"]] == dict(url=url, sha256=fingerprint)
                        and page == source["page"], "Grant evidence location changed")
            entry.update(status="cleared" if cleared else "issued", issued=issued, cleared=cleared,
                         page=page, sourceUrl=url, sha256=fingerprint)
    require(not required, "Missing register entries")


def verify_invoice(pages, payment):
    invoice = "CI100-00252376"
    require(len(pages) == 3 and payment["check"] == "911115961" and len(payment["invoices"]) == 1,
            "Unexpected invoice scope")
    text = [" ".join(p.split()) for p in pages]
    for i, page in enumerate(text, 1):
        require("Tyler Technologies, Inc." in page and f"{invoice} 01/31/26 {i} of 3" in page,
                "Wrong invoice page")
    require("CARSON CITY, NV CITY OF" in text[0] and
            "Cust PO# Sales Order Billing Schedule SBI1000-000005762 200-2018105017" in text[0],
            "Customer or sales order changed")
    amounts = []
    for page in pages[:2]:
        for line in page.splitlines():
            if "$" not in line:
                continue
            hit = re.fullmatch(r"\d\d/\d\d/\d\d .+? (\d+) \$([\d,.]+) \$([\d,.]+)", " ".join(line.split()))
            require(hit and int(hit[1]) * cents(hit[2]) == cents(hit[3]), "Invoice extension changed")
            amounts.append(cents(hit[3]))
    totals = re.search(r"Subtotal \$ ([\d,.]+).*?Sales Tax \$([\d,.]+).*? Total \$ ([\d,.]+)", text[2])
    require(len(amounts) == 31 == " ".join(text).count("03/05/2026 - 03/04/2027") and totals and
            cents(totals[2]) == 0 and sum(amounts) == cents(totals[1]) == cents(totals[3]) ==
            payment["cents"] == payment["checkCents"], "Invoice does not match the check")
    return dict(id=invoice, check=payment["check"], lines=len(amounts), cents=sum(amounts),
                sourceUrl=TYLER, sha256=TYLER_HASH, po=None)


def verify_order(pages, checks, project):
    body = " ".join(" ".join(pages).split())
    orders = ["911117849", "911118252"]
    amount = sum(checks[k]["cents"] for k in orders)
    require("purchase order for $22,552.98 previously made on July 1, 2026" in body and
            "amount of the PO is $25,552.98" in body and "5103201-500637" in body and
            project["limit"] == 2255298 and project["paid"] == amount == 2555298,
            "Purchase order discrepancy changed")
    return dict(checks=orders, approvedCents=project["limit"], staffCents=amount,
                sourceUrl=SOLENIS, sha256=SOLENIS_HASH, po=None)


def verify_authorizations(load, review, projects):
    for key in ("minutes", "staff", "schedule", "memo"):
        doc = review["documents"][key]
        pages = load("grant-" + key, doc["url"], doc["sha256"])
        if pages is None:
            continue
        body = " ".join(" ".join(pages).split())
        if key == "minutes":
            page = " ".join(pages[doc["page"] - 1].split())
            require("Resolution No. " + review["resolution"] in page and "APPROVED (4-0-1)" in page,
                    "Grant vote changed")
        if key == "staff":
            require("2086550-501401" in body and "2545012-501444" in body, "Funding accounts changed")
        if key == "memo":
            require("Carson City Rural Child Advocacy Center" in body and "Carson City Sheriff's Office" in body,
                    "Service provider reference changed")
        if key == "schedule":
            awards = re.findall(r"Agency: (.*?) Amount: \$([\d,]+)", body)
            totals = [int(raw.replace(",", "")) * 100 for _, raw in awards]
            require(len(totals) == 10 and sum(totals[:9]) == review["competitiveCents"] and
                    totals[9] == review["qualityOfLifeCents"], "Grant schedule changed")
            for check, index in zip(review["checks"], (5, 6, 9, 4, 2)):
                require(check["annualCents"] == totals[index], "Annual authorization changed")

    votes = {}
    for p in projects:
        url = p["approval"].split("#")[0]
        clip = re.search(r"[?&]clip_id=(\d+)&", url)[1]
        if clip not in votes:
            votes[clip] = load("approval-" + clip, url, APPROVALS[clip])
        pages = votes[clip]
        if pages and p["contract"]:
            page = int(p["approval"].split("#page=")[1])
            text = " ".join(pages[page - 1].split())
            require(p["contract"] in text and f'${p["limit"] // 100:,}' in text, "Contract or limit changed")
        elif pages and clip == "2864":
            require("$251,178" in pages[4] and p["limit"] == 25117800, "Software limit changed")
        # The August 6 minutes are scanned. Their exact reviewed bytes bind the
        # $22,552.98 amount on page 4. The staff explanation is checked separately.
    require(set(votes) == set(APPROVALS), "Incomplete approval coverage")


def monitor(tmp, fetch, previous, ledger, projects):
    attempted = datetime.now(timezone.utc).isoformat(timespec="seconds")
    unavailable = []

    def load(key, url, expected):
        target = tmp / ("verify-" + key + ".pdf")
        try:
            fetch(url, target)
            with target.open("rb") as source:
                require(source.read(5) == b"%PDF-", "No PDF")
        except (OSError, ValueError, subprocess.SubprocessError):
            unavailable.append(key)
            return None
        return pdf_pages(target, expected)

    stage = "ledger"
    try:
        review = json.loads(SEED.read_bytes())
        path = tmp / "carson.csv"
        current = ledger["data"]
        require(ledger["status"] == "verified" and current and current.get("rowsSha256"),
                "Missing verified checkbook")
        with path.open("rb") as source:
            h = sha256()
            for chunk in iter(lambda: source.read(1 << 20), b""):
                h.update(chunk)
        require(h.hexdigest() == current["sha256"], "Ledger changed")
        data = ledger_projection(path, review, projects)
        require(data["ledgerThrough"] == current["latest"], "Ledger cutoff changed")
        checks = {entry["check"]: entry for entry in data["grants"] + data["payments"]}
        stage = "registers"
        expected = expected_checks(review, projects)
        require(set(checks) == set(expected), "Unexpected check set")
        entries = {}
        for spec in REGISTERS:
            document, fingerprint = spec[-2:]
            pages = load("register-" + document, register_url(document), fingerprint)
            if pages:
                verify_register(pages, spec, expected, checks, review, entries)
        require(unavailable or all(p["status"] != "unconfirmed" for p in data["payments"]),
                "A reviewed project check is missing")
        stage = "number_ranges"
        data["sequence"] = None if unavailable else sequence_evidence(path, entries)
        stage = "approvals"
        verify_authorizations(load, review, projects)
        stage = "purchases"
        invoice = load("supplier-invoice", TYLER, TYLER_HASH)
        order = load("purchase-order", SOLENIS, SOLENIS_HASH)
        # The scanned letter is an offer. It cannot supply an invoice quantity.
        quote = load("price-letter", QUOTE, QUOTE_SHA)
        data["priceLetter"] = dict(sourceUrl=QUOTE, sha256=QUOTE_SHA) if quote else None
        solenis = next(p for p in projects if p["vendor"] == "001896")
        data.update(checkedAt=attempted, ledgerSha256=current["sha256"], ledgerRowsSha256=current["rowsSha256"],
                    supplierInvoice=verify_invoice(invoice, checks["911115961"]) if invoice else None,
                    purchaseOrder=verify_order(order, checks, solenis) if order else None,
                    reviewNeeded=bool(unavailable) or data["reviewNeeded"], unavailableSources=unavailable)
        return dict(status="verified", attemptedAt=attempted, data=data)
    except (KeyError, IndexError, AttributeError, OSError, TypeError, ValueError, StopIteration,
            csv.Error, subprocess.SubprocessError):
        return dict(status="held", reason=stage, attemptedAt=attempted, data=(previous or {}).get("data"))
