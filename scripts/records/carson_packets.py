"""Check agenda attachments for minutes before the city posts standalone copies."""
from datetime import date, datetime
import hashlib
import html
import json
from pathlib import Path
import re
import subprocess

DRAFTS = Path(__file__).resolve().parents[2] / "data/seed/carson-draft-minutes.json"
CITY = "https://carsoncity.granicus.com"
ARCHIVE = CITY + "/ViewPublisher.php?view_id=2"
STAFF = re.compile(r'https://d2kbkoa27fdvtw\.cloudfront\.net/carsoncity/[a-f0-9]{25,48}\.html')
ATTACHMENT = re.compile(r'https://carsoncity\.granicus\.com/services/legistar/download/pdf/\d+/[\w.-]+\.pdf')
BODIES = ("Board of Supervisors", "Planning Commission")
ERRORS = (ValueError, OSError, subprocess.SubprocessError)


def plain(s):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", s)).split())


def printed(day):
    d = date.fromisoformat(day)
    return f"{d:%B} {d.day}, {d.year}"


def require(ok):
    if not ok:
        raise ValueError("Check the agenda, attachment identity or recorded vote")


def archive_rows(markup):
    rows = {}
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", markup, re.I | re.S):
        m = re.search(r'AgendaViewer\.php\?view_id=2&clip_id=(\d+)"', html.unescape(row))
        identity = re.search(r"Name, (.*?) Date, (\w{3} \d{1,2}, \d{4})", plain(row))
        if not m or not identity:
            continue
        body = identity[1].split(" and ", 1)[0]
        if body not in BODIES:
            continue
        day = datetime.strptime(identity[2], "%b %d, %Y").date().isoformat()
        clip = int(m[1])
        result = (day, body, bool(re.search(r"MinutesViewer\.php\?", row, re.I)))
        require(clip not in rows or rows[clip] == result)
        rows[clip] = result
    require(rows)
    return rows


def approval_links(agenda, day, body):
    header = plain(agenda)[:1000].lower()
    require(printed(day).lower() in header and body.lower() in header)
    # Only follow a dated minutes item under the approval heading. Ignore all
    # other staff documents, even if the agenda mentions an earlier meeting.
    previous = 0
    active = False
    for link in re.finditer(r'<a\b[^>]*\bhref="([^"]+)"[^>]*>Click Here for Staff Report</a>', agenda, re.I):
        section = plain(agenda[previous:link.start()])
        previous = link.end()
        active = active or bool(re.search(r"approval of (the )?minutes\b", section, re.I))
        if not active:
            continue
        title = re.search(r"\b(\d+\.[A-Za-z]) (\w+ \d{1,2}, \d{4})$", section)
        if not title:
            active = False
            continue
        source_day = datetime.strptime(title[2], "%B %d, %Y").date().isoformat()
        require(source_day < day and STAFF.fullmatch(link[1]))
        yield source_day, title[1], link[1]


def attachment(staff, item, day, source_day):
    text = plain(staff)
    require("Agenda Item No: " + item + " " in text and "Meeting Date: " + printed(day) in text
            and "Agenda Title: " + printed(source_day) in text)
    urls = [x for x in re.findall(r'href="([^"]+)"', staff)
            if ATTACHMENT.fullmatch(x) and "minutes" in x.lower()]
    require(len(urls) == 1)
    return urls[0]


def extract(path, body, day):
    require(path.read_bytes()[:5] == b"%PDF-")
    data = subprocess.run(["pdftotext", "-layout", "-l", "60", str(path), "-"], check=True,
                          timeout=20, capture_output=True).stdout.decode(errors="replace")
    header = " ".join(data.split())[:242].lower()
    require(body.lower() in header and "minutes" in header and printed(day).lower() in header)
    return data.split("\f")


def check_tables(pages, doc):
    # This projection covers only the enumerated unanimous votes. Another
    # result, abstention or changed attribution requires a new review.
    require(sum(page.count("RESULT:") for page in pages) == len(doc["actions"]))
    for action in doc["actions"]:
        require(1 <= action["page"] <= len(pages))
        page = pages[action["page"] - 1]
        table = dict(re.findall(r"(?m)^ *(RESULT|MOVER|SECONDER|AYES|NAYS|ABSTENTIONS|ABSENT):[ \t]+(.+?) *$", page))
        require(table.get("RESULT") == f'APPROVED ({len(doc["ayes"])}-0-0)'
                and table.get("NAYS") == table.get("ABSTENTIONS") == "None")
        for key, expected in [("MOVER", [action["mover"]]), ("SECONDER", [action["second"]]),
                              ("AYES", doc["ayes"]), ("ABSENT", doc["absent"] or ["None"])]:
            require([w for w in re.findall("[a-zA-Z]+", table.get(key, ""))
                     if w not in ("Supervisors", "Supervisor", "and", "Mayor")] == expected)


