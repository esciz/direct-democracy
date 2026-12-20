"""Refresh narrow public comparisons. Never ingest the private research directory."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import csv
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import html
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import unquote, urlparse

from checkbook_totals import totals as spending_totals
from timeline_queue import QUEUE, scan_queue
from carson_packets import monitor as packet_monitor, plain
from carson_register import monitor_series as register_monitor
from carson_reconciliation import monitor as reconciliation_monitor

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "data/seed/nevada-records-dec-2026.json"
RUNTIME = ROOT / "data/generated/nevada-financial-records-runtime.json"
FINANCE_COVERAGE = RUNTIME.with_name("nevada-financial-coverage.json")
LEDGERS = {"washoe": "https://washoecounty.spending.socrata.com/api/ledger.csv",
           "carson": "https://carsoncity.spending.socrata.com/api/ledger.csv"}
FLOORS = {"washoe": 207132, "carson": 168347}
COUNTY = "year vendor doc posted clearing cleared docType code account cents".split()
CITY = "id day invoice doc account cents".split()
COLUMNS = {
    "washoe": dict(zip(COUNTY, ["Year", "Vendor Number", "Payment Doc No", "Posting Date",
                                "Clearing Doc", "Clearing Date", "Doc Type", "Funds Ctr",
                                "Commitment Item", "Payment Budget"]), supplier="Vendor Name"),
    "carson": dict(id="uniqueid", day="date", invoice="invoiceid", doc="paymentchecknumber",
                   vendor="vendorid", supplier="vendorname", status="invoicestatus",
                   org="organizationcode", obj="objectcode", description="description",
                   entry="entrytype", cents="actual", employee="employee", entity="entity"),
}


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(path):
    with path.open("rb") as f:
        h = hashlib.sha256()
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
        return h.hexdigest()


def atomic(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as f:
        json.dump(value, f, indent=2, sort_keys=True, allow_nan=False)
        f.write("\n")
    os.replace(f.name, path)


def cents(value):
    check(re.fullmatch(r"-?\d{1,12}(?:\.\d{1,2})?", value), "invalid currency")
    return int(Decimal(value) * 100)


def day(value):
    try:
        parsed = date.fromisoformat(value[:10])
    except ValueError:
        raise ValueError("invalid ledger date") from None
    check(parsed.isoformat() == value[:10], "invalid ledger date")
    return value[:10]


def fields(row, names):
    return tuple(row[k] for k in names)


def scan(source, path, seed, previous, stamp, floor=None):
    """Compare multisets, including split distributions, reversals and clearing numbers."""
    county = source == "washoe"
    projects = {}
    anchors = Counter()
    grant_docs = set()
    invoice_docs = set()
    id_map = {}
    vendors = {}
    names = COUNTY if county else CITY
    if county:
        for group in seed["trails"]:
            for a in group["actions"]:
                projects[a["ref"]] = a
                vendors.setdefault(a["vendor"], []).append(a["ref"])
                anchors.update(fields(r, COUNTY) for r in a["lines"])
        for invoice in seed["invoices"]:
            for r in invoice["lines"]:
                invoice_docs.add((r["vendor"], r["year"], r["doc"]))
                anchors[fields(r, COUNTY)] += 1
        for g in seed["grants"]:
            grant_docs.add((g["year"], g["doc"]))
            anchors[fields(dict(g, code=g["cost"]), [k for k in COUNTY if k != "docType"])] += 1
    else:
        for p in seed["payments"]:
            projects[p["project"]] = p
            vendors.setdefault(p["vendor"], []).append(p["project"])
            for r in p["evidence"]:
                check(r["id"] not in id_map, "reused distribution")
                id_map[r["id"]] = p["project"]
                anchors[fields(r, CITY)] += 1

    added = {key: [] for key in projects}
    seen = set()
    grants = set()
    candidates = {}
    doc_counts = Counter()
    latest = ""
    count = 0
    cutoff = stamp[:10]
    with path.open(encoding="utf-8-sig", newline="") as fp:
        reader = csv.reader(fp, strict=True)
        header = [h.strip() for h in next(reader, [])]
        check(len(header) == len(set(header)) and set(COLUMNS[source].values()) <= set(header),
              "ledger header changed")
        pos = {k: header.index(v) for k, v in COLUMNS[source].items()}
        # Socrata exports can vary in order or CSV quoting across hosts.
        # Hash parsed rows independently, retaining duplicates. Only the
        # aggregate fingerprint and original byte digest leave this process.
        content = hashlib.sha256(json.dumps(header, separators=(",", ":")).encode())
        row_hashes = []
        for values in reader:
            check(len(values) == len(header), "incomplete ledger row")
            encoded = json.dumps(values, separators=(",", ":")).encode()
            row_hashes.append(hashlib.sha256(encoded).digest())
            count += 1
            posted = day(values[pos["posted" if county else "day"]])
            check(posted and posted <= cutoff, "missing or future posting")
            latest = max(latest, posted)
            vendor = values[pos["vendor"]]
            grant = special = False
            if county:
                doc = values[pos["doc"]].strip()
                year = values[pos["year"]]
                doc_counts[(year, doc)] += 1
                special = (vendor, year, doc) in invoice_docs
                grant = (year, doc) in grant_docs or (posted >= "2026-01-01" and
                         values[pos["account"]] == "710400" and re.fullmatch(r"C10010[1-5]", values[pos["code"]]))
                if not special and not grant and vendor not in vendors:
                    continue
            else:
                vendor = vendor.zfill(6)
                if vendor not in vendors:
                    continue
            v = {k: values[i].strip() for k, i in pos.items()}
            if county:
                matches = [k for k in vendors.get(vendor, []) if v["code"] in projects[k]["codes"]
                           and v["account"] == projects[k]["account"] and posted >= projects[k]["day"]]
                if not (special or grant or matches):
                    continue
                v.update(posted=day(v["posted"]), cleared=day(v["cleared"]) if v["cleared"] else "",
                         cents=cents(v["cents"]))
                if grant or special:
                    key = fields(v, [k for k in COUNTY if k != "docType"] if grant else COUNTY)
                    if grant and (year, doc) not in grant_docs:
                        grants.add((year, doc))
                        for i, a in enumerate(seed["followups"]):
                            if (a["vendor"] and vendor == a["vendor"] and v["supplier"] == a["supplier"]
                                    and v["code"] == "C10010" + str(a["district"])
                                    and a["approved"] == v["cents"] and a["day"] < posted
                                    and (date.fromisoformat(posted) - date.fromisoformat(a["day"])).days <= 90
                                    and v["docType"] == "KR" and re.fullmatch(r"\d{1,18}", doc)
                                    and v["clearing"].isdigit() and posted <= v["cleared"] <= cutoff):
                                candidates.setdefault(str(i), []).append(
                                    dict(year=year, doc=doc, posted=posted, cleared=v["cleared"], clearing=v["clearing"]))
                    else:
                        check(anchors[key] > 0, "invoice or grant changed")
                        anchors[key] -= 1
                    continue
            else:
                identified = id_map.get(v["id"])
                matches = [k for k in vendors[vendor] if k == identified or
                           (projects[k]["contract"] and projects[k]["contract"] in v["description"])]
                if not matches:
                    continue
                check(v["entity"] == "City" and v["employee"].lower() == "false" and v["entry"] in ("C", "D")
                      and v["status"] == "Paid", "city distribution status changed")
                check(v["id"] and v["id"] not in seen, "duplicate city distribution")
                seen.add(v["id"])
                v.update(day=day(v["day"]), account=v["org"] + "-" + v["obj"],
                         cents=cents(v["cents"]))
                # The public "actual" column already signs credits. Never
                # turn a reversal into a newly discovered positive payment.
                check((v["cents"] < 0) == (v["entry"] == "C"), "unexpected city credit sign")
            if not matches:
                continue
            check(len(matches) == 1, "ambiguous project")
            key = matches[0]
            project = projects[key]
            check(v["supplier"] == project["supplier"], "supplier changed")
            if not county:
                check(v["account"] in project["accounts"] and project["contract"] in v["description"],
                      "city project scope changed")
            token = fields(v, names)
            if token in anchors:
                check(anchors[token] > 0, "duplicate reviewed line")
                anchors[token] -= 1
                continue
            # Never infer an invoice, supplier, owner or award from a new row.
            check(v["cents"] > 0 and re.fullmatch(r"\d{1,18}", v["doc"]), "review adjustment or invalid document")
            if county:
                check(posted > project["day"] and v["docType"] == "RE" and v["clearing"].isdigit()
                      and posted <= v["cleared"] <= cutoff, "review unresolved or same-day posting")
            else:
                check(not identified and bool(v["invoice"]) and
                      re.search(r"(?<!\d)" + project["contract"] + r"(?!\d)", v["description"]),
                      "review changed city payment")
            line = dict(day=posted, doc=v["doc"], cents=v["cents"],
                        fingerprint=hashlib.sha256(json.dumps(token).encode()).hexdigest())
            check(line not in added[key] and len(added[key]) < 500, "duplicate or excess new postings")
            added[key].append(line)
    check(not any(anchors.values()), "reviewed evidence missing or changed")
    check(count >= max(previous.get("rows", 0), FLOORS[source] if floor is None else floor), "ledger row loss")
    check(day(latest) >= previous.get("latest", ""), "ledger date regressed")
    for key, lines in added.items():
        lines.sort(key=lambda x: (x["day"], x["doc"], x["fingerprint"]))
        check(all(r in lines for r in previous.get("added", {}).get(key, [])), "previous posting missing or changed")
    # Do not assign the same document to multiple awards or select among ties.
    counts = Counter((r["year"], r["doc"]) for rows in candidates.values() for r in rows)
    links = {k: rs[0] for k, rs in candidates.items() if len(rs) == 1 and
             counts[rs[0]["year"], rs[0]["doc"]] == doc_counts[rs[0]["year"], rs[0]["doc"]] == 1}
    row_hashes.sort()
    for fingerprint in row_hashes:
        content.update(fingerprint)
    return dict(checkedAt=stamp, latest=latest, rows=count, sha256=digest(path), rowsSha256=content.hexdigest(), added=added,
                grantLinks=links, pendingGrants=len(grants) - len(links))


def fetch(url, target, ledger=False):
    size = 300_000_000 if ledger else 80_000_000
    retry = ["--retry", "2", "--retry-max-time", "90"] if ledger else []
    result = subprocess.run(
        ["curl", "-q", *retry, "--fail", "--silent", "--location", "--proto", "=https", "--proto-redir", "=https",
         "--max-redirs", "4", "--connect-timeout", "8", "--max-time", "300" if ledger else "24",
         "--max-filesize", str(size), "--output", str(target), url], check=False)
    check(result.returncode == 0 and target.is_file() and 0 < target.stat().st_size <= size,
          "download unavailable or over limit")


def token(url):
    return unquote(unquote(url.split("syn=", 1)[-1]))


def filing_status(body, index):
    # State indexes can return a browser challenge with HTTP 200. An empty page
    # never establishes that the filing schedule is current.
    # State links use the same viewer for financial disclosures and campaign
    # reports. Remove only clearly labelled disclosures and older CE rows.
    # Unknown formats, new periods and amendments must still trigger review.
    def relevant_row(match):
        row = match[0]
        cells = [" ".join(re.sub(r"<[^>]+>", " ", cell).split()) for cell in
                 re.findall(r"<td\b[^>]*>(.*?)</td>", html.unescape(row), re.S | re.I)]
        if len(cells) >= 2 and re.fullmatch(r"(?:19|20)\d\d", cells[1]):
            if re.fullmatch(r"(?:\d{4} )?(?:Candidate |Annual )?Financial Disclosure(?: Statement)?", cells[0], re.I):
                return ""
            if int(cells[1]) < 2025 and re.fullmatch(r"(?:\d{4} Annual CE Filing|CE Report [1-4])", cells[0], re.I):
                return ""
        return row
    body = re.sub(r"<tr\b[^>]*>(?:(?!<tr\b).)*?</tr>", relevant_row, body, flags=re.S | re.I)
    found = {token(url) for url in re.findall(
        r"""ViewCCEReport\.aspx\?syn=[^"'\s<>&]+""", html.unescape(body), re.I)}
    known = {token(url) for url in index["forms"]}
    if not found or not known.intersection(found):
        return "unavailable"
    return "unchanged" if found == known else "review"


