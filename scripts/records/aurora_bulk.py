"""Offline, private cross-check for Aurora's Full Unabridged Database Dump.

Historical field widths, file codes, T/F bits and US dates:
https://github.com/irworkshop/accountability_datacleaning/blob/master/state/nv/contribs/docs/nv_contribs_diary.md
The archive digest identifies supplied bytes. It cannot certify their origin.
No contributor lookup, extracted files, person identifiers, or new financial totals.
"""
import argparse
import csv
from datetime import date, datetime
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import struct
import sys
from tempfile import NamedTemporaryFile
from urllib.parse import unquote
import zipfile
import zlib

FORMS = Path(__file__).resolve().parents[2] / "data/seed/nevada-sos-observations-2026.json"
MIB = 1 << 20
MAX_ARCHIVE = 128 * MIB
MAX_EXPANDED = 768 * MIB
MAX_ROWS = {"candidates": 100_000, "groups": 50_000, "reports": 500_000,
            "contributions": 2_000_000, "expenses": 2_000_000}
MAX_CENTS = (1 << 53) - 1
CODES = {"cnddt": "candidates", "grp": "groups", "rpr": "reports", "cntrbtrs-": "contacts",
         "cntrbt": "contributions", "expn": "expenses"}
CSV_NAMES = {**{v: v for v in CODES.values()}, "contributors-payees": "contacts",
             "contributors": "contacts", "expenditures": "expenses"}
# Only project these slices. Candidate addresses, group contacts and contributor/payee
# IDs are outside the projection. Never open the contributor/payee table.
LAYOUT = {
    "candidates": (316, {"candidateid": (0, 10), "firstname": (10, 35), "lastname": (35, 60), "office": (120, 180)}),
    "groups": (296, {"groupid": (0, 10), "active": (265, 266)}),
    "reports": (176, {"reportid": (0, 10), "candidateid": (10, 20), "groupid": (20, 30),
                      "reportname": (30, 150), "electioncycle": (150, 154), "filingduedate": (154, 164),
                      "fileddate": (164, 174), "amended": (174, 175), "superseded": (175, 176)}),
    **{k + "s": (111, {k + "id": (0, 10), "reportid": (10, 20), "candidateid": (20, 30),
                        "groupid": (30, 40), k + "date": (40, 50), k + "amount": (50, 71),
                        k + "type": (71, 101)}) for k in ("contribution", "expense")},
}
EXTRAS = {
    "candidates": {"party", "jurisdiction", "mailingaddress", "mailingcity", "mailingstate", "mailingzip", "active"},
    "groups": {"groupname", "grouptype", "contactname", "city"},
    "reports": set(), "contributions": {"contributorid"}, "expenses": {"payeeid"},
}
TYPES = {
    "contribution": {"Monetary Contribution", "In Kind Contribution", "In Kind Written Commitment", "Written Commitment"},
    "expense": {"Monetary Expense", "In Kind Expense"},
}


def require(ok):
    if not ok:
        raise ValueError("Unsupported or inconsistent Aurora evidence")


def archive_index(stream):
    # Bound the central directory before ZipFile allocates per-entry objects.
    stream.seek(0, 2)
    length = stream.tell()
    require(22 <= length <= MAX_ARCHIVE)
    stream.seek(-22, 2)
    sig, disk, first, entries, count, size, offset, comment = struct.unpack("<4s4H2IH", stream.read(22))
    require(sig == b"PK\x05\x06" and disk == first == comment == 0 and entries == count == 6 and
            size <= 65536 and offset + size == length - 22)
    stream.seek(0)
    digest = hashlib.sha256()
    for chunk in iter(lambda: stream.read(MIB), b""):
        require(stream.tell() <= length)
        digest.update(chunk)
    require(stream.tell() == length)
    return digest.hexdigest()


