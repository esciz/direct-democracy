"""Offline comparison of public AP checks against a Carson-style ledger.

A match binds a whole check to ledger invoice references only. It does not
authenticate a supplier invoice, allocate spending to an award or prove that
a check cleared. Register dates come solely from the referenced PDF page.
"""

import csv
import hashlib
import json
import re
from collections import Counter
from datetime import UTC, date, datetime
from decimal import Decimal
from io import TextIOWrapper
from pathlib import Path

TARGETS = Path(__file__).with_name("payment_targets.json")
REGISTER = re.compile(
    r"https://carsoncity\.granicus\.com/services/legistar/download/pdf/(\d{1,12})/[\w.-]+\.pdf",
    re.ASCII,
)
FIELDS = (
    "uniqueid",
    "paymentchecknumber",
    "invoiceid",
    "vendorid",
    "vendorname",
    "employee",
    "entity",
    "invoicestatus",
    "entrytype",
    "date",
    "actual",
)
MAX_IDS_PER_CHECK = 64


def require(condition, code):
    if not condition:
        raise ValueError(code)


def _digest(stream):
    h = hashlib.sha256()
    stream.seek(0)
    for block in iter(lambda: stream.read(1 << 20), b""):
        h.update(block)
    return h.hexdigest()


def _fingerprint(values):
    # Same order-independent multiset encoding as scripts/records/refresh.py.
    return hashlib.sha256(json.dumps(values, separators=(",", ":")).encode())


def _posting(stamp):
    require(
        re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}(?:T00:00:00(?:\.000)?)?", stamp),
        "posting_date",
    )
    try:
        return date.fromisoformat(stamp[:10]).isoformat()
    except ValueError:
        raise ValueError("posting_date") from None


def _distribution(row, ref, vendor_name, amounts, reasons):
    if (
        row["vendorid"].zfill(6) != ref["vendor"]
        or row["vendorname"].upper() != vendor_name
        or row["entity"] != "City"
        or row["employee"].lower() != "false"
    ):
        reasons.add("payee_or_entity")
    if row["invoicestatus"] != "Paid" or row["entrytype"] != "D":
        reasons.add("status_or_credit")
    if ref["issued"] is not None and row["date"][:10] > ref["issued"]:
        reasons.add("posting_date")
    invoice = row["invoiceid"]
    if not re.fullmatch("[1-9][0-9]{0,9}", invoice):
        reasons.add("invoice_reference")
    elif invoice not in amounts and len(amounts) >= MAX_IDS_PER_CHECK:
        reasons.add("allocation_limit")
    elif (
        not re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,2})?", row["actual"])
        or Decimal(row["actual"]) <= 0
    ):
        reasons.add("amount_or_credit")
    else:
        amounts[invoice] += int(Decimal(row["actual"]) * 100)


def _intervals(ranges, refs):
    """Index only the interior numbers of verified register gaps."""
    index = {}
    for i, gap in enumerate(ranges):
        first, last = (gap[k]["number"] for k in ("before", "after"))
        require(
            all(re.fullmatch("[0-9]{9}", n) for n in (first, last))
            and first[:3] == last[:3]
            and 1 < int(last) - int(first) <= 10001
            and len(index) + int(last) - int(first) - 1 <= 30000,
            "register_interval",
        )
        for n in range(int(first) + 1, int(last)):
            number = str(n)
            require(number not in refs and number not in index, "register_overlap")
            index[number] = i
    return index


def _gap_result(ranges, index, counts, leads, owners):
    # Compare against the release's full counts, including vendors outside our scope.
    references = Counter(index[n] for n in counts)
    rows = Counter()
    for n, count in counts.items():
        rows[index[n]] += count
    for i, gap in enumerate(ranges):
        require(
            references[i] == gap["references"] and rows[i] == gap["rows"],
            "register_inventory",
        )
    result = []
    for n, (vendor, amounts, issues, seen) in sorted(leads.items()):
        if counts[n] != seen:
            issues.add("mixed_vendor")
        if any(owners.get(i) != n for i in amounts):
            issues.add("invoice_reused")
        result.append({
            "check": n,
            "interval": index[n],
            "vendor": vendor if not issues else None,
            "status": "review" if issues else "ledger_only",
            "reasons": sorted(issues),
            "invoices": {} if issues else dict(sorted(amounts.items())),
            "ledgerCents": None if issues else sum(amounts.values()),
        })
    return {"references": len(counts), "rows": sum(counts.values()), "leads": result}