def secondary_filing_checks(markup, reports, indexes=()):
    """Compare links only. This index can prompt review, never supply transactions."""
    cards = []
    for block in re.findall(r'<div\s+class="reps"\s*>(.*?)</div>', markup, re.I | re.S):
        card = []
        for href, inner in re.findall(r'<a\b[^>]*\bhref="([^"]+)"[^>]*>(.*?)</a>', block, re.I | re.S):
            u = urlparse(html.unescape(href))
            if u.scheme != "https" or u.netloc.lower() not in ("www.nvsos.gov", "nvsos.gov") or \
                    u.path.lower() != "/soscandidateservices/anonymousaccess/viewccereport.aspx" or \
                    not re.fullmatch(r"syn=[\w%+/=-]+", u.query):
                continue
            text = " ".join(html.unescape(re.sub(r"<[^>]+>", " ", inner)).split())
            if re.match("Financial disclosure", text, re.I):
                continue
            m = re.fullmatch(r"(Report [1-4]|20\d\d Annual report)(?: \(Amended\))? filed (\d{1,2}/\d{1,2}/20\d\d)", text, re.I)
            try:
                filed = datetime.strptime(m[2], "%m/%d/%Y").date() if m else None
            except ValueError:
                filed = None
            card.append((token(href), m[1].lower() if m else "", filed))
        if card:
            cards.append(card)

    result = {}
    for i, name in enumerate(dict.fromkeys(r["candidate"] for r in reports)):
        selected = [r for r in reports if r["candidate"] == name]
        expected = {token(r["url"]): (r["period"].split("(")[-1].rstrip(")").lower()
                     if "(Report " in r["period"] else r["period"][:4] + " annual report",
                     datetime.strptime(r["filed"], "%m/%d/%Y").date()) for r in selected}
        # Some amendments and originals have the same filing date. Allow
        # only the exact prior links already reviewed on this person's index.
        versions = [{token(u) for u in idx["forms"]} for idx in indexes]
        versions = [group for group in versions if set(expected) & group]
        excluded = versions[0] - set(expected) if len(versions) == 1 else set()
        hits = [card for card in cards if any(code in expected for code, _, _ in card)]
        key = "secondary-" + str(i)
        if not hits:
            result[key] = "unavailable"
            continue
        # Even when names coincide we require an exact state report ID. An
        # added or replaced link requires inspection. Ignore a superseded form
        # only if an explicitly reviewed amendment for that period is later.
        card = hits[0]
        matched = {code for code, period, filed in card if expected.get(code) == (period, filed)}
        different = len(hits) != 1 or matched != set(expected)
        for code, period, filed in card:
            if not filed or not period:
                different = True
            elif code in expected:
                different |= (period, filed) != expected[code]
            elif filed.year >= 2026 and code not in excluded:
                superseded = any(r.get("amended") and expected[token(r["url"])][0] == period and
                                 filed < expected[token(r["url"])][1] and filed.year == expected[token(r["url"])][1].year
                                 for r in selected)
                different |= not superseded
        result[key] = "review" if different else "matched"
    return result


