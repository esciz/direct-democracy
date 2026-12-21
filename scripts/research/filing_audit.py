"""Offline Nevada campaign verification. Only counts and opaque issue keys leave the audit.

filing_baseline.json is a fixed review baseline, never a cache of campaign amounts.
Its unmatched keys use SHA-256 of the twice-decoded Nevada form identifier.
The issue labels reflect the last manual review until a compatible form arrives.
The archive map binds document digests to the same keys. Name exceptions bind
only the exact previously reviewed URL/ballot-name/printed-name combinations.
Do not train new name aliases from matches, missing links or rejected downloads.
"""

import html
import json
import re
from collections import Counter, defaultdict
from datetime import date, datetime
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin

# These are the three previously reviewed campaign forms. Never promote a legal
# defense filing, an earlier version, an unexpected hash or a new identity here.
PINS = {
    "9fd052ec55d0d7bfc255c74a65fadb8009459aafc8c89dff66a265b486c2d9de": (
        "Attorney General",
        True,
        "2026-04-15",
        15420491,
        2477244,
    ),
    "44c1dbade79db6a08c4a952f92988805883da77786c50e2707bd9066880ed1e8": (
        "Governor",
        False,
        "2026-04-15",
        232716822,
        110398023,
    ),
    "a94693e4323f9d0d8ed4e37cf8818c6f899490843689d8963dabc51f3db21c81": (
        "State Controller",
        False,
        "2026-04-14",
        2814000,
        938173,
    ),
}
# Expected widths, date and amount columns, and their exact labels.
SCHEDULES = {
    "Contributions": (6, 1, 2, "DATE OF CONTRIBUTION", "AMOUNT OF CONTRIBUTION"),
    "Commitments": (3, 1, 2, "DATE OF COMMITMENT", "AMOUNT OF COMMITMENT"),
    "InKindContributions": (
        7,
        1,
        3,
        "DATE OF IN KIND CONTRIBUTION",
        "VALUE OR COST OF IN KIND CONTRIBUTION",
    ),
    "InKindCommitments": (
        3,
        1,
        2,
        "DATE OF IN KIND WRITTEN COMMITMENT",
        "VALUE OF IN KIND WRITTEN COMMITMENT",
    ),
    "Expenses": (4, 2, 3, "DATE OF EXPENSE", "AMOUNT OF EXPENSE"),
    "InKindExpenses": (4, 2, 3, "DATE OF IN KIND EXPENSE", "VALUE OR COST OF IN KIND EXPENSE"),
}


class Review(ValueError):
    """Only constant codes are allowed in the review output."""


def check(condition, code):
    if not condition:
        raise Review(code)


def clean(raw):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", raw)).split())


def cents(s):
    check(re.fullmatch(r"\$ *(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}", s), "unsupported_amount")
    return int(re.sub(r"\D", "", s))


def form_id(url):
    check(
        type(url) is str
        and len(url) <= 512
        and re.fullmatch(
            r"https://www\.nvsos\.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport\.aspx\?syn=(?:[a-z0-9]|%[a-f0-9]{2})+",
            url,
            re.IGNORECASE | re.ASCII,
        ),
        "source_url",
    )
    key = unquote(unquote(url.split("=")[1]))
    check(re.fullmatch(r"[\w+/=-]{8,160}", key, re.ASCII), "source_id")
    return key


