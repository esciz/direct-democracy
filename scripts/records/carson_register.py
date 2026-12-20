"""Reconcile AP totals and retain check evidence only for reviewed vendor identities."""
import csv
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
import re
import subprocess

from carson_packets import ARCHIVE, ATTACHMENT, CITY, STAFF, archive_rows, plain, printed

PERIOD = re.compile(r"ratifying the approval of bills and other requests for payments by the City Manager "
                    r"for the period of (\w+ \d+, \d{4}),? through (\w+ \d+, \d{4})\.")
MONEY = r"-?(?:\d{1,3}(?:,\d{3})*)?\.\d{2}"
CHECK = re.compile(r"(\d+) (\d{2}/\d{2}/\d{4}) (PRINTED|WIRE|MANUAL|VOID) \d{6} (.+?) "
                   rf"({MONEY})(?: \d+ (\d{{2}}/\d{{2}}/\d{{4}}))?")
TITLE = "City of Carson City AP CHECK RECONCILIATION REGISTER"
# Independent live downloads from the first reviewed series. Check even on
# a new worker with no prior checkpoint. Changed PDFs need a fresh review.
REVIEWED_DIGESTS = {
    "2026-10-02": "d464fc80630964245345cdc82091ff3a94484e1495ce99bc78c6e938937f7a83",
    "2026-11-06": "a29b9050a2cb24d3b1a2968a3b57ce84791928816dddc1f2d0262dd541e6548a",
    "2026-12-04": "ebe49718e97bfe3bcad1aa27724590550302145334f45b661efe1ae94e861973",
}
# Exact names as printed in the 25-column register. Never match a substring
# or carry through a name from an unreviewed check or a payroll attachment.
VENDOR_NAMES = {
    "002057": "TYLER TECHNOLOGIES INC",
    "001131": "LUMOS & ASSOCIATES, INC",
    "004204": "STEARNS, CONRAD AND SCHMI",
    "006235": "SUNSTATE COMPANIES, LLC",
    "001896": "SOLENIS LLC",
    "001740": "RON WOOD FAMILY RESOURCE",
    "000477": "CARSON CITY COMMUNITY COU",
    "000267": "BOYS & GIRLS CLUB OF WEST",
    "000356": "CARSON CITY SENIOR CITIZE",
    "007530": "CARSON CITY RURAL CHILD A",
}
# Independent row-level check on text extraction from the three baseline
# registers. Bind all 41 matching rows before excluding overlaps so that
# this still works when the date of the city CSV moves forward.
REVIEWED_VENDOR_ROWS = {
    "2026-10-02": "fe79d4fee79080a442bc92e8d15a2d8f8ac1f25509690f2fa051a9eb84be5ee7",
    "2026-11-06": "b1bee80fb6b515fc33bd2ed70c00f4e8f5d8ce446bd5bd14c53fde3fb39caab0",
    "2026-12-04": "192a23c2ded124a721e5ecc702a9c6ab447cdc02d3a19832dcb77eeec19cf339",
}
MAX_AGENDAS = 36
MAX_REGISTERS = 12
SAFE_CENTS = (1 << 53) - 1


class RegisterConflict(ValueError):
    """Only fixed, non-identifying review codes may appear in status reports."""


def require(ok, reason=None):
    if not ok:
        if reason:
            raise RegisterConflict(reason)
        raise ValueError("Review the city payment register")


def cents(raw):
    amount = int(raw.replace(",", "").replace(".", ""))
    require(abs(amount) <= SAFE_CENTS)
    return amount


def day(raw):
    return datetime.strptime(raw, "%m/%d/%Y").date().isoformat()