def activity_checks(raw, profiles):
    """Watch published candidate totals across all periods without importing them as filings."""
    ids = {p["id"] for p in profiles}
    result = {"activity-" + str(i): "unavailable" for i in ids}
    try:
        source = json.loads(raw, parse_float=Decimal)
        rows = source["candidates"]
        if not isinstance(rows, list) or not rows or source["total"] != len(rows):
            return result
    except (ValueError, TypeError, KeyError, RecursionError):
        return result
    matches = {i: [] for i in ids}
    for row in rows:
        if isinstance(row, dict) and type(row.get("id")) is int and row["id"] in ids:
            matches[row["id"]].append(row)
    for p in profiles:
        key = "activity-" + str(p["id"])
        found = matches[p["id"]]
        if len(found) != 1:
            result[key] = "review"
            continue
        row = found[0]
        fields = ("slug", "name", "office")
        counts = ("contribution_count", "expenditure_count")
        amounts = ("total_received", "total_spent")
        if not all(isinstance(row.get(k), str) and row[k].strip() for k in fields) or \
                not all(type(row.get(k)) is int and row[k] >= 0 for k in counts) or \
                not all(type(row.get(k)) in (int, Decimal) for k in amounts):
            continue
        try:
            pair = [cents(str(row[k])) for k in amounts]
        except ValueError:
            continue
        same = [row[k] for k in fields] == [p["profile"], p["label"], p["office"]] and \
            [row[k] for k in counts] == [p["contributions"], p["expenses"]] and \
            pair == [p["receivedCents"], p["spentCents"]]
        result[key] = "unchanged" if same else "review"
    return result