def members(archive):
    files, releases = {}, set()
    require(len(archive.infolist()) == 6 and sum(m.file_size for m in archive.infolist()) <= MAX_EXPANDED)
    for m in archive.infolist():
        require(0 < m.file_size <= 256 * MIB and 0 < m.compress_size <= MAX_ARCHIVE and
                m.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) and not m.flag_bits & 1 and
                stat.S_IFMT(m.external_attr >> 16) in (0, stat.S_IFREG) and m.orig_filename == m.filename)
        name = m.filename.lower()
        match = re.fullmatch(r"campaignfinance\.([a-z-]+)\.(\d{1,12})\.(\d{12})\.(txt|csv)", name)
        if match:
            code, report, stamp, ext = match.groups()
            datetime.strptime(stamp, "%m%d%y%H%M%S")
            key = CODES.get(code) or (CSV_NAMES.get(code) if ext == "csv" else None)
            releases.add((report, stamp, ext))
        else:
            require(name.endswith(".csv"))
            key = CSV_NAMES.get(name[:-4])
            releases.add(("", "", "csv"))
        require(key and key not in files)
        files[key] = m
    require(len(releases) == 1 and set(files) == set(CODES.values()))
    return files, "csv" if releases.pop()[2] == "csv" else "fixed"


def header(table, fields):
    # Accept reordered, clearly named columns only. No positional CSV fallbacks.
    labels = []
    for field in fields:
        label = re.sub(r" \((?:primary key|foreign key ref [a-z.-]+)\)$", "", field.strip().lower())
        label = re.sub(r"[ _]", "", label)
        if table == "expenses":
            label = label.replace("expenditure", "expense")
        labels.append(label)
    selected = set(LAYOUT[table][1])
    require(len(set(labels)) == len(labels) and selected <= set(labels) <= selected | EXTRAS[table])
    if table == "candidates" and "active" in labels:
        selected.add("active")
    return len(labels), {label: labels.index(label) for label in selected}


def records(archive, member, table, fmt):
    width, fields = LAYOUT[table]
    count = 0
    with archive.open(member) as source:
        if fmt == "csv":
            def csv_row(raw):
                require(len(raw) <= 8192 and b"\0" not in raw)
                return next(csv.reader([raw.decode("utf-8")], strict=True))
            length, positions = header(table, csv_row(source.readline(8193).removeprefix(b"\xef\xbb\xbf")))
        while raw := source.readline(8193 if fmt == "csv" else width + 3):
            count += 1
            require(count <= MAX_ROWS[table])
            if fmt == "csv":
                row = csv_row(raw)
                require(len(row) == length)
                yield {k: row[i].strip() for k, i in positions.items()}
            else:
                raw = raw.removesuffix(b"\n").removesuffix(b"\r")
                require(len(raw) == width and b"\0" not in raw)
                yield {k: raw[a:b].decode("ascii").strip() for k, (a, b) in fields.items()}
        require(count > 0 and source.tell() == member.file_size)


def identifier(value):
    require(re.fullmatch(r"[0-9]{1,10}", value) and 0 < int(value) <= 2147483647)
    return int(value)


def owner(row):
    # Keep candidate and group ID namespaces distinct, even when numeric IDs coincide.
    candidate, group = row["candidateid"], row["groupid"]
    require(bool(candidate) != bool(group))
    return identifier(candidate) if candidate else -identifier(group)


def bit(value):
    require(value in ("T", "F", "1", "0", "True", "False"))
    return value in ("T", "1", "True")


def day(value):
    # The state emits unpadded month/day on some due dates.
    if re.fullmatch(r"[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}", value):
        month, day_number, year = map(int, value.split("/"))
        return date(year, month, day_number)
    require(re.fullmatch(r"\d{4}-\d{2}-\d{2}", value))
    return date.fromisoformat(value)


def cents(value, *, included=True):
    # SQL money has four decimal places. Never round fractional cents into a match.
    match = re.fullmatch(r"(-?)([0-9]{1,15})(?:\.([0-9]{1,4}))?", value)
    require(match)
    fraction = (match[3] or "").ljust(4, "0")
    units = int(match[2]) * 10000 + int(fraction)
    require(units <= MAX_CENTS * 100)
    # Other filings in the statewide export have sub-cent entries. Validate
    # their syntax and range, but never use them to compute a target total.
    if not included:
        return None
    amount, remainder = divmod(units, 100)
    require(remainder == 0)
    return -amount if match[1] else amount