def reconcile(pages, start, end, meeting, stated, entries=None, *, scope="All Except Stale", vendor_rows=None):
    """Check row count, dates, both printed totals and the staff statement independently."""
    require(scope in ("All Except Stale", "Cleared and Uncleared"))
    checks = {}
    cleared = outstanding = voids = void_count = early = postdated = 0
    account_total = generated = None
    for number, page in enumerate(pages, 1):
        text = " ".join(page.split())
        footer = re.search(r"Report generated: (\S+) \d+:\d+ Page (\d+)\b", text)
        require(text.startswith(TITLE) and footer and int(footer[2]) == number)
        generated = generated or day(footer[1])
        require(day(footer[1]) == generated and start <= generated <= meeting)
        if "FINAL TOTAL" in text:
            total = re.search(rf"UNCLEARED CLEARED (\d+) CHECKS FINAL TOTAL ({MONEY}) ({MONEY}) \*\* END OF REPORT", text)
            require(total and account_total == total.groups() and len(checks) == int(total[1]) > 0 and
                    outstanding + voids == cents(total[2]) and cleared == cents(total[3]) and
                    outstanding + voids + cleared == stated)
            require(all(abs(n) <= SAFE_CENTS for n in (cleared, outstanding, voids)))
            if entries is not None:
                entries.update(checks)
            return dict(count=len(checks), generated=generated, page=number, statedCents=stated, clearedCents=cleared,
                        outstandingCents=outstanding, voidCents=voids, voidCount=void_count,
                        earlyClearCount=early, postdatedCount=postdated)
        require(not account_total and "FOR CASH ACCOUNT: 999 101000 FOR: " + scope in text)
        header = "CHECK # CHECK DATE TYPE VENDOR NAME UNCLEARED CLEARED BATCH CLEAR DATE"
        lines = [" ".join(line.split()) for line in page.splitlines() if line.strip()]
        require(lines.count(header) == 1)
        for line in lines[lines.index(header) + 1:]:
            if line.startswith("Report generated:"):
                break
            require(not account_total)
            summary = re.fullmatch(rf"(\d+) CHECKS CASH ACCOUNT TOTAL ({MONEY}) ({MONEY})", line)
            if summary:
                account_total = summary.groups()
                continue
            row = CHECK.fullmatch(line)
            require(row and not re.search(r"\d\.\d\d\b|\d\d/\d\d/\d{4}", row[4]) and len(row[1]) <= 18)
            key = int(row[1])
            require(key > 0)
            require(key not in checks, "repeated_check")
            issued, amount = day(row[2]), cents(row[5])
            require(start <= issued <= end)
            # Keep only the number and attributes necessary to check for overlap.
            # This dictionary is discarded before anything is written to disk.
            clear_date = day(row[6]) if row[6] else None
            checks[key] = (issued, amount, row[3] == "VOID", clear_date)
            if vendor_rows is not None:
                vendor = line.split()[3]
                if vendor in VENDOR_NAMES or row[4] in VENDOR_NAMES.values():
                    require(VENDOR_NAMES.get(vendor) == row[4], "changed_vendor")
                    vendor_rows[key] = (vendor, number, row[3])
            postdated += issued > generated
            if row[3] == "VOID":
                require(not clear_date)
                voids += amount
                void_count += 1
            elif clear_date:
                require(clear_date <= generated)
                early += clear_date < issued
                cleared += amount
            else:
                outstanding += amount
    raise ValueError("Missing register totals")


def agenda_items(agenda, meeting):
    header = plain(agenda)[:1000].lower()
    require(printed(meeting).lower() in header and "board of supervisors" in header)
    found = set()
    for section in agenda.split("Click Here for Staff Report"):
        text = plain(section)
        if not re.search(r"ratif\w* [^.]*?bills|bills and other requests for payments", text, re.I):
            continue
        periods = list(PERIOD.finditer(text))
        items = re.findall(r"\b(\d+\.[a-zA-Z]) For Possible Action:", text)
        urls = re.findall(r'href="([^"]+)"', section)
        require(len(items) == len(periods) == len(urls) == 1 and STAFF.fullmatch(urls[0]))
        found.add((meeting, items[0], periods[0][0], urls[0]))
    return sorted(found)


def latest_item(tmp, clip_id=None):
    rows = archive_rows((tmp / "carson-archive").read_text())
    for meeting, clip in sorted(((d, c) for c, (d, body, _) in rows.items()
                                 if body == "Board of Supervisors" and (clip_id is None or clip_id == c)),
                                reverse=True)[:4]:
        found = agenda_items((tmp / f"carson-agenda-{clip}").read_text(), meeting)
        if found:
            require(len(found) == 1)
            return found[0]
    raise ValueError("No city payment register located")