def recording_minutes(markup, day):
    # A recording can be posted before its minutes. Empty cells or a blocked
    # calendar say nothing about whether an official document exists elsewhere.
    pattern = (r'headers="Minutes Board-of-County-Commissioners-on-' + re.escape(day)
               + r'-[^"]*"\s*>(.*?)</div>')
    return any(re.search(r'<a\b[^>]*\bhref=', cell, re.I)
               for cell in re.findall(pattern, markup, re.I | re.S))


def district_minutes_status(markup):
    # Text of the published WCSD HTML document, excluding player controls
    # injected through styles or scripts. Approval of the minutes is separate.
    text = plain(re.sub(r"<(head|script|style)\b.*?</\1>", "", markup, flags=re.S | re.I))
    if "Board of Trustees Regular Meeting - Dec 08 2026 Minutes" not in text[:190]:
        return "unavailable"
    expected = "920a0aa1e9692e994a265737d217f1e3c817c608e6f173101b5745c0e3cfc634"
    return "unchanged" if hashlib.sha256(text.encode()).hexdigest() == expected else "review"


def sos_cooldown(path, now):
    """Honor this collection's direct filing denial even on a resumed worker."""
    try:
        coverage = json.loads(path.read_bytes())
        checks = coverage["directFilingChecks"]
        if checks["blocked"] is not True:
            return False
        stamps = (coverage["generatedAt"], checks["blockedUntil"])
        if not all(isinstance(t, str) and re.fullmatch(
                r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})", t)
                for t in stamps):
            return False
        generated, until = (datetime.fromisoformat(t.replace("Z", "+00:00")) for t in stamps)
        # The collector starts a 23-hour cooldown at denial. Its collection
        # timestamp precedes that request. A resumed cooldown can have no attempts.
        return now - timedelta(days=1) <= generated <= now < until <= now + timedelta(hours=23)
    except (KeyError, TypeError, ValueError, OSError, OverflowError, RecursionError):
        return False