def summary(raw, source, pin):
    office, amended, filed, raised, spent = PINS[pin]
    head = raw.split("_mobjReportSummary_trAffirmationsAndSignature")[0]
    title = re.findall(r"(?is)<title[^>]*>(.*?)</title>", head)
    check(
        len(title) == 1
        and clean(title[0])
        == "2026 Contributions & Expenses Report #1"
        + (" (Amended)" if amended else "")
        + " - Secretary of State of Nevada",
        "title",
    )
    check(
        re.findall(r'id="ctl\d+_mobjReportSummary_tdOfficeCell"[^>]*>([^<]*)', head) == [office],
        "office",
    )
    for field, flag in [("CANDIDATE", True), ("AMENDED", amended), ("LEGALDEFENSE", False)]:
        tags = re.findall(
            r'<input\b[^>]*id="ctl\d+_mobjReportSummary_chk' + field + r'"[^>]*>', head, re.IGNORECASE
        )
        check(
            len(tags) == 1 and bool(re.search(r"\schecked\b", tags[0], re.IGNORECASE)) == flag,
            "filing_type",
        )
    stamps = re.findall(
        r">\s*FILED\s*</td>\s*</tr>\s*<tr[^>]*>\s*<td[^>]*>([\s\S]{1,90}?)</td>", head, re.IGNORECASE
    )
    check(len(stamps) == 1 and clean(stamps[0]) == "Apr " + filed[-2:] + " 2026", "filing_stamp")
    lines = [0]
    selected = 0
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", head, re.DOTALL | re.IGNORECASE):
        if "Period:" in row and re.search(r"<input\b[^>]*\schecked\b", row, re.IGNORECASE):
            links = re.findall(r'href="([^"]+)"', row, re.IGNORECASE)
            check(
                len(links) == 1 and form_id(urljoin(source, links[0])) == form_id(source),
                "selected_version",
            )
            check(
                clean(row) == "Report #1 - Due April 15, 2026 Period: Jan 01, 2026 - Mar 31, 2026",
                "selected_period",
            )
            selected += 1
        cells = [
            clean(x) for x in re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.DOTALL | re.IGNORECASE)
        ]
        if cells and re.match(r"^(?:[1-9]|1[012])\. ", cells[0]):
            check(cells[0].startswith(str(len(lines)) + ". "), "line_order")
            amounts = [cents(x) for x in cells[1:] if x]
            check(len(amounts) == 2 and amounts[0] == amounts[1], "quarter_cumulative")
            lines.append(amounts[0])
    check(selected == 1 and len(lines) == 13, "summary_shape")
    check(
        sum(lines[1:8]) == lines[8] == raised and sum(lines[9:12]) == lines[12] == spent,
        "reported_totals",
    )
    check(lines[2] == lines[3] == 0, "loan_summary_requires_review")
    return lines


class Grids(HTMLParser):
    """A display row can contain parallel inner tables. Never flatten the party column."""

    def __init__(self, source):
        super().__init__()
        self.stack = []
        self.grids = {}
        self.feed(source)
        self.close()
        check(set(self.grids) == set(SCHEDULES), "schedule_inventory")
        check(not self.stack, "incomplete_table")

    def handle_starttag(self, t, attrs):
        if t == "table":
            table_id = dict(attrs).get("id", "")
            rows = []
            if self.stack:
                outer = self.stack[-1]
                check(outer and outer[-1][1], "unexpected_subtable")
                outer[-1][1][-1][1].append(rows)
            elif "_dg" not in table_id:
                return
            else:
                m = re.fullmatch(r"ctl\d+_mobj(\w+)_dg(\w+)", table_id)
                check(
                    m
                    and m[1] in SCHEDULES
                    and m[1].removeprefix("InKind") == m[2]
                    and m[1] not in self.grids,
                    "unexpected_grid",
                )
                self.grids[m[1]] = rows
            self.stack.append(rows)
        if not self.stack:
            return
        rows = self.stack[-1]
        if t == "tr":
            rows.append((dict(attrs).get("class"), []))
        if t == "td":
            check(bool(rows), "cell_without_row")
            rows[-1][1].append([[], []])

    def handle_endtag(self, t):
        if t == "table" and self.stack:
            self.stack.pop()

    def handle_data(self, d):
        if self.stack and self.stack[-1] and self.stack[-1][-1][1]:
            self.stack[-1][-1][1][-1][0].append(d)


def text(cell):
    return " ".join(" ".join(cell[0]).split())


