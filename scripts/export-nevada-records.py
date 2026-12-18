"""Publish only the explicitly reviewed fields. Run locally after evidence review."""
import argparse
import hashlib
import os
import tempfile
import csv
import json
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlparse

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--check", action="store_true")
parser.add_argument("--review-root", type=Path, default=Path(".local"))
options = parser.parse_args()
washoe = options.review_root / "washoe-2026/review"
carson = options.review_root / "carson-minutes"


def require(ok, message="Reviewed evidence changed. Inspect before changing the release."):
    if not ok:
        raise ValueError(message)


# The private review can grow without silently expanding the public scope.
manifest = json.loads((washoe / "manifest.json").read_text())
for path, digest in [
    (washoe / "review.json", "64c9ad1dfc75e54e081d6bb799d497505d8d931f5107c6baa2421f6ba89d89ae"),
    (washoe / "llc-review.csv", "7b67d1c69ee31c21e67ca9aa33d4ece7c249b82d37e1a93fab14ef26d2971a1a"),
    (washoe.parent / "commission-indexes.json", "1b1164c01819084a327ce80f74d018c839f9f75b3ec4e199c1b946f3aa746651"),
    (washoe.parent / "primary-reports.json", "121164fbbc396a6d8b51bb138dc4b6acce33174beb712546dae91425190e1b39"),
    (carson / "payment-lines.csv", "620bc43efb6f4e2abd6f99fafe253daa53fdd84429606be0872ed7bf57512d88"),
]:
    require(hashlib.sha256(path.read_bytes()).hexdigest() == digest, "Review " + path.name)
    if path.parent == washoe:
        require(manifest["outputs"][path.name] == digest)

review = json.loads((washoe / "review.json").read_text())
require(review["asOf"] == "2026-12-18")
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
require(len(reports) == 70 and len({r["url"] for r in reports}) == 70)


# Retain only business labels, filed amounts and source locations. No individual
# directory leads, personal contact data, internal links or model narratives.
labels = {row["label"]: row for row in rows(washoe / "llc-review.csv")}
links = {row["url"]: i for i, row in enumerate(reports)}
gifts = []
for r in finance["gifts"]:
    if r["name"] not in labels:
        continue
    report_id = links[r["url"]]
    require(reports[report_id]["candidate"] == r["candidate"])
    gifts.append(dict(select(r, "name date cents type row entry"), report=report_id))
require(len(gifts) == 65 and len({g["name"] for g in gifts}) == 48)
require(sum(g["cents"] for g in gifts if reports[g["report"]]["scope"] == "Washoe") == 9927800)
filings = {key: [url for url in row["evidence"].split(" | ") if urlparse(url).hostname == "orion.nv.gov"]
           for key, row in labels.items()}
grants = [select(r, "posted doc cleared cents supplier district vendor year account cost clearing day source minutes item original note")
          for r in review["county"]["grants"]]
require(len(grants) == 29 and sum(r["cents"] for r in grants) == 14230000)
motions = [select(r, "source tally action mover seconder detail subject") for r in review["county"]["motions"]]
require(len(motions) == 14)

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
    require(sum(money(r["signed_paid_line_usd"]) for r in group) == total)
    first = group[0]
    checks = sorted({r["register_source"] for r in group if r["register_source"]})
    payments.append(dict(project=project, limit=limit, paid=total, note=note, lines=len(group),
                         approval=first["approval_source"].split("#")[0] + "#page=" + str(page),
                         detail=first["additional_evidence"], checks=checks))
    payments[-1].update(
        contract=first["contract_in_ledger"], supplier=first["supplier"], vendor=first["vendor_id"],
        accounts=sorted({r["account"] for r in group}),
        evidence=[dict(id=r["distribution_id"], day=r["ledger_date"], invoice=r["ledger_invoice_id"],
                       doc=r["payment_check_number"], account=r["account"], cents=money(r["signed_paid_line_usd"]))
                  for r in group])
    require(all(r["vendor_id"] == first["vendor_id"] and
                r["contract_in_ledger"] == first["contract_in_ledger"] for r in group))

# The public statements below are deliberately narrower than the research briefs.
facts = {
    "plenium": ("Plenium Builders", {
        "plenium-1": "In a 2023 proposal, Plenium identified Tobin Basta as president and described his position as carrying partial ownership. Current shares are unknown.",
        "plenium-4": "A 2024 state licensing agenda listed Tobin Daniel Basta as president."}),
    "snc": ("Sierra Nevada Construction, Inc.", {
        "snc-3": "In 2015, Craig Holt told the Nevada Senate he had acquired an ownership interest in 2001. The testimony does not establish his current stake.",
        "snc-1": "A 2025 license record lists Kevin Leland Robertson as president, Craig Daniel Holt as vice president and Marc Terry Markwell as CFO."}),
    "lepori": ("Frank Lepori Construction, LLC", {
        "lepori-1": "An amendment to purchase order 6500006463 corrected the contractor’s suffix from Inc. to LLC.",
        "lepori-2": "The 2025 licensing agenda names FLC Holdco Inc. as manager and Frank Martin Lepori as president. LLC membership remains unverified."}),
}
purchases = review["purchases"]


def refs(key):
    return [select(r, "url label") for r in purchases["references"] if r["key"] == key]


def line(r):
    return select(r, "year vendor doc posted clearing cleared docType code account cents")


def unique(records):
    values = list(records)
    require(len(values) == 1)
    return values[0]