def filing_index_checks(indexes, tmp):
    result, deferred = {}, set()
    if indexes and sos_cooldown(FINANCE_COVERAGE, datetime.now(timezone.utc)):
        deferred.add(("https", "www.nvsos.gov", 443))
    for i, index in enumerate(indexes):
        key = "filing-" + str(i)
        try:
            target = urlparse(index["url"])
            default_port = 443 if target.scheme == "https" else 80
            origin = (target.scheme, target.hostname, target.port if target.port is not None else default_port)
        except ValueError:
            result[key] = "unavailable"
            continue
        if origin in deferred:
            result[key] = "deferred"
            continue
        dest = tmp / key
        try:
            fetch(index["url"], dest)
            result[key] = filing_status(dest.read_text(errors="replace"), index)
        except (ValueError, OSError, subprocess.SubprocessError):
            result[key] = "unavailable"
        if result[key] == "unavailable":
            deferred.add(origin)
    return result


def monitors(seed, tmp):
    evidence = json.loads((ROOT / "data/seed/carson-plateau-review.json").read_bytes())
    jobs = [("document", "carson-plateau-" + name, spec["url"], spec["sha256"])
            for name, spec in evidence["documents"].items()]
    jobs += [("document", r["id"], r["url"], r["sha256"]) for g in seed["trails"] for r in g["roles"]]
    for company in json.loads((ROOT / "data/seed/nevada-business-evidence.json").read_bytes()):
        jobs.append(("document", "business-" + company["key"], company["url"].split("#")[0], company["sha256"]))
    pending = {v["day"]: v["agenda"] for v in seed["votes"] if v["minutesStatus"] == "Minutes pending"}
    jobs.extend(("minutes", day, url.replace("M=A&", "M=M&"), "") for day, url in pending.items())

    def probe(job):
        kind, key, url, expected = job
        dest = tmp / key
        try:
            fetch(url, dest)
            with dest.open("rb") as fp:
                check(fp.read(5) == b"%PDF-", "expected a PDF")
            if kind == "document":
                return key, "unchanged" if digest(dest) == expected else "review"
            # A candidate document is a prompt to verify the written minutes.
            # Only editorial review can replace the provisional recording.
            text = subprocess.run(["pdftotext", "-f", "1", "-l", "2", str(dest), "-"],
                                  capture_output=True, timeout=15, check=True).stdout
            text = " ".join(text.decode("utf-8", errors="replace").lower().split())
            meeting = date.fromisoformat(key)
            phrase = f"{meeting:%B} {meeting.day}, {meeting.year}".lower()
            return key, "review" if phrase in text and "commissioners" in text else "unavailable"
        except (ValueError, OSError, subprocess.SubprocessError):
            return key, "unavailable"

    with ThreadPoolExecutor(max_workers=3) as pool:
        result = dict(pool.map(probe, jobs))
    if pending:
        try:
            archive = tmp / "washoe-recordings"
            fetch("https://washoe-nv.granicus.com/ViewPublisher.php?view_id=6", archive)
            markup = archive.read_text(errors="replace")
            for day in pending:
                if recording_minutes(markup, day):
                    result[day] = "review"
        except (ValueError, OSError, subprocess.SubprocessError):
            pass  # Preserve each direct PDF check.
    result.update(packet_monitor(tmp, fetch))
    try:
        district = tmp / "district-minutes"
        fetch("https://washoeschools.community.diligentoneplatform.com/document/77927", district)
        result["district-77927"] = district_minutes_status(district.read_text(errors="replace"))
    except (ValueError, OSError, subprocess.SubprocessError):
        result["district-77927"] = "unavailable"
    result.update(filing_index_checks(seed["indexes"], tmp))
    # One separately published list provides partial change detection even
    # during an origin-wide state outage. Never promote it to a state check.
    secondary = tmp / "county-report-links"
    try:
        fetch("https://www.gopwatchnv.com/county", secondary)
        markup = secondary.read_text(errors="replace")
    except (ValueError, OSError, subprocess.SubprocessError):
        markup = ""
    result.update(secondary_filing_checks(markup, seed["reports"], seed["indexes"]))
    # One independent download covers the four gaps in the link directory
    # and the profile containing Duncan's earlier Sparks filings. A change
    # can prompt a state recheck even when the primary host is unavailable.
    if seed["reports"]:
        watch = json.loads((ROOT / "data/seed/nevada-activity-watch.json").read_bytes())
        activity = tmp / "candidate-activity"
        raw = b""
        try:
            fetch(watch["source"], activity)
            if activity.stat().st_size <= 12_000_000:
                raw = activity.read_bytes()
        except (ValueError, OSError, subprocess.SubprocessError):
            pass
        result.update(activity_checks(raw, watch["profiles"]))
    return result