def _scan(stream, targets, min_rows, ranges=None):
    # Keep numeric references and aggregate targets only. No raw lines or arbitrary
    # text from the CSV reach the result or logs.
    reader = csv.reader(stream, strict=True)
    header = [c.strip() for c in next(reader, [])]
    require(
        len(header) == len(set(header)) and set(FIELDS) <= set(header), "ledger_columns"
    )
    indexes = {key: header.index(key) for key in FIELDS}
    digest = _fingerprint(header)
    row_hashes, seen, owners = [], set(), {}
    refs = {r["check"]: r for r in targets["checks"]}
    require(len(refs) == len(targets["checks"]) > 0, "duplicate_check")
    amounts, reasons = {}, {}
    index = _intervals(ranges or [], refs)
    counts, leads = Counter(), {}
    latest = ""
    now = datetime.now(UTC).date().isoformat()
    for values in reader:
        require(
            len(values) == len(header) and len(row_hashes) < 1_500_000, "ledger_shape"
        )
        row_hashes.append(_fingerprint(values).digest())
        uid = values[indexes["uniqueid"]].strip()
        require(0 < len(uid) <= 256 and uid not in seen, "invalid_distribution_id")
        seen.add(uid)
        posted = _posting(values[indexes["date"]])
        require(posted <= now, "future_posting")
        latest = max(posted, latest)
        raw = values[indexes["paymentchecknumber"]].strip()
        require(re.fullmatch("[0-9]{1,15}", raw), "invalid_check_number")
        number = str(int(raw))
        invoice = values[indexes["invoiceid"]].strip()
        require(len(invoice) <= 64, "invoice_length")
        # Even a second check outside the monitored list can imply a reissue
        # or split. Never infer the relationship from a matching amount.
        if invoice and owners.setdefault(invoice, number) != number:
            owners[invoice] = None
        if number in index:
            counts[number] += 1
            vendor = values[indexes["vendorid"]].strip().zfill(6)
            if vendor in targets["vendors"]:
                first, totals, issues, count = leads.get(number, (vendor, Counter(), set(), 0))
                _distribution(
                    {key: values[i].strip() for key, i in indexes.items()},
                    {"vendor": first, "issued": None},
                    targets["vendors"][first],
                    totals,
                    issues,
                )
                leads[number] = (first, totals, issues, count + 1)
        if number in refs:
            ref = refs[number]
            row = {key: values[i].strip() for key, i in indexes.items()}
            _distribution(
                row,
                ref,
                targets["vendors"][ref["vendor"]],
                amounts.setdefault(number, Counter()),
                reasons.setdefault(number, set()),
            )
    require(len(row_hashes) >= max(min_rows, 1), "incomplete_ledger")
    row_hashes.sort()
    for token in row_hashes:
        digest.update(token)
    checks = []
    for number, ref in sorted(refs.items()):
        issues = reasons.get(number, set())
        allocated = dict(sorted(amounts.get(number, {}).items()))
        status = "missing"
        if number in amounts:
            if any(owners.get(i) != number for i in allocated):
                issues.add("invoice_reused")
            if sum(allocated.values()) != ref["cents"]:
                issues.add("whole_check_total")
            if ref["cohort"] == "historical" and allocated != ref["invoices"]:
                issues.add("allocation_changed")
            status = "review" if issues else "ledger_match"
        source = targets["registers"][ref["document"]]
        # Some runs include future-dated checks. Preserve the generation date
        # separately so a printed date never becomes evidence of clearing.
        item = {
            k: ref[k]
            for k in ("check", "vendor", "cohort", "cents", "issued", "cleared")
        }
        checks.append(
            dict(
                **item,
                status=status,
                reasons=sorted(issues),
                sha256=source["sha256"],
                registerGenerated=source["generated"],
                postdated=ref["issued"] > source["generated"],
                sourceUrl=source["sourceUrl"] + "#page=" + str(ref["page"]),
                invoices=allocated if status == "ledger_match" else {},
                matchedCents=ref["cents"] if status == "ledger_match" else 0,
            )
        )
    summary = {k: sum(r["status"] == k for r in checks) for k in ("review", "missing")}
    for cohort in ("historical", "tracked"):
        members = [r for r in checks if r["cohort"] == cohort]
        summary[cohort] = len(members)
        summary[cohort + "Matched"] = sum(
            r["status"] == "ledger_match" for r in members
        )
        summary[cohort + "MatchedCents"] = sum(r["matchedCents"] for r in members)
    outstanding = [
        r for r in checks if r["cohort"] == "tracked" and r["status"] != "ledger_match"
    ]
    summary.update(
        trackedOpen=len(outstanding),
        trackedOpenCents=sum(r["cents"] for r in outstanding),
    )
    result = {
        "rows": len(seen),
        "latest": latest,
        "rowsSha256": digest.hexdigest(),
        "checks": checks,
        "summary": summary,
    }
    if ranges is not None:
        result["registerGaps"] = _gap_result(ranges, index, counts, leads, owners)
    return result