def report_quarter(label, year):
    # Only explicitly identified candidate quarters qualify. Annual, legal
    # defense, and older election-specific report names are not interchangeable.
    match = re.fullmatch(r"(?:(\d{4}) )?(?:CE|C&E|Contributions & Expenses) Report #?([1-4])(?: \((\d{4})\))?",
                         label, re.I)
    if match:
        require(all(not y or y == year for y in (match[1], match[3])))
        return int(match[2])
    return None


def check_district(office, label):
    # The viewer may include a second, free-text district. It must not
    # contradict the office even if the bulk file matches the office exactly.
    if re.search(r"\b(?:AD(?=\s*\d)|Assembly\b)", label, re.I):
        require(re.search(r"\bAssembly\b", office, re.I))
    if re.search(r"\b(?:SD(?=\s*\d)|Senat(?:e|or)\b)", label, re.I):
        require(re.search(r"\bSenate\b", office, re.I))
    if re.search(r"\bCommissioner\b", label, re.I):
        require(re.search(r"\bCommissioner\b", office, re.I))
    seat = re.search(r"\bDistrict (\d{1,2}|[A-Z])$", office, re.I)
    numbers = re.findall(r"\d+", label)
    letter = re.fullmatch(r"(?:District\s+)?([a-z])", label.strip(), re.I)
    if numbers:
        require(seat and seat[1].isdigit() and len(numbers) == 1 and int(numbers[0]) == int(seat[1]))
    if letter:
        require(seat and seat[1].upper() == letter[1].upper())


def observation_index(raw, year):
    def unique(pairs):
        obj = dict(pairs)
        require(len(obj) == len(pairs))
        return obj

    seed = json.loads(raw, object_pairs_hook=unique)
    require(type(year) is int and 2000 <= year <= 2199 and seed["year"] == year and
            isinstance(seed["reports"], list) and 0 < len(seed["reports"]) <= 10000)
    observed = day(seed["observedOn"])
    result, keys = {}, set()
    for r in seed["reports"]:
        url, quarter, amounts = r["sourceUrl"], r["quarter"], r["linesCents"]
        match = re.fullmatch(r"https://www\.nvsos\.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport\.aspx"
                             r"\?syn=((?:[a-zA-Z0-9]|%[\da-fA-F]{2}){8,240})", url)
        require(match)
        key = unquote(unquote(match[1]))
        identity = (r["candidate"], r["office"], quarter)
        require(re.fullmatch(r"[\w+/=-]{8,160}", key, re.ASCII) and key not in keys and identity not in result and
                all(isinstance(s, str) and s.strip() for s in identity[:2]) and
                "not specified" not in r["office"].lower() and type(quarter) is int and 1 <= quarter <= 4 and
                type(r["amended"]) is bool and isinstance(amounts, list) and len(amounts) == 12 and
                all(type(n) is int and 0 <= n <= MAX_CENTS for n in amounts) and
                sum(amounts[:7]) == amounts[7] and sum(amounts[8:11]) == amounts[11])
        check_district(r["office"], r.get("district", ""))
        filed = day(r["filedOn"])
        require(date(year, 3 * quarter, [31, 30, 30, 31][quarter - 1]) <= filed <= observed)
        keys.add(key)
        result[identity] = (url, filed, r["amended"], [amounts[7], amounts[11]])
    return result