def refresh(source, path, seed, previous, live, floor=None):
    first = validate_download(source, path, seed, previous, live, floor)
    good = previous.get("data") or {}
    # A successful HTTP response can still contain an incomplete export.
    # Never retry an access denial, a schema change, or a replay. Recover
    # only if the second validated export reproduces the prior ledger.
    if not live or not good.get("sha256") or first.get("reason") not in {
        "reviewed evidence missing or changed", "ledger row loss", "incomplete ledger row",
        "ledger date regressed", "previous posting missing or changed",
    }:
        return first
    rejected = digest(path)
    print("::warning::" + source + " export failed validation. Checking once against the previous ledger.")
    second = validate_download(source, path, seed, previous, True, floor)
    data = second.get("data") or {}
    matched = second["status"] == "verified" and (
        data["sha256"] == good["sha256"] or
        bool(good.get("rowsSha256")) and data["rowsSha256"] == good["rowsSha256"])
    result = second if matched else first
    result["retry"] = dict(firstAttemptAt=first["attemptedAt"], rejectedSha256=rejected,
                           firstReason=first["reason"], attemptedAt=second["attemptedAt"],
                           outcome="matched_previous" if matched else "unresolved",
                           candidateSha256=data["sha256"] if second["status"] == "verified" else None)
    return result