def expand(cell):
    if not cell[1]:
        return [text(cell)]
    check(len(cell[1]) == 1 and not text(cell), "mixed_inner_content")
    items = []
    for _, columns in cell[1][0]:
        check(len(columns) == 1 and not columns[0][1], "nested_column_shape")
        items.append(text(columns[0]))
    check(bool(items), "empty_inner_table")
    return items


def schedule(kind, rows):
    width, di, ai, date_header, amount_header = SCHEDULES[kind]
    check(
        rows and rows[0][0] == "CHeader" and len(rows[0][1]) == width and len(rows) > 1, "grid_header"
    )
    headers = [text(c) for c in rows[0][1]]
    check(headers[di] == date_header and headers[ai] == amount_header, "grid_labels")
    totals = Counter()
    for cls, cells in rows[1:]:
        check(cls == "CUserData" and len(cells) == width, "grid_columns")
        if all(not text(c) and not c[1] for c in cells):
            continue
        check(bool(text(cells[0])) and not cells[0][1], "group_identity")
        dates = expand(cells[di])
        amounts = expand(cells[ai])
        check(len(dates) == len(amounts) and len(dates) > 0, "date_amount_pairing")
        if kind.endswith("Expenses") or kind == "InKindContributions":
            descriptions = expand(cells[1 if kind.endswith("Expenses") else 2])
            check(len(dates) == len(descriptions) and all(descriptions), "description_pairing")
        if kind.endswith("Contributions"):
            loan = cells[ai + 1]
            check(
                text(loan) in ("", "X")
                and not loan[1]
                and all(not text(c) and not c[1] for c in cells[ai + 2 :]),
                "loan_detail_requires_review",
            )
        amounts = [cents(s) for s in amounts]
        for stamp in dates:
            check(re.fullmatch("0[123]/[0-3][0-9]/2026", stamp), "date_outside_period")
            try:
                datetime.strptime(stamp, "%m/%d/%Y")
            except ValueError:
                raise Review("invalid_date") from None
        check(all(n > 0 for n in amounts), "zero_or_negative")
        total = sum(amounts)
        totals["entries"] += len(amounts)
        totals["scheduleCents"] += total
        if total <= 10000:
            totals["atMost100GroupCents"] += total
    return totals


def account(grid, main, small):
    detail = grid["scheduleCents"]
    low = grid["atMost100GroupCents"]
    # Group means exactly one displayed row, not a deduced person. Do not
    # classify individual entries by amount because a group can have many.
    if detail == main and low == 0:
        return "summary_only" if small else "none"
    if small > 0 and detail == main + small and low == small:
        return "already_in_schedule"
    raise Review("unresolved_schedule_coverage")


def archived_schedule(raw, source, pin):
    check(sha256(raw).hexdigest() == pin, "original_hash")
    s = raw.decode("utf-8-sig")
    lines = summary(s, source, pin)
    grids = Grids(s).grids
    totals = {k: schedule(k, grids[k]) for k in SCHEDULES}
    for kind, line in [
        ("Commitments", 4),
        ("InKindContributions", 5),
        ("InKindCommitments", 6),
        ("InKindExpenses", 10),
    ]:
        check(totals[kind]["scheduleCents"] == lines[line], "separate_schedule_mismatch")
    c = account(totals["Contributions"], lines[1], lines[7])
    e = account(totals["Expenses"], lines[9], lines[11])
    return {
        "linesCents": lines[1:],
        "smallContributions": c,
        "smallExpenses": e,
        "scheduleEntries": sum(t["entries"] for t in totals.values()),
    }


ROOT = Path(__file__).resolve().parents[2]
BASE = json.loads(Path(__file__).with_name("filing_baseline.json").read_bytes())
BALLOT = json.loads(Path(__file__).with_name("ballot_bindings.json").read_bytes())
PERIODS = [("01-01", "03-31"), ("04-01", "06-30"), ("07-01", "09-30"), ("10-01", "12-31")]


def token(value):
    return sha256(value.encode()).hexdigest()