def minutes_links(markup, clip):
    # Link targets must belong to this clip, not just the surrounding day's row.
    expression = (r'(?:\bhref|<option\b[^>]*?\bvalue)="(?:https:)?//carsoncity\.granicus\.com/MinutesViewer\.php\?view_id=2&clip_id='
                  + str(clip) + r'&doc_id=([a-f0-9-]{36})"')
    return {CITY + "/MinutesViewer.php?view_id=2&clip_id=" + str(clip) + "&doc_id=" + doc
            for doc in re.findall(expression, html.unescape(markup), re.I)}


def tracked_minutes(markup, directory, watch):
    # Joint proceedings may have two PDFs. A link for the first body cannot
    # close the second. Never clear a conflict automatically when a URL changes.
    wanted = {item["clip"]: item for item in watch}
    states = {"carson-watch-" + item["day"]: "unavailable" for item in watch}
    seen = set()
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", markup, re.I | re.S):
        refs = {int(n) for n in re.findall(r'(?:AgendaViewer|MediaPlayer)\.php\?view_id=2&clip_id=(\d+)\b',
                                            html.unescape(row), re.I)}
        for clip in refs.intersection(wanted):
            item = wanted[clip]
            key = "carson-watch-" + item["day"]
            day = date.fromisoformat(item["day"])
            heading = f"Name, {item['body']} Date, {day:%b} {day.day}, {day.year} "
            documents = minutes_links(row, clip)
            changed = (clip in seen or refs != {clip} or heading not in plain(row) + " " or
                       documents != set(item["documents"]) or
                       bool(re.search(r"MinutesViewer\.php\?", row, re.I)) != bool(documents))
            seen.add(clip)
            states[key] = "review" if changed else "unchanged"
    # The school district also publishes approved minutes in a separate folder.
    school_dates = set()
    for attributes, content in re.findall(r"<tr\b([^>]*)>(.*?)</tr>", directory, re.S | re.I):
        if "data-selectable" not in attributes or not re.search(r"""data-id=["'][\w-]+["']""", attributes):
            continue
        name = re.search(r"<strong\b[^>]*>(.*?)</strong>", content, re.I | re.S)
        published = name and re.fullmatch(r"(20\d\d-\d\d-\d\d)[ -]Approved Meeting Minutes\.pdf", plain(name[1]), re.I)
        if published:
            school_dates.add(published[1])
    for item in watch:
        if item["body"] != "Carson City School Board":
            continue
        key = "carson-watch-" + item["day"]
        if item["day"] in school_dates:
            states[key] = "review"
        elif len(school_dates) < 2 and states[key] != "review":
            states[key] = "unavailable"
    return states


def scan_page(path, number):
    # A signed closing page can be the only scanned page in a text PDF.
    # Read only an expected vote or closing page, at a bounded resolution.
    require(1 <= number <= 60)
    image = path.with_suffix(".ocr")
    subprocess.run(["pdftoppm", "-f", str(number), "-l", str(number), "-singlefile",
                    "-gray", "-scale-to", "2600", "-png", str(path), str(image)],
                   check=True, timeout=20, capture_output=True)
    return subprocess.run(["tesseract", str(image) + ".png", "stdout", "-l", "eng", "--psm", "6"],
                          check=True, timeout=25, capture_output=True).stdout.decode(errors="replace")


def check_final(path, doc):
    final = doc["final"]
    require(hashlib.sha256(path.read_bytes()).hexdigest() == final["sha256"])
    # Only a manually reviewed, byte-identical copy qualifies. OCR alone
    # cannot establish signature or adoption. Ignore appended public comments.
    end = final["lastPage"]
    pages = extract(path, doc["body"], doc["day"])[:end]
    require(0 < end == len(pages) <= 60)
    for number in {end, *(action["page"] for action in doc["actions"])}:
        require(1 <= number <= end)
        if not pages[number - 1].strip():
            pages[number - 1] = scan_page(path, number)
        header = " ".join(pages[number - 1].split())[:185].lower()
        require(printed(doc["day"]).lower() in header and doc["body"].lower() in header
                and "draft" not in header and re.search(r"\bpage " + str(number) + r"\b", header))
    check_tables(pages, doc)
    day = date.fromisoformat(final["approved"])
    closing = " ".join(pages[-1].lower().split())
    require(re.search(r"\bapproved\b.{0,22}\b" + str(day.day) + r"(?:th|rd|st|nd)?[^0-9]{0,20}"
                      + day.strftime("%B").lower() + r",? " + str(day.year) + r"\b", closing))