def validate_download(source, path, seed, previous, live, floor):
    good = previous.get("data") or {}
    attempted = datetime.now(timezone.utc).isoformat(timespec="seconds") if live else None
    try:
        if live:
            fetch(LEDGERS[source], path, ledger=True)
        # A replay of a cached download is never presented as today's live check.
        stamp = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat(timespec="seconds")
        check(stamp >= good.get("checkedAt", "") and stamp <= datetime.now(timezone.utc).isoformat(),
              "stale or future input")
        data = scan(source, path, seed, good, stamp, floor)
        # Reuse only a validated checkbook. The optional annual rollup has
        # different source fields from the project checks and fails separately.
        try:
            data["annual"] = spending_totals(source, path, data["latest"])
        except (KeyError, ValueError, IndexError, StopIteration, ArithmeticError, OSError, csv.Error):
            print("::warning::Annual checkbook comparison unavailable for " + source)
        return dict(status="verified" if live else "replayed", attemptedAt=attempted, data=data)
    except (ValueError, OSError, csv.Error, InvalidOperation, subprocess.SubprocessError) as error:
        reason = str(error) if type(error) is ValueError else type(error).__name__
        return dict(status="held", reason=reason, attemptedAt=attempted, data=good or None)


def ledger_summary(key, state, today):
    data = state["data"] or {}
    annual = data.get("annual") or {}
    age = (today - date.fromisoformat(data["latest"])).days if data else None
    summary = {k: data.get(k) for k in ("checkedAt", "rows", "latest", "sha256", "rowsSha256", "pendingGrants")}
    summary.update(status=state["status"], reason=state.get("reason"), sourceUrl=LEDGERS[key],
                   attemptedAt=state.get("attemptedAt"), ageDays=age, stale=age is None or age > 14,
                   annualYear=annual.get("year"), annualStatus=state["status"] if annual else "unavailable",
                   possibleGrantMatches=len(data.get("grantLinks", {})),
                   newLines=sum(map(len, data.get("added", {}).values())))
    if "retry" in state:
        summary["retry"] = state["retry"]
    if "register" in state:
        register = state["register"]
        summary["register"] = register
        if "vendorChecks" in register:
            summary["laterCheckCount"] = len(register["vendorChecks"])
    if "reconciliation" in state:
        proof = state["reconciliation"]
        verified = proof.get("data") or {}
        summary["reconciliation"] = {
            "status": proof["status"], "attemptedAt": proof.get("attemptedAt"),
            "reason": proof.get("reason"), "checkedAt": verified.get("checkedAt"),
            "ledgerThrough": verified.get("ledgerThrough"), "reviewNeeded": verified.get("reviewNeeded"),
            "ledgerReferencesWithoutRegister": (verified.get("sequence") or {}).get("references"),
            "unavailableSources": verified.get("unavailableSources", []),
            **{group: dict(Counter(row["status"] for row in verified.get(group, ())))
               for group in ("grants", "payments")},
        }
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--replay", type=Path, help="Offline directory containing washoe.csv and carson.csv")
    parser.add_argument("--only", choices=tuple(LEDGERS),
                        help="Retry just one ledger against the current review, retaining other checks")
    parser.add_argument("--output", type=Path, default=RUNTIME)
    parser.add_argument("--report", type=Path, default=ROOT / ".local/nevada-records-status.json")
    parser.add_argument("--timeline-queue", type=Path, help="Private discovery report for a separate output or replay")
    options = parser.parse_args()
    queue = options.timeline_queue
    if queue is None and not options.replay and options.output == RUNTIME:
        queue = QUEUE
    if queue and (queue.resolve() in {options.report.resolve(), options.output.resolve()} or
                  options.replay and queue.resolve() == QUEUE.resolve()):
        parser.error("Timeline review needs a separate private destination")
    seed = json.loads(SEED.read_bytes())
    seed_hash = digest(SEED)
    old = json.loads(options.output.read_text()) if options.output.exists() else {}
    if old.get("seed") != seed_hash:
        old = {}
    now = datetime.now(timezone.utc)
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        if options.only and not all(key in old for key in LEDGERS):
            parser.error("Run a full refresh first for the current evidence version")
        results = {}
        for key in LEDGERS:
            if options.only and key != options.only:
                results[key] = old[key]
                continue
            results[key] = refresh(key, (options.replay or tmp) / (key + ".csv"), seed, old.get(key, {}),
                                   not options.replay)
        if queue and not options.only:
            try:
                scan_queue(options.replay or tmp, seed, results, replay=bool(options.replay),
                           destination=queue, fetch=fetch, save=atomic)
            except Exception as error:
                print("::warning::Timeline review unavailable", type(error).__name__)
        probes = old.get("probes", {})
        if not options.replay and not options.only:
            probes = dict(attemptedAt=now.isoformat(timespec="seconds"), sources=monitors(seed, tmp))
            # A check register covers a different population and period.
            # It cannot advance the ledger watermark or unlock new invoice matches.
            register = register_monitor(tmp, fetch, old.get("carson", {}).get("register"), results["carson"])
            results["carson"]["register"] = register
            if register["status"] == "held":
                print("::warning::Carson City payment registers held for review at " + register["reason"])
            proof = reconciliation_monitor(tmp, fetch, old.get("carson", {}).get("reconciliation"),
                                           results["carson"], seed["payments"])
            results["carson"]["reconciliation"] = proof
            if proof["status"] == "held":
                print("::warning::Carson City invoice evidence held for review at " + proof["reason"])
            elif proof["data"]["reviewNeeded"]:
                print("::warning::Review new postings or missing Carson City invoice sources.")
        elif options.only == "carson" or options.replay and not options.only:
            # A ledger-only retry does not re-check the registers or check-number overlap.
            original = old.get("carson", {})
            data, baseline = results["carson"]["data"] or {}, original.get("data") or {}
            same = any(data.get(key) and data[key] == baseline.get(key) for key in ("sha256", "rowsSha256"))
            for key in ("register", "reconciliation"):
                if key not in original:
                    continue
                prior = original[key]
                # The project proof verifies the actual CSV bytes as well as
                # the row set. A reordered export needs a full recheck.
                bytes_changed = (key == "reconciliation" and
                                 data.get("sha256") != (prior.get("data") or {}).get("ledgerSha256"))
                if (results["carson"]["status"] != "verified" or not same or bytes_changed or
                        data.get("latest") != baseline.get("latest")):
                    prior = dict(prior, status="held", reason="ledger")
                results["carson"][key] = prior
    runtime = dict(schema=1, seed=seed_hash, asOf=seed["asOf"], probes=probes, **results)
    report = {"seed": seed_hash, "probes": probes, "ledgers": {}}
    for key, state in results.items():
        summary = ledger_summary(key, state, now.date())
        report["ledgers"][key] = summary
        print(key, json.dumps(summary))
        if summary["stale"] or summary["status"] == "held":
            print("::warning::" + key + " records are stale or held. Review ledger coverage.")
    counts = Counter(probes.get("sources", {}).values())
    print("Source checks", json.dumps(counts))
    if counts.get("review") or counts.get("unavailable"):
        print("::warning::Review the Nevada records source checks before expanding the reviewed evidence.")
    atomic(options.report, report)
    atomic(options.output, runtime)
    if options.replay and any(state["status"] == "held" for key, state in results.items()
                              if not options.only or key == options.only):
        raise SystemExit("Replay incomplete. Retained the previous verified data.")


if __name__ == "__main__":
    main()