def read_register(tmp, fetch, item_info, attempted):
    meeting, item, title, staff_url = item_info
    staff, pdf = tmp / "register-cover", tmp / "register.pdf"
    fetch(staff_url, staff)
    raw = staff.read_text()
    text = plain(raw)
    require(f"Agenda Item No: {item} STAFF REPORT Report To: Board of Supervisors Meeting Date: " +
            printed(meeting) in text and title in text)
    start, end = [datetime.strptime(d, "%B %d, %Y").date().isoformat() for d in PERIOD.fullmatch(title).groups()]
    require(start <= end < meeting <= attempted[:10])
    amounts = re.findall(rf"Accounts Payable & Wire Transfers \$({MONEY}) ", text)
    links = [s for s in re.findall(r'href="([^"]+)"', raw) if ATTACHMENT.fullmatch(s)]
    require(len(amounts) == len(links) == 1 and "ratify" in links[0].lower())
    fetch(links[0], pdf)
    with pdf.open("rb") as stream:
        require(stream.read(5) == b"%PDF-")
    sha = hashlib.sha256(pdf.read_bytes()).hexdigest()
    # The AP final total ends the register. Do not process later payroll reports.
    raw = subprocess.run(["pdftotext", "-layout", "-l", "50", str(pdf), "-"], check=True,
                         timeout=20, capture_output=True).stdout.decode()
    entries, vendor_rows = {}, {}
    totals = reconcile(raw.split("\f"), start, end, meeting, cents(amounts[0]), entries,
                       vendor_rows=vendor_rows)
    data = dict(checkedAt=attempted, start=start, end=end, meeting=meeting, sourceUrl=links[0],
                staffUrl=staff_url, sha256=sha, **totals)
    return data, entries, vendor_rows


def monitor(tmp, fetch, previous, clip_id=None):
    prior = (previous or {}).get("data")
    attempted = datetime.now(timezone.utc).isoformat(timespec="seconds")
    try:
        data, _, _ = read_register(tmp, fetch, latest_item(tmp, clip_id), attempted)
        require(not prior or data["end"] > prior["end"] or
                data["end"] == prior["end"] and data["sha256"] == prior["sha256"])
        return dict(status="verified", attemptedAt=attempted, data=data)
    except (KeyError, OSError, ValueError, subprocess.SubprocessError):
        return dict(status="held", attemptedAt=attempted, data=prior)


def ledger_docs(path, ledger):
    """Use the exact CSV that passed the project's full evidence checks."""
    require(ledger["status"] == "verified")
    data = ledger["data"]
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b""):
            digest.update(chunk)
    require(digest.hexdigest() == data["sha256"])
    documents = set()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream, strict=True)
        fields = [field.strip() for field in next(reader, [])]
        require(fields.count("paymentchecknumber") == fields.count("date") == 1)
        doc, posted = fields.index("paymentchecknumber"), fields.index("date")
        rows, latest = 0, ""
        for row in reader:
            require(len(row) == len(fields) and re.fullmatch(r"[0-9]{1,18}", row[doc]))
            rows += 1
            latest = max(latest, row[posted][:10])
            if int(row[doc]):  # Non-check distributions use a zero placeholder.
                documents.add(int(row[doc]))
    require(latest == data["latest"] and rows == data["rows"] > 0 and date.fromisoformat(latest).isoformat() == latest)
    return latest, documents


def discover(tmp, fetch, cutoff, previous_end, today):
    """Inspect every Board agenda in the active window, including special meetings."""
    archive = (tmp / "carson-archive").read_text()
    require(archive.rstrip().lower().endswith("</html>"))
    rows = archive_rows(archive)
    board = sorted((d, c) for c, (d, body, _) in rows.items() if body == "Board of Supervisors" and d <= today)
    # A current ledger can still have a new register to check. Search at
    # least the last four agendas, and always include the prior latest item.
    boundary = min(cutoff, previous_end or cutoff)
    active = sorted(set(board[-4:]) | {(d, c) for d, c in board if d > boundary})
    require(active)
    require(len(active) <= MAX_AGENDAS, "window_limit")
    items = set()
    for meeting, clip in active:
        path = tmp / f"carson-agenda-{clip}"
        if not path.is_file():  # The minutes monitor caches the latest eight agendas.
            fetch(CITY + f"/AgendaViewer.php?view_id=2&clip_id={clip}", path)
        agenda = path.read_text()
        require(agenda.rstrip().lower().endswith("</html>"))
        items.update(agenda_items(agenda, meeting))
        require(len(items) <= MAX_REGISTERS, "window_limit")
    require(items)
    return sorted(items)


def empty_subset():
    return dict(count=0, clearedCount=0, clearedCents=0, outstandingCount=0, outstandingCents=0,
                voidCount=0, voidCents=0, earlyClearCount=0, earlyClearCents=0, postdatedCount=0,
                ledgerOverlapCount=0)