def key(row):
    return token(form_id(row["sourceUrl"]))


def valid_date(s):
    return date.fromisoformat(s).isoformat() == s


def observed(row, seed):
    values = row["linesCents"]
    q = row["quarter"]
    check(
        type(q) is int
        and 1 <= q <= 4
        and len(values) == 12
        and all(type(x) is int and 0 <= x < 2**53 for x in values)
        and sum(values[:7]) == values[7]
        and sum(values[8:11]) == values[11],
        "quarter_lines",
    )
    start, end = PERIODS[q - 1]
    check(
        seed["year"] == 2026
        and valid_date(seed["observedOn"])
        and row["filedOn"] <= seed["observedOn"],
        "cutoff",
    )
    return dict(
        **row,
        periodStart=f"{seed['year']}-{start}",
        periodEnd=f"{seed['year']}-{end}",
        raisedCents=values[7],
        spentCents=values[11],
        status="observed",
    )


def quarter(r):
    year = r["periodStart"][:4]
    for i, (start, end) in enumerate(PERIODS, 1):
        if r["periodStart"] == year + "-" + start and r["periodEnd"] == year + "-" + end:
            return i
    raise Review("period")


def identity(r):
    check(
        valid_date(r["periodStart"])
        and valid_date(r["filedOn"])
        and r["filedOn"] >= r["periodEnd"]
        and r["candidate"].strip()
        and r["office"].strip()
        and "not specified" not in r["office"].lower()
        and type(r["amended"]) is bool
        and all(type(r[k]) is int and 0 <= r[k] < 2**53 for k in ("raisedCents", "spentCents")),
        "identity",
    )
    quarter(r)
    return tuple(
        r[k]
        for k in (
            "candidate",
            "office",
            "periodStart",
            "periodEnd",
            "filedOn",
            "amended",
            "raisedCents",
            "spentCents",
        )
    )


def normalized_office(office):
    return re.sub(r",? District ", ", District ", re.sub(r"^Nevada ", "State ", office))


def ballot_binding(sid, profile, link):
    """Pin reviewed race and report metadata. A matching roster never authenticates a filing."""
    fields = [
        sid, profile["jurisdiction"], profile["electionYear"], profile["name"],
        normalized_office(profile["office"]), link.get("listedReport"), link.get("listedFiledOn"),
    ]
    return token(json.dumps(fields, separators=(",", ":")))


def matches_directory(r, profile, link, isolated):
    if profile["electionYear"] != int(r["periodStart"][:4]):
        return False
    if "listedReport" in link:
        label = f"Report {quarter(r)}" + (" (Amended)" if r["amended"] else "")
        office = normalized_office(profile["office"])
        # A different printed name on a reviewed standalone form conveys no profile alias.
        return (
            profile["jurisdiction"] == "Nevada"
            and link["listedReport"] == label
            and link["listedFiledOn"] == r["filedOn"]
            and r["office"] == office
            and (r["candidate"] == profile["name"] or isolated)
        )
    # Prior name variants are bound to the exact source ID, names and office.
    binding = token(
        json.dumps(
            [form_id(r["sourceUrl"]), link["candidate"], link["office"], r["candidate"], r["office"]]
        )
    )
    return (
        profile["jurisdiction"] in {"Washoe County", "Washoe County, Nevada"}
        and profile["entityType"] == "candidate"
        and identity(r)[1:] == identity(link)[1:]
        and (link["candidate"] == r["candidate"] or binding in BASE["observedNames"])
    )


def copy_path(project, pin):
    files = list((project / "data/raw/nv-sos/html").glob("*-" + pin[:12] + ".html"))
    check(
        len(files) == 1
        and not files[0].is_symlink()
        and files[0].is_file()
        and files[0].stat().st_size < 8388608,
        "archive_missing",
    )
    return files[0]