trails = []
for key, (company, notes) in facts.items():
    group = unique(g for g in review["connections"] if g["id"] == key)
    brief = unique(g for g in review["briefs"] if g["id"] == key)
    evidence = []
    for tag, text in notes.items():
        source = unique(t for t in brief["steps"] if t["id"] == tag)
        evidence.append(dict(select(source, "id date url sha256 page"), text=text))
    receipts = []
    for r in group["receipts"]:
        report = links[r["url"]]
        require(r["flow"] == "Receipt" and r["section"] == "Contributions" and not r["loan"])
        require(reports[report]["candidate"] == r["candidate"] and reports[report]["scope"] == r["scope"] == "Washoe")
        require(r["name"] == company or (key == "lepori" and r["name"] == "Frank Lepori Construction"))
        receipts.append(dict(select(r, "name date cents type row entry"), report=report, exact=r["name"] == company))
    actions = []
    for a in group["decisions"]:
        if not a.get("codes"):
            continue
        postings = [line(r) for r in group["postings"] if r["possibleItem"] == a["ref"]]
        require(sum(r["cents"] for r in postings) == a["comparison"]["posted"])
        actions.append(dict(select(a, "ref day item title kind tally vendor amount codes account minutes note mover seconder"),
                            revised=a.get("revised"), ceiling=a["comparison"]["withContingency"],
                            sources=[dict(label=label, url=a[k]) for k, label in
                                     [("additional", "Board file"), ("support", "Supporting record"), ("packet", "Packet")]
                                     if a.get(k)], lines=postings))
    case = unique(c for c in purchases["cases"] if c["group"] == key)
    if key == "lepori":
        figures = {f["label"]: f["cents"] for f in purchases["figures"] if f["key"] == case["key"]}
        sources = refs(case["key"])
        actions.append(dict(ref="25-0042", day="2025-01-21", item="", title="Riverbend Trailhead",
                            kind="Price after change order 1", tally="4-0", vendor=case["vendor"],
                            amount=figures["After change order 1"], ceiling=figures["Original ceiling"],
                            revised=None, codes=["PK052320", "PK052321"], account="781080",
                            minutes=unique(r["url"] for r in sources if r["label"] == "January 21 minutes"),
                            note="The portal dates the award January 14. The minutes put it on January 21. The checkbook omits the purchase order, so the difference could include other work or further changes.",
                            mover="", seconder="", sources=[r for r in sources if r["label"] in
                                ("Board file", "Change order 1", "Name correction and PO")],
                            lines=[line(r) for r in purchases["lines"] if r["key"] == case["key"]]))
    for action in actions:
        action["supplier"] = unique({r["supplier"] for r in group["postings"] if r["vendor"] == action["vendor"]})
    trails.append(dict(id=key, company=company, roles=evidence, receipts=receipts, actions=actions,
                       contract=case["portal"], po=case["po"], contractTitle=case["title"]))

require(sum(len(g["actions"]) for g in trails) == 5)
invoices = [dict(select(c, "company title portal status invoice invoiceCents reading"), sources=refs(c["key"]),
                 lines=[line(r) for r in purchases["lines"] if r["key"] == c["key"]])
            for c in purchases["cases"] if c["key"] in ("apd", "da", "kone")]
votes = [select(v, "event day item block subject mover seconder result tally namedOpposition recording agenda minutes minutesTally minutesStatus")
         for v in review["recordedVotes"]]
impacts = [select(i, "day event item purpose cents source") for i in review["recordedImpacts"]]
indexes = []
for file in ("commission-indexes.json", "primary-reports.json"):
    for candidate in json.loads((washoe.parent / file).read_text()):
        forms = [r["url"] if isinstance(r, dict) else r[-1] for r in candidate["reports"]]
        indexes.append(dict(url=candidate["index"], forms=forms))
require(len(indexes) == 11)
# Only use vendor identities verified in the published account. Internal
# transfers stay visible as open items without a guessed vendor.
payees = {
    "Empowerment Center": ("106639", "Empowerment Center"),
    "Reno Toy Run": ("113442", "Reno Toy Run"),
    "Truckee Meadows Fire Protection District": ("112249", "Truckee Meadows Fire Protection"),
    "Sun Valley General Improvement District": ("103063", "Sun Valley General Improvement"),
    "Lifestyle Homes Foundation": ("307685", "Lifestyle Homes Foundation"),
}
followups = []
for award in review["county"]["followups"]:
    vendor, supplier = payees.get(award["title"].split(" · ")[0], ("", ""))
    followups.append(dict(select(award, "title district day approved source item agenda event"),
                          vendor=vendor, supplier=supplier))
# The county's December 8 summary also itemizes both District 5 allocations.
december_summary = unique({a["source"] for a in followups if a["day"] == "2026-12-08" and a["source"]})
for award in followups:
    if (award["day"], award["item"], award["approved"]) in [
        ("2026-12-08", "7.C.1", 2000000), ("2026-12-08", "7.C.1", 100000)
    ]:
        award["source"] = december_summary
snapshot = dict(followups=followups, indexes=indexes, asOf=review["asOf"], through=finance["through"], reports=reports, grants=grants,
                motions=motions, gifts=gifts, filings=filings, payments=payments, trails=trails,
                invoices=invoices, votes=votes, impacts=impacts)
target = Path("data/seed/nevada-records-dec-2026.json")
data = (json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n").encode()
if options.check:
    require(target.read_bytes() == data, "Public snapshot differs from the approved projection")
else:
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as f:
        f.write(data)
    os.replace(f.name, target)
print("Reviewed", {k: len(v) for k, v in snapshot.items() if isinstance(v, list)})