def after_ledger(entries, cutoff, documents, generated):
    # An issue date is not a posting date. Exclude every matching check
    # number, even when the amounts differ. No vendor or invoice inference.
    result = empty_subset()
    for key, (issued, amount, void, cleared) in entries.items():
        if issued <= cutoff:
            continue
        if key in documents:
            result["ledgerOverlapCount"] += 1
            continue
        result["count"] += 1
        category = "void" if void else "cleared" if cleared else "outstanding"
        result[category + "Count"] += 1
        result[category + "Cents"] += amount
        if cleared and cleared < issued:
            result["earlyClearCount"] += 1
            result["earlyClearCents"] += amount
        result["postdatedCount"] += issued > generated
    require(all(abs(n) <= SAFE_CENTS for n in result.values()))
    return result


def unchanged(first, second):
    # Replacements, even if dollar amounts agree, need an evidence review.
    return all(first[key] == second[key] for key in (
        "start", "end", "generated", "meeting", "page", "sha256", "staffUrl", "sourceUrl",
        "count", "clearedCents", "outstandingCents", "voidCents", "voidCount", "earlyClearCount",
        "postdatedCount", "statedCents"))


def later_checks(period, entries, vendors, cutoff, documents):
    """A strict subset of the balanced AP totals, never a project allocation."""
    selected = []
    rows = []
    for key, (code, page, kind) in vendors.items():
        issued, amount, void, cleared = entries[key]
        rows.append((key, code, page, kind, issued, cleared, amount))
        if issued <= cutoff or key in documents or void:
            continue
        require(kind == "PRINTED" and 1 <= page < period["page"] and amount > 0 and
                issued <= (cleared or period["generated"]) <= period["generated"], "vendor_review")
        selected.append(dict(vendorCode=code, check=str(key), issued=issued, cleared=cleared,
                             wholeCheckCents=amount, registerPage=page, sha256=period["sha256"]))
    expected = REVIEWED_VENDOR_ROWS.get(period["end"])
    if expected:
        encoded = json.dumps(sorted(rows), separators=(",", ":")).encode()
        require(hashlib.sha256(encoded).hexdigest() == expected, "changed_vendor")
    for status in ("cleared", "outstanding"):
        amounts = [r["wholeCheckCents"] for r in selected if bool(r["cleared"]) == (status == "cleared")]
        subset = period["afterLedger"]
        require(len(amounts) <= subset[status + "Count"] and sum(amounts) <= subset[status + "Cents"],
                "vendor_review")
    return selected


def build_series(items, read, cutoff, documents, previous, attempted):
    old = previous.get("series") or {}
    require(cutoff >= old.get("ledgerThrough", "") and attempted >= old.get("checkedAt", ""))
    prior = old.get("periods") or ([previous["data"]] if previous.get("data") else [])
    seen, hashes, periods, selected = set(), set(), {}, []
    for item in items:
        register, entries, vendors = read(item)
        end = register["end"]
        if end in REVIEWED_DIGESTS:
            require(register["sha256"] == REVIEWED_DIGESTS[end], "changed_register")
        if end in periods:
            require(unchanged(periods[end], register), "changed_register")
            continue  # Same attachment and staff reference listed more than once.
        require(register["count"] == len(entries))
        require(register["sha256"] not in hashes, "changed_register")
        require(seen.isdisjoint(entries), "repeated_check")
        seen.update(entries)
        hashes.add(register["sha256"])
        periods[end] = dict(register, afterLedger=after_ledger(entries, cutoff, documents, register["generated"]))
        selected.extend(later_checks(periods[end], entries, vendors, cutoff, documents))

    for p in prior:
        end = p["end"]
        if end in periods:
            require(unchanged(p, periods[end]), "changed_register")
        else:
            # Archive a previously checked period only once the ledger
            # covers it entirely. Keep the genuine earlier checkedAt.
            require(end <= cutoff and end != prior[-1]["end"] and p["sha256"] not in hashes, "missing_period")
            hashes.add(p["sha256"])
            periods[end] = dict(p, afterLedger=empty_subset())

    ordered = [periods[end] for end in sorted(periods)]
    require(ordered)
    # A cold start has no previous archive to reveal a missing agenda.
    # Keep the reviewed periods in view until their dates enter the ledger.
    if cutoff >= "2026-09-18":
        require(all(end <= cutoff or end in periods for end in REVIEWED_DIGESTS), "missing_period")
    gaps, total = [], empty_subset()
    cursor = date.fromisoformat(cutoff) + timedelta(days=1)
    for index, p in enumerate(ordered):
        require(not index or ordered[index - 1]["end"] < p["start"], "overlapping_period")
        start, end = date.fromisoformat(p["start"]), date.fromisoformat(p["end"])
        require(start <= end)
        if start > cursor:  # Calendar days, including weekends and holidays.
            gaps.append(dict(start=cursor.isoformat(), end=(start - timedelta(days=1)).isoformat()))
        cursor = max(cursor, end + timedelta(days=1))
        for name in total:
            total[name] += p["afterLedger"][name]
            require(abs(total[name]) <= SAFE_CENTS)
    series = dict(ledgerThrough=cutoff, checkedAt=attempted, through=ordered[-1]["end"],
                  periods=ordered, gaps=gaps, afterLedger=total)
    selected.sort(key=lambda row: int(row["check"]))
    # A subsequent run must reproduce the same checks from archived PDFs
    # until the ledger catches up, even for new, automatically found periods.
    if "vendorChecks" in previous:
        prior_hashes = {p["sha256"] for p in prior}
        current = [r for r in selected if r["sha256"] in prior_hashes]
        expected = [r for r in previous["vendorChecks"] if r["issued"] > cutoff and int(r["check"]) not in documents]
        require(current == expected, "changed_vendor")
    return series, selected