def follow_register(section, previous):
    """Carry previously seen checks across a moving ledger cutoff using pinned register evidence."""
    reg = section["register"]
    require(
        reg["status"] == "verified"
        and reg["vendorLedgerHash"] == section["data"]["rowsSha256"],
        "register_held",
    )
    refs = json.loads(TARGETS.read_bytes())
    known = {r["check"]: r for r in refs["checks"]}
    additional = {}
    periods = {p["sha256"]: p for p in reg["series"]["periods"]}
    for row in reg["vendorChecks"]:
        p = periods[row["sha256"]]
        doc = REGISTER.fullmatch(p["sourceUrl"])
        require(
            doc
            and 0 < row["registerPage"] <= p["page"]
            and p["start"] <= row["issued"] <= p["end"],
            "register_location",
        )
        require(row["check"] not in additional, "duplicate_register_check")
        additional[row["check"]] = {
            "check": row["check"],
            "vendor": row["vendorCode"],
            "cohort": "tracked",
            "issued": row["issued"],
            "cleared": row["cleared"],
            "cents": row["wholeCheckCents"],
            "page": row["registerPage"],
            "document": doc[1],
            "sourceUrl": p["sourceUrl"],
            "generated": p["generated"],
            "sha256": p["sha256"],
        }
    keep = {}
    for row in [*previous.values(), *additional.values()]:
        n = row["check"]
        doc = REGISTER.fullmatch(row["sourceUrl"])
        require(doc and doc[1] == row["document"], "document_link")
        require(
            re.fullmatch(r"[0-9]{9}", n)
            and row["vendor"] in refs["vendors"]
            and row["cohort"] == "tracked"
            and type(row["cents"]) is int
            and 0 < row["cents"] < 2**53
            and type(row["page"]) is int
            and row["page"] > 0
            and re.fullmatch("[0-9a-f]{64}", row["sha256"])
            and re.fullmatch("[0-9]{1,12}", row["document"]),
            "invalid_vendor_check",
        )
        for field in ("issued", "generated"):
            require(
                date.fromisoformat(row[field]).isoformat() == row[field],
                "register_date",
            )
        require(
            row["cleared"] is None
            or date.fromisoformat(row["issued"])
            <= date.fromisoformat(row["cleared"])
            <= date.fromisoformat(row["generated"]),
            "register_clearing",
        )
        if n in known:
            original = known[n]
            require(
                all(
                    original[k] == v
                    for k, v in row.items()
                    if k not in {"generated", "sha256", "sourceUrl"}
                )
                and refs["registers"][original["document"]]
                == {k: row[k] for k in ("generated", "sha256", "sourceUrl")},
                "reviewed_register_changed",
            )
        else:
            require(keep.setdefault(n, row) == row, "new_register_conflict")
    require(len(keep) <= 10000, "target_limit")
    return keep


def audit_payments(path: Path, min_rows=168347, extra=None, ranges=None):
    """Check a complete public export. A lower floor is for partial-file preview only.

    Callers should bind rowsSha256 to the published release before using a
    result as corroboration. Never clear previously open cases on failed input.
    """
    path = Path(path)
    require(path.is_file() and not path.is_symlink(), "ledger_file")
    require(0 < path.stat().st_size <= 300_000_000, "ledger_size")
    targets = json.loads(TARGETS.read_bytes())
    for row in (extra or {}).values():
        doc = {k: row[k] for k in ("sha256", "generated", "sourceUrl")}
        require(
            targets["registers"].setdefault(row["document"], doc) == doc,
            "document_mismatch",
        )
        targets["checks"].append(row)
    try:
        with path.open("rb") as binary:
            before = _digest(binary)
            binary.seek(0)
            with TextIOWrapper(binary, encoding="utf-8-sig", newline="") as stream:
                result = _scan(stream, targets, min_rows, ranges)
                require(before == _digest(binary), "ledger_changed")
    except (csv.Error, UnicodeError, OSError):
        raise ValueError("ledger_unreadable") from None
    return dict(ledgerSha256=before, **result)
