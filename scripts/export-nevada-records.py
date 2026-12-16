"""Create the December 14 public snapshot from the two reviewed local exports.

Run in the original research checkout. Any new release requires a fresh review
of the scope, dates, payment limits and source links before publication.
"""
import csv
import json
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlparse

washoe = Path(".local/washoe-2026/review")
carson = Path(".local/carson-minutes")
review = json.loads((washoe / "review.json").read_text())
assert review["asOf"] == "2026-12-14"
finance = review["finance"]


def select(record, keys):
    return {k: record[k] for k in keys.split()}


def rows(file):
    with file.open(encoding="utf-8-sig", newline="") as fp:
        return list(csv.DictReader(fp))


def money(value):
    return int(Decimal(value) * 100)


reports = [select(r, "candidate period filed scope office raised spent url amended refund")
           for candidate in finance["candidates"] for r in candidate["reports"]]
assert len(reports) == 58 and len({r["url"] for r in reports}) == 58
assert sum(r["raised"] for r in reports if r["scope"] == "Washoe") == 75903043

# Retain only business labels, filed amounts and source locations. No individual
# directory leads, personal contact data, internal links or model narratives.
labels = {row["label"]: row for row in rows(washoe / "llc-review.csv")}
links = {row["url"]: i for i, row in enumerate(reports)}
gifts = []
for r in finance["gifts"]:
    if r["name"] not in labels:
        continue
    report_id = links[r["url"]]
    assert reports[report_id]["candidate"] == r["candidate"]
    gifts.append(dict(select(r, "name date cents type row entry"), report=report_id))
assert len(gifts) == 64 and len({g["name"] for g in gifts}) == 48
assert sum(g["cents"] for g in gifts if reports[g["report"]]["scope"] == "Washoe") == 9927800
filings = {key: [url for url in row["evidence"].split(" | ") if urlparse(url).hostname == "orion.nv.gov"]
           for key, row in labels.items()}
grants = [select(r, "posted doc cleared cents supplier district day source minutes item original note")
          for r in review["county"]["grants"]]
assert len(grants) == 29 and sum(r["cents"] for r in grants) == 14230000
motions = [select(r, "source tally action mover seconder detail subject") for r in review["county"]["motions"]]
assert len(motions) == 14

# Correct page anchors refer to the item itself rather than the index page.
limits = [
    ("Tyler Technologies · annual software support", 25117800, 25117793, 4, "The supplier invoice and cleared check agree. The match uses the vendor, purpose, account and exact amount."),
    ("Carmine Street rehabilitation", 21070000, 21024000, 2, "The ledger identifies contract 25300205."),
    ("Landfill lateral expansion · engineering", 92710100, 54475650, 5, "The ledger identifies contract 25300120."),
    ("South Carson Street landscaping", 21242600, 17462261, 4, "The ledger identifies contract 25300016."),
    ("Solenis · July chemical order", 2255298, 2555298, 4, "The minutes and the staff explanation differ by $3,000. Two checks match the higher figure in the explanation. The underlying order and invoices are still needed."),
]
payments = []
ledger = rows(carson / "payment-lines.csv")
for project, limit, total, page, note in limits:
    group = [r for r in ledger if r["review_case"] == project]
    assert sum(money(r["signed_paid_line_usd"]) for r in group) == total
    first = group[0]
    checks = sorted({r["register_source"] for r in group if r["register_source"]})
    payments.append(dict(project=project, limit=limit, paid=total, note=note, lines=len(group),
                         approval=first["approval_source"].split("#")[0] + "#page=" + str(page),
                         detail=first["additional_evidence"], checks=checks))
snapshot = dict(reports=reports, grants=grants, motions=motions, gifts=gifts, filings=filings, payments=payments)
Path("data/seed/nevada-records-dec-2026.json").write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n")