def monitor(tmp, fetch, discoveries=None):
    docs = json.loads(DRAFTS.read_bytes())
    status = {"carson-" + d["day"]: "unavailable" for d in docs}
    status["carson-agendas"] = "unavailable"
    watch = json.loads(DRAFTS.with_name("carson-minutes-watch.json").read_bytes())
    directory = tmp / "carson-school-minutes"
    try:
        fetch(watch["district"], directory)
        district_html = directory.read_text(errors="replace")
    except ERRORS:
        district_html = ""
    known = {(d["day"], d["body"]): d for d in docs}
    first = min(d["agendaDay"] for d in docs)
    archive = tmp / "carson-archive"
    try:
        fetch(ARCHIVE, archive)
        markup = archive.read_text(errors="replace")
    except ERRORS:
        markup = ""
    status.update(tracked_minutes(markup, district_html, watch["pending"]))
    try:
        rows = archive_rows(markup)
    except ERRORS:
        return status
    for doc in docs:
        row = rows.get(doc["clip"])
        key = "carson-" + doc["day"]
        final = doc.get("final")
        links = minutes_links(markup, doc["clip"])
        if not row:
            continue
        if row[:2] != (doc["day"], doc["body"]) or row[2] != bool(final):
            status[key] = "review"
        elif final:
            if links != {final["source"]}:
                status[key] = "review"
                continue
            official = tmp / (key + ".pdf")
            try:
                fetch(final["source"], official)
                check_final(official, doc)
                status[key] = "unchanged"
            except ValueError:
                status[key] = "review"
            except (OSError, subprocess.SubprocessError):
                status[key] = "unavailable"
        if discoveries is not None and links:
            discoveries.append(dict(day=doc["day"], clip=doc["clip"], published=sorted(links)))
    # Always recheck the source agendas and scan the latest eight regular
    # meetings. Keep the network budget bounded even as the archive grows.
    recent = sorted((day, clip) for clip, (day, _, _) in rows.items() if day >= first)
    clips = {d["agendaClip"] for d in docs} | {clip for _, clip in recent[-8:]}
    complete, changed = True, False
    for clip in sorted(clips):
        if clip not in rows:
            complete = False
            continue
        day, body, _ = rows[clip]
        agenda = tmp / f"carson-agenda-{clip}"
        try:
            fetch(CITY + f"/AgendaViewer.php?view_id=2&clip_id={clip}", agenda)
            items = list(approval_links(agenda.read_text(errors="replace"), day, body))
            require(len(items) <= 5)
        except ERRORS:
            complete = False
            continue
        for source_day, item, url in items:
            doc = known.get((source_day, body))
            if not doc and (source_day, body, True) in rows.values():
                continue
            if not doc and source_day < min(d["day"] for d in docs):
                continue
            key = "carson-" + source_day
            staff, pdf = tmp / "carson-staff", tmp / "carson-minutes.pdf"
            try:
                fetch(url, staff)
                link = attachment(staff.read_text(errors="replace"), item, day, source_day)
                fetch(link, pdf)
                pages = extract(pdf, body, source_day)
                digest = hashlib.sha256(pdf.read_bytes()).hexdigest()
                if discoveries is not None:
                    discoveries.append(dict(day=source_day, body=body, agendaClip=clip, item=item, url=link, sha256=digest))
                if not doc:
                    changed = True
                    continue
                if (link, clip, day, item, digest) != (doc["url"], doc["agendaClip"], doc["agendaDay"], doc["item"], doc["sha256"]):
                    status[key] = "review"
                    continue
                check_tables(pages, doc)
                if not doc.get("final") and rows.get(doc["clip"]) == (source_day, body, False) and status[key] != "review":
                    status[key] = "unchanged"
            except ERRORS:
                complete = False
    complete = complete and all(status["carson-" + d["day"]] != "unavailable" for d in docs)
    status["carson-agendas"] = "review" if changed else ("unchanged" if complete else "unavailable")
    return status


if __name__ == "__main__":
    from tempfile import TemporaryDirectory
    from refresh import fetch

    with TemporaryDirectory() as directory:
        found = []
        checks = monitor(Path(directory), fetch, found)
        print(json.dumps(dict(sources=checks, attachments=found), indent=2))
        if not all(value == "unchanged" for value in checks.values()):
            raise SystemExit("Review the changed or unverified attachments.")