def monitor_series(tmp, fetch, previous, ledger):
    previous = previous or {}
    attempted = datetime.now(timezone.utc).isoformat(timespec="seconds")
    stage = "ledger"
    try:
        cutoff, documents = ledger_docs(tmp / "carson.csv", ledger)
        stage = "agenda"
        items = discover(tmp, fetch, cutoff, (previous.get("data") or {}).get("end"), attempted[:10])
        stage = "reconciliation"
        series, selected = build_series(items, lambda item: read_register(tmp, fetch, item, attempted),
                                        cutoff, documents, previous, attempted)
        latest = {k: v for k, v in series["periods"][-1].items() if k != "afterLedger"}
        return dict(status="verified", attemptedAt=attempted, data=latest, series=series, vendorChecks=selected,
                    vendorLedgerHash=ledger["data"].get("rowsSha256") or ledger["data"]["sha256"])
    except (KeyError, TypeError, ValueError, OSError, csv.Error, subprocess.SubprocessError) as error:
        if isinstance(error, RegisterConflict):
            stage = str(error)
        # Never substitute a partial series for a verified one or give a
        # retained period today's timestamp. Do not log individual check data.
        return {**previous, "status": "held", "reason": stage, "attemptedAt": attempted,
                "data": previous.get("data")}


if __name__ == "__main__":
    # Recheck named periods independently of the nightly run. For example,
    # python3 -B scripts/records/carson_register.py 2949 2974 2988
    import argparse
    from pathlib import Path
    from tempfile import TemporaryDirectory
    from refresh import SEED, fetch, refresh

    parser = argparse.ArgumentParser(description="Independently recheck Carson City payment registers")
    parser.add_argument("--series", action="store_true",
                        help="Verify the live ledger and discover all subsequent Board registers")
    parser.add_argument("clips", nargs="*", type=int)
    options = parser.parse_args()
    clips = options.clips
    if bool(clips) == options.series:
        parser.error("Specify agenda clips or --series")
    if len(clips) > 8 or len(set(clips)) != len(clips):
        parser.error("Choose one to eight distinct Board clips")
    checks = {}
    with TemporaryDirectory() as directory:
        root = Path(directory)
        archive = root / "carson-archive"
        fetch(ARCHIVE, archive)
        if options.series:
            # Emit the reconciled series and reviewed-vendor checks only.
            from contextlib import redirect_stdout
            import sys
            with redirect_stdout(sys.stderr):
                ledger = refresh("carson", root / "carson.csv", json.loads(SEED.read_bytes()), {}, True)
                result = monitor_series(root, fetch, None, ledger)
            print(json.dumps(result, indent=2))
            raise SystemExit(0 if result["status"] == "verified" else 1)
        rows = archive_rows(archive.read_text())
        for clip in clips:
            if clip not in rows or rows[clip][1] != "Board of Supervisors":
                parser.error(f"Unrecognized Board clip {clip}")
            fetch(CITY + f"/AgendaViewer.php?view_id=2&clip_id={clip}", root / f"carson-agenda-{clip}")
            checks[clip] = monitor(root, fetch, None, clip)
    print(json.dumps(checks, indent=2))
    if any(check["status"] != "verified" for check in checks.values()):
        raise SystemExit("Review the unresolved payment registers.")
