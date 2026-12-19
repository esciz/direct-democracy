"""Recheck the published FY 2027 match against a city ledger and two downloaded registers."""
import argparse
import csv
from datetime import date
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

SEED = Path(__file__).resolve().parents[1] / "data/seed/carson-grant-review.json"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check_ledger(file, review):
    # Match only these whole checks. A second distribution or changed invoice needs review.
    checks = {c["check"]: c for c in review["checks"]}
    pending = {(c["check"], line["invoice"]): line["cents"]
               for c in checks.values() for line in c["invoices"]}
    require(len(checks) == 5 and len(pending) == 6, "Unexpected grant groups")
    rows, latest, other, excluded = 0, "", 0, 0
    with file.open(encoding="utf-8-sig", newline="") as f:
        records = csv.DictReader(f, strict=True)
        headers = [h.strip() for h in records.fieldnames or []]
        require(len(headers) == len(set(headers)), "Duplicate column")
        records.fieldnames = headers
        for r in records:
            require(None not in r and None not in r.values(), "Partial record")
            rows += 1
            posted = date.fromisoformat(r["date"][:10]).isoformat()
            latest = max(latest, posted)
            key = r["paymentchecknumber"]
            c = checks.get(key)
            account = r["organizationcode"] + "-" + r["objectcode"]
            if not c:
                if r["invoiceid"] == "1940298594":
                    excluded += 1
                    require(r["invoicestatus"] == "Approved" and key == "0" and
                            r["vendorid"].zfill(6) == "000356" and account == "2086550-501280" and
                            Decimal(r["actual"]) == 8000, "Meals on Wheels status changed")
                if r["fiscalyear"] == "2027" and (
                        "CSSG" in r["description"].upper() or account == "2545012-501444"):
                    other += 1
                continue
            require(r["fiscalyear"] == "2027" and posted == c["posted"] and
                    r["invoicestatus"] == "Paid" and r["entrytype"] == "D" and
                    r["vendorid"].zfill(6) == c["vendor"] and r["vendorname"] == c["name"].upper()
                    and account == c["account"] and r["description"] == c["description"],
                    "Changed payment on check " + key)
            expected = pending.pop((key, r["invoiceid"]), None)
            require(expected is not None and Decimal(r["actual"]) * 100 == expected,
                    "Unexpected, repeated or changed invoice on check " + key)
    require(rows >= review["ledgerRows"] and latest >= review["ledgerThrough"], "Older or incomplete ledger")
    require(not pending and excluded == 1, "Missing invoices or changed exclusion")
    require(other == 0 and latest == review["ledgerThrough"], "New grant candidates or newer postings need review")


def check_registers(files, review):
    pages = {}
    for period, path in files.items():
        require(sha256(path.read_bytes()).hexdigest() == review["documents"][period]["sha256"],
                "Register changed for " + period)
        pages[period] = subprocess.check_output(
            ["pdftotext", "-layout", str(path.resolve()), "-"], text=True, timeout=45).split("\f")
    for c in review["checks"]:
        matches = [(name, i, line.split()) for name, content in pages.items()
                   for i, page in enumerate(content, 1) for line in page.splitlines()
                   if re.match(r"^\s*" + re.escape(c["check"]) + r"\s", line)]
        if not c["cleared"]:
            require(not matches, "Previously unconfirmed check now appears")
            continue
        require(len(matches) == 1, "Missing or repeated register entry")
        name, page, cells = matches[0]
        expected = sum(line["cents"] for line in c["invoices"])
        require((name, page) == (c["register"], c["page"]) and cells[3] == c["vendor"] and
                date.fromisoformat(c["issued"]).strftime("%m/%d/%Y") == cells[1] and
                date.fromisoformat(c["cleared"]).strftime("%m/%d/%Y") == cells[-1] and
                Decimal(cells[-3].replace(",", "")) * 100 == expected, "Register mismatch on " + c["check"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ledger", type=Path)
    parser.add_argument("september", type=Path)
    parser.add_argument("october", type=Path)
    args = parser.parse_args()
    snapshot = json.loads(SEED.read_bytes())
    check_ledger(args.ledger, snapshot)
    check_registers({"september": args.september, "october": args.october}, snapshot)
    print("Five checks, six paid entries, four clearances and the Meals on Wheels exclusion verified.")