def compare(rows, forms, year):
    targets = {identity[:2]: [] for identity in forms}
    candidates, groups, reports = set(), set(), {}
    for row in rows("candidates"):
        cid = identifier(row["candidateid"])
        require(cid not in candidates)
        candidates.add(cid)
        identity = (row["firstname"] + " " + row["lastname"], row["office"])
        if bit(row.get("active", "T")) and identity in targets:
            targets[identity].append(cid)
    for row in rows("groups"):
        gid = identifier(row["groupid"])
        require(gid not in groups)
        bit(row["active"])
        groups.add(gid)

    versions = {}
    for row in rows("reports"):
        rid, who = identifier(row["reportid"]), owner(row)
        require(rid not in reports and (who in candidates if who > 0 else -who in groups))
        reports[rid] = who
        cycle = row["electioncycle"]
        require(re.fullmatch(r"[0-9]{4}", cycle) and row["reportname"])
        day(row["filingduedate"])
        filed, amended, superseded = day(row["fileddate"]), bit(row["amended"]), bit(row["superseded"])
        if who > 0 and cycle == str(year) and not superseded:
            label = row["reportname"]
            if re.fullmatch(r"CE Report [1-4] \(Amended\)", label):
                require(amended)
                label = label.removesuffix(" (Amended)")
            quarter = report_quarter(label, cycle)
            if quarter:
                versions.setdefault((who, quarter), []).append((rid, filed, amended))

    results, matched = {}, {}
    for (name, office, quarter), (url, filed, amended, expected) in forms.items():
        ids = targets[(name, office)]
        possible = versions.get((ids[0], quarter), []) if len(ids) == 1 else []
        if len(ids) > 1 or len(possible) > 1:
            results[url] = {"status": "ambiguous"}
        elif not possible or possible[0][1:] != (filed, amended):
            results[url] = {"status": "unmatched"}
        else:
            matched[possible[0][0]] = (url, expected, [0, 0], quarter)

    for column, kind in enumerate(("contribution", "expense")):
        seen = set()
        for row in rows(kind + "s"):
            txn, rid = identifier(row[kind + "id"]), identifier(row["reportid"])
            require(txn not in seen and reports.get(rid) == owner(row) and row[kind + "type"] in TYPES[kind])
            seen.add(txn)
            issued, amount = day(row[kind + "date"]), cents(row[kind + "amount"], included=rid in matched)
            if rid in matched:
                url, _, amounts, quarter = matched[rid]
                if issued.year != year or (issued.month - 1) // 3 + 1 != quarter:
                    results[url] = {"status": "different"}
                amounts[column] += amount
                require(abs(amounts[column]) <= MAX_CENTS)
    for url, expected, amounts, _ in matched.values():
        # Raw itemized rows may contain in-kind items the summary excludes.
        # Even a balanced sum does not independently establish a form's identity.
        results.setdefault(url, {"status": "balanced" if amounts == expected else "different"})
    return results


def check(archive_path, year=2026, forms_path=FORMS):
    require(forms_path.is_file() and archive_path.is_file())
    with forms_path.open("rb") as stream:
        raw = stream.read(8 * MIB + 1)
    require(len(raw) <= 8 * MIB)
    forms = observation_index(raw, year)
    counts = {}
    with archive_path.open("rb") as stream:
        before = os.fstat(stream.fileno())
        archive_hash = archive_index(stream)
        with zipfile.ZipFile(stream) as archive:
            files, fmt = members(archive)

            def rows(table):
                counts[table] = 0
                for row in records(archive, files[table], table, fmt):
                    counts[table] += 1
                    yield row

            results = compare(rows, forms, year)
        after = os.fstat(stream.fileno())
        require(before.st_size == after.st_size and before.st_mtime_ns == after.st_mtime_ns)
    summary = {"checked": len(results)}
    for status in ("balanced", "different", "unmatched", "ambiguous"):
        summary[status] = sum(r["status"] == status for r in results.values())
    return {"schema": 1, "status": "checked", "year": year, "archiveSha256": archive_hash,
            "formsSha256": hashlib.sha256(raw).hexdigest(), "format": fmt, "rows": counts,
            "summary": summary, "results": results}


def main():
    parser = argparse.ArgumentParser(description="Cross-check a local Nevada Aurora full database ZIP, offline")
    parser.add_argument("archive", type=Path)
    parser.add_argument("--year", type=int, default=2026)
    parser.add_argument("--forms", type=Path, default=FORMS)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    try:
        report = check(args.archive, args.year, args.forms)
        text = json.dumps(report, indent=2, sort_keys=True) + "\n"
        if args.output:
            require(args.output.resolve() not in (args.archive.resolve(), args.forms.resolve()))
            with NamedTemporaryFile(mode="w", dir=args.output.parent, delete=False) as temp:
                try:
                    temp.write(text)
                    temp.close()
                    os.replace(temp.name, args.output)
                finally:
                    Path(temp.name).unlink(missing_ok=True)
        else:
            sys.stdout.write(text)
        return 0
    except (ValueError, KeyError, TypeError, OSError, csv.Error, zipfile.BadZipFile, zlib.error,
            OverflowError, RuntimeError, EOFError, struct.error, StopIteration):
        print("Aurora bulk cross-check rejected the input or could not save its private result.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