def check_copy(project, pin, row):
    raw = copy_path(project, pin).read_bytes()
    details = archived_schedule(raw, row["sourceUrl"], pin)
    names = re.findall(
        r'id="ctl\d+_mobjReportSummary_tdCandidateNameCell"[^>]*>([^<]*)', raw.decode("utf8")
    )
    expected = PINS[pin]
    check(
        names == [row["candidate"]]
        and row["periodStart"] == "2026-01-01"
        and tuple(row[k] for k in ("office", "amended", "filedOn", "raisedCents", "spentCents"))
        == expected,
        "archived_identity",
    )
    if row["status"] == "archived":
        check(row["sha256"] == pin and row["retrievedAt"] is None, "archived_hash")
    return details


def timestamp(stamp):
    if not isinstance(stamp, str) or not re.fullmatch(
        r"20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", stamp
    ):
        return False
    try:
        datetime.fromisoformat(stamp[:-1])
    except ValueError:
        return False
    return True


def audit(coverage, project=ROOT):
    """Review a manifest-verified financial coverage file without retrieving any filings.

    The caller retains responsibility for release integrity. Hashes identify source
    records in the private queue. No annual balance or candidate match is inferred.
    """
    direct = coverage["directFilingChecks"]
    links = defaultdict(list)
    downloaded = []
    owners = {}
    check(len(coverage["records"]) <= 100000, "too_many_profiles")
    for profile in coverage["records"]:
        finance = profile["campaignFinance"]
        for link in finance.get("officialReports", []) + finance.get("officialReportLeads", []):
            links[key(link)].append((profile, link))
        for row in finance.get("directReports", []):
            owners[key(row)] = profile
            downloaded.append(row)
    downloaded.extend(direct.get("standalone", []))
    forms = {}
    isolated = set()
    hold = {}
    for kind in ("observations", "standalone"):
        seed = json.loads((project / f"data/seed/nevada-sos-{kind}-2026.json").read_bytes())
        for row in seed["reports"]:
            sid = key(row)
            if kind == "standalone":
                isolated.add(sid)
            r = observed(row, seed)
            identity(r)
            if sid in forms:
                hold[sid] = "duplicate_observation"
            forms[sid] = r
    expected_links = set(forms)
    attempts = {key(row): row for row in direct["attempts"]}
    check(
        len(attempts) == len(direct["attempts"]) == direct["attempted"]
        and direct["attempted"] + direct["deferred"] == direct["eligible"]
        and type(direct["blocked"]) is bool
        and type(direct["deferred"]) is int
        and direct["deferred"] >= 0
        and direct["blocked"] == bool(direct["blockedUntil"]),
        "attempt_inventory",
    )
    for row in direct["attempts"] + direct.get("pendingReview", []):
        if row["outcome"] == "needs_review":
            hold[key(row)] = "state_review"
    seen = set()
    for r in downloaded:
        sid = key(r)
        prev = forms.get(sid)
        if sid in seen:
            hold[sid] = "duplicate_download"
        seen.add(sid)
        attempt = attempts.get(sid, {})
        if (
            r["sourceKind"] != "nevada_sos"
            or r["status"] not in ("archived", "retained", "verified")
            or not re.fullmatch("[0-9a-f]{64}", r["sha256"])
            or (prev and identity(r) != identity(prev))
            or (
                r["status"] == "verified"
                and (
                    attempt.get("outcome") != "verified"
                    or attempt.get("sha256") != r["sha256"]
                    or not timestamp(attempt.get("attemptedAt"))
                    or not timestamp(r["retrievedAt"])
                    or r["retrievedAt"] < attempt["attemptedAt"]
                )
            )
            or (
                r["status"] in {"verified", "retained"}
                and (not timestamp(r["retrievedAt"]) or r["retrievedAt"][:10] < r["filedOn"])
            )
            or (r["status"] == "archived" and sid not in BASE["archived"].values())
        ):
            hold[sid] = "state_review"
        if sid not in links and sid not in BASE["archived"].values() and sid not in isolated:
            # A newly discovered report for a statewide candidate may have no directory lead.
            p = owners.get(sid, {})
            if not (
                p.get("entityType") == "candidate"
                and p.get("jurisdiction") == "Nevada"
                and r["office"]
                in {
                    "Governor",
                    "Lieutenant Governor",
                    "Attorney General",
                    "Secretary of State",
                    "State Treasurer",
                    "State Controller",
                }
                and r["candidate"] == p["name"]
                and r["office"] == p["office"]
                and int(r["periodStart"][:4]) == p["electionYear"]
            ):
                hold[sid] = "unbound_download"
        forms[sid] = r
    # Even a download agreeing with a changed directory entry needs a fresh
    # review against the original race. Check every mirror of the source ID.
    pinned = BALLOT["links"]
    reviewed = pinned.keys() & links.keys()
    drift = {
        sid for sid in reviewed
        if any(ballot_binding(sid, p, link) != pinned[sid] for p, link in links[sid])
    }
    for sid in drift:
        hold.setdefault(sid, "ballot_link_changed")
    versions = defaultdict(set)
    for sid, r in forms.items():
        versions[identity(r)[:3]].add(sid)
        if not all(matches_directory(r, p, l, sid in isolated) for p, l in links.get(sid, [])):
            hold[sid] = "directory_conflict"
    for ids in versions.values():
        if len(ids) > 1:
            for sid in ids:
                hold[sid] = "competing_quarter"
    # Only inspect immutable historic copies. Download metadata is never refreshed by this check.
    schedules = []
    failed = {}
    for pin, sid in BASE["archived"].items():
        try:
            schedules.append(check_copy(project, pin, forms[sid]))
        except (Review, KeyError, TypeError, ValueError, OSError):
            failed[sid] = "archive_review"
            # A changed download must not silently clear the historical review.
            hold[sid] = "archive_review"
    accepted = {sid: r for sid, r in forms.items() if sid not in hold}
    missing = links.keys() - accepted.keys()
    baseline = BASE["unmatched"]
    issues = {sid: baseline.get(sid, "no_saved_form") for sid in missing}
    # Dropping a directory link does not count as resolving an earlier gap.
    lost = (baseline.keys() | expected_links) - links.keys()
    issues.update(dict.fromkeys(lost, "link_removed"))
    issues.update(failed)
    issues.update(hold)

    def embedded(field, line):
        return sum(s["linesCents"][line - 1] for s in schedules if s[field] == "already_in_schedule")

    status = Counter(r["status"] for r in accepted.values())
    summary = {
        "forms": len(accepted),
        "uniqueLinks": len(links),
        "unmatchedLinks": len(missing),
        "mirroredLinks": sum(len(group) - 1 for group in links.values()),
        "verified": status["verified"],
        "archived": status["archived"],
        "retained": status["retained"],
        "disputed": len(hold),
        "blocked": direct["blocked"],
        "deferred": direct["deferred"],
        "archiveErrors": len(failed),
        "scheduleForms": len(schedules),
        "scheduleEntries": sum(s["scheduleEntries"] for s in schedules),
        "embeddedSmallContributionsCents": embedded("smallContributions", 7),
        "embeddedSmallExpensesCents": embedded("smallExpenses", 11),
        "ballotLinksUnchanged": len(reviewed - drift),
        "ballotLinksChanged": len(drift),
        "ballotLinksAbsent": len(pinned.keys() - links.keys()),
        "previousGapsMatched": len(baseline.keys() & links.keys() & accepted.keys()),
        "removedLinks": len(lost),
        "newUnmatched": len(missing - baseline.keys()),
        "gapCount": len(issues),
    }
    check(len(links.keys() | issues.keys() | forms.keys()) <= 10000, "too_many_sources")
    return {
        "summary": summary,
        "gaps": [{"key": sid, "issue": issues[sid]} for sid in sorted(issues)],
        "matchedLinks": sorted(links.keys() & accepted.keys()),
    }
