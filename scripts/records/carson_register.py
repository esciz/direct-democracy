"""Reconcile the latest separate AP register. Never import check, payee or payroll details."""
from datetime import datetime, timezone
import hashlib
import re
import subprocess

from carson_packets import ARCHIVE, ATTACHMENT, CITY, STAFF, archive_rows, plain, printed

PERIOD = re.compile(r"ratifying the approval of bills and other requests for payments by the City Manager "
                    r"for the period of (\w+ \d+, \d{4}),? through (\w+ \d+, \d{4})\.")
MONEY = r"-?(?:\d{1,3}(?:,\d{3})*)?\.\d{2}"
CHECK = re.compile(r"(\d+) (\d{2}/\d{2}/\d{4}) (PRINTED|WIRE|MANUAL|VOID) \d{6} (.+?) "
                   rf"({MONEY})(?: \d+ (\d{{2}}/\d{{2}}/\d{{4}}))?")
TITLE = "City of Carson City AP CHECK RECONCILIATION REGISTER"


def require(ok):
    if not ok:
        raise ValueError("Review the city payment register")


def cents(raw):
    return int(raw.replace(",", "").replace(".", ""))


def day(raw):
    return datetime.strptime(raw, "%m/%d/%Y").date().isoformat()


def reconcile(pages, start, end, meeting, stated):
    """Check row count, dates, both printed totals and the staff statement independently."""
    ids = set()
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
            require(total and account_total == total.groups() and len(ids) == int(total[1]) > 0 and
                    outstanding + voids == cents(total[2]) and cleared == cents(total[3]) and
                    outstanding + voids + cleared == stated)
            return dict(count=len(ids), generated=generated, page=number, statedCents=stated, clearedCents=cleared,
                        outstandingCents=outstanding, voidCents=voids, voidCount=void_count,
                        earlyClearCount=early, postdatedCount=postdated)
        require(not account_total and "FOR CASH ACCOUNT: 999 101000 FOR: All Except Stale" in text)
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
            require(row and not re.search(r"\d\.\d\d\b|\d\d/\d\d/\d{4}", row[4]) and row[1] not in ids)
            ids.add(row[1])
            issued, amount = day(row[2]), cents(row[5])
            require(start <= issued <= end)
            postdated += issued > generated
            if row[3] == "VOID":
                require(not row[6])
                voids += amount
                void_count += 1
            elif row[6]:
                require(day(row[6]) <= generated)
                early += day(row[6]) < issued
                cleared += amount
            else:
                outstanding += amount
    raise ValueError("Missing register totals")


def latest_item(tmp, clip_id=None):
    # Reuse only this run's archive and agendas from the minutes monitor.
    rows = archive_rows((tmp / "carson-archive").read_text())
    for meeting, clip in sorted(((d, c) for c, (d, body, _) in rows.items()
                                 if body == "Board of Supervisors" and (clip_id is None or clip_id == c)),
                                reverse=True)[:4]:
        agenda = (tmp / f"carson-agenda-{clip}").read_text()
        header = plain(agenda)[:1000].lower()
        require(printed(meeting).lower() in header and "board of supervisors" in header)
        found = []
        for section in agenda.split("Click Here for Staff Report"):
            text = plain(section)
            if "ratifying the approval of bills" not in text.lower():
                continue
            period = PERIOD.search(text)
            item = re.search(r"\b(\d+\.[a-zA-Z]) For Possible Action:", text)
            urls = re.findall(r'href="([^"]+)"', section)
            require(item and period and len(urls) == 1 and STAFF.fullmatch(urls[0]))
            found.append((meeting, item[1], period[0], urls[0]))
        if found:
            require(len(found) == 1)
            return found[0]
    raise ValueError("No city payment register located")


def monitor(tmp, fetch, previous, clip_id=None):
    prior = (previous or {}).get("data")
    attempted = datetime.now(timezone.utc).isoformat(timespec="seconds")
    try:
        meeting, item, title, staff_url = latest_item(tmp, clip_id)
        staff, pdf = tmp / "register-cover", tmp / "register.pdf"
        fetch(staff_url, staff)
        raw = staff.read_text()
        text = plain(raw)
        require(f"Agenda Item No: {item} STAFF REPORT Report To: Board of Supervisors Meeting Date: " +
                printed(meeting) in text and title in text)
        start, end = [datetime.strptime(d, "%B %d, %Y").date().isoformat() for d in PERIOD.fullmatch(title).groups()]
        require(start <= end < meeting <= attempted[:10] and (not prior or end >= prior["end"]))
        amounts = re.findall(rf"Accounts Payable & Wire Transfers \$({MONEY}) ", text)
        links = [s for s in re.findall(r'href="([^"]+)"', raw) if ATTACHMENT.fullmatch(s)]
        require(len(amounts) == len(links) == 1 and "ratify" in links[0].lower())
        fetch(links[0], pdf)
        with pdf.open("rb") as stream:
            require(stream.read(5) == b"%PDF-")
        sha = hashlib.sha256(pdf.read_bytes()).hexdigest()
        require(not prior or end != prior["end"] or sha == prior["sha256"])
        # Stop at the AP final total. Payroll pages never leave the temporary directory.
        raw = subprocess.run(["pdftotext", "-layout", "-l", "50", str(pdf), "-"], check=True,
                             timeout=20, capture_output=True).stdout.decode()
        totals = reconcile(raw.split("\f"), start, end, meeting, cents(amounts[0]))
        data = dict(checkedAt=attempted, start=start, end=end, meeting=meeting, sourceUrl=links[0],
                    staffUrl=staff_url, sha256=sha, **totals)
        return dict(status="verified", attemptedAt=attempted, data=data)
    except (KeyError, OSError, ValueError, subprocess.SubprocessError):
        return dict(status="held", attemptedAt=attempted, data=prior)


if __name__ == "__main__":
    # Recheck named periods independently of the nightly run. For example,
    # python3 -B scripts/records/carson_register.py 2949 2974 2988
    import argparse
    import json
    from pathlib import Path
    from tempfile import TemporaryDirectory
    from refresh import fetch

    parser = argparse.ArgumentParser(description="Reconcile Carson City Board payment registers by agenda clip")
    parser.add_argument("clips", nargs="+", type=int)
    clips = parser.parse_args().clips
    if len(clips) > 8 or len(set(clips)) != len(clips):
        parser.error("Choose one to eight distinct Board clips")
    checks = {}
    with TemporaryDirectory() as directory:
        root = Path(directory)
        archive = root / "carson-archive"
        fetch(ARCHIVE, archive)
        rows = archive_rows(archive.read_text())
        for clip in clips:
            if clip not in rows or rows[clip][1] != "Board of Supervisors":
                parser.error(f"Unrecognized Board clip {clip}")
            fetch(CITY + f"/AgendaViewer.php?view_id=2&clip_id={clip}", root / f"carson-agenda-{clip}")
            checks[clip] = monitor(root, fetch, None, clip)
    print(json.dumps(checks, indent=2))
    if any(check["status"] != "verified" for check in checks.values()):
        raise SystemExit("Review the unresolved payment registers.")
