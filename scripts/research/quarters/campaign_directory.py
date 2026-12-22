"""Read-only quarterly discovery. Links are leads, never evidence of an office or current version."""
import html
import re
import subprocess
from datetime import date, datetime
from urllib.parse import unquote

ROOT = "https://www.gopwatchnv.com/"
REPORT = "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn="
SEARCH = "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/CEFDSearchUU/Search.aspx"
LIMIT = 4_000_000
TARGET = {"CC": "Carson City", "WAS": "Washoe"}
ANCHOR = re.compile(r'<a class="chip" href="([^"]{1,256})" target="_blank" rel="noopener">([^<]{1,90})(?:<small>filed (\d{1,2}/\d{1,2}/20\d\d)</small>)?</a>')


def require(ok, reason="directory_layout"):
    if not ok:
        raise ValueError(reason)


def identifier(url):
    require(isinstance(url, str) and url.startswith((REPORT, REPORT.replace('/SOSCandidateServices/', '/SoSCandidateServices/'))) and len(url)<=256, "bad_source")
    raw = url[len(REPORT):]
    require(re.fullmatch(r"(?:[A-Za-z0-9+/=]|%[A-Fa-f0-9]{2})+", raw), "bad_source")
    key = unquote(unquote(raw))  # A literal '+' is part of the identifier.
    require(re.fullmatch(r"[A-Za-z0-9+/]{22}==", key), "bad_identifier")
    return key


def fetch(area):
    require(area in ("legislature", "county"))
    try:
        r = subprocess.run(["curl", "-q", "--fail", "--silent", "--connect-timeout", "7",
                            "--max-time", "16", "--max-filesize", str(LIMIT), "--proto", "=https",
                            "--write-out", "\n%{http_code}\n%{content_type}", ROOT + area],
                           stdin=subprocess.DEVNULL, capture_output=True, timeout=19, check=True)
        payload, code, content = r.stdout.rsplit(b"\n", 2)
        require(code == b"200" and content.split(b";")[0].lower()==b"text/html", "bad_response")
        return payload
    except (OSError, subprocess.SubprocessError, ValueError):
        raise ValueError("directory_unavailable") from None


def one(pattern, text):
    matches = re.findall(pattern, text)
    require(len(matches) == 1)
    value = html.unescape(matches[0]).strip()
    require(value and not re.search(r'[\x00-\x1f<>]', value))
    return value


def parse(area, raw, disclosures=None):
    require(area in ("county", "legislature") and isinstance(raw, bytes) and 0 < len(raw)<=LIMIT)
    try:
        page = raw.decode("utf8")
    except UnicodeError:
        raise ValueError("invalid_encoding") from None
    require(page.rstrip().endswith("</html>"), "incomplete_page")
    parts = page.split("<script")
    require(all("</script>" in p for p in parts[1:]))
    page = parts[0] + "".join(p.partition("</script>")[2] for p in parts[1:])
    county = area == "county"
    title = "Nevada County Races " if county else "Nevada Legislature Campaign Finance "
    year = int(one(r"<title>" + title + r"(20\d\d)\b[^<]*</title>", page))
    require(year>=2026, "stale_edition")
    title_count = r"in \d+ county races" if county else "on the ballot"
    total = int(one(r"<b>(\d{1,4})</b><span>candidates " + title_count + "</span>", page))
    cards = page.split('<details class="car">')[1:]
    require(total == len(cards) == page.count("<details") == page.count("</details>"), "incomplete_cards")
    rows, profiles, seen, codes = [], set(), set(), set()
    for i, part in enumerate(cards, 1):
        card, close, _ = part.partition("</details>")
        require(close and len(card)<160000 and card.count("</summary>")==1)
        header = card.partition("</summary>")[0]
        require(one(r'<span class="pos">(\d+)</span>', header)==str(i), "missing_position")
        name = one(r'<span class="nm">([^<]{1,96})</span>', header)
        code = one(r'<span class="num [^"]+">([^<]{1,6})</span>', header)
        if county:
            office = one(r'<span class="meta">([^<·]{1,150}) · ', header)
            regions = [k for k,v in TARGET.items() if re.search(r"\b"+v+r"\b", office, re.I)]
            require(regions == ([code] if code in TARGET else []), "county_conflict")
            if code not in TARGET:
                continue
        else:
            office = one(r'<span class="meta">[^<·]+ · ((?:Assembly|Senate) District \d{1,2})</span>',header)
            require(code == office[0]+"D"+office.split()[-1], "district_conflict")
        require(name not in profiles, "duplicate_profile")
        profiles.add(name)
        codes.add(code)
        container = '<div class="reps">' if county else '<div class="actions">'
        before, sep, body = card.partition(container)
        links, end, after = body.partition("</div>")
        require(sep and end and container not in body and "ViewCCEReport" not in before+after)
        if not county:
            links = re.sub(r'<button class="btn" data-open="\d+">[^<]*</button>', "", links)
        anchors = ANCHOR.findall(links)
        require(anchors and not ANCHOR.sub("", links).strip(), "incomplete_links")
        require(sum(url == SEARCH and label == "Search SOS for all filings" and not filed
                    for url,label,filed in anchors) == int(not county))
        count = 0
        for url,label,filed in anchors:
            if url==SEARCH:
                require(not county and not filed and label=="Search SOS for all filings")
                continue
            token = identifier(url)
            require(token not in seen, "duplicate_form")
            seen.add(token)
            try:
                when = datetime.strptime(filed, "%m/%d/%Y").date()
            except ValueError:
                raise ValueError("invalid_date") from None
            disclosure=re.fullmatch(r"Financial disclosure (20\d\d)( \(Amended\))?",label,re.I)
            if county and disclosures is not None and disclosure and int(disclosure[1])>=2026:
                disclosures.append(dict(name=name, office=office, area={"CC":"carson-city","WAS":"washoe-county"}[code],
                    year=int(disclosure[1]), filed=when.isoformat(), amended=bool(disclosure[2]), url=url))
            if re.fullmatch(r"(?:20\d\d Annual(?: report)?|Financial disclosure 20\d\d|20\d\d Appointment Financial Disclosure)(?: \(Amended\))?",label,re.I):
                continue
            match = re.fullmatch(r"Report ([1-4])( \(Amended\))?",label,re.I)
            require(match, "unknown_report")
            quarter = int(match[1])
            # Report labels are edition-relative. Late amendments and January Q4
            # filings stay in that edition. Do not silently switch elections.
            require(date(year,quarter*3,[31,30,30,31][quarter-1]) <= when and when.year<=year+1,"period_conflict")
            rows.append(dict(name=name,office=office,sourceUrl=url,quarter=quarter,year=year,
                             amended=bool(match[2]),filedOn=when.isoformat(),area=area))
            count += 1
        require(count or (not county and not any(url!=SEARCH for url,_,_ in anchors)
                          and 'class="badge ' not in header), "empty_profile")
    require(rows and (not county or set(TARGET)<=codes), "empty_scope")
    return rows


def discover(disclosures=None) -> list[dict]:
    result, seen, editions = [], set(), set()
    for area in ("legislature","county"):
        rows = parse(area,fetch(area),disclosures)
        # These are floors for the reviewed 2026 edition only. Omitted forms
        # should cause a hold rather than appear to be a clean current result.
        year = rows[0]["year"]
        editions.add(year)
        if year==2026:
            require(len(rows)>={"legislature":323,"county":107}[area] and
                    len({r["name"] for r in rows})>={"legislature":100,"county":31}[area],"coverage_loss")
        for row in rows:
            token = identifier(row["sourceUrl"])
            require(token not in seen, "duplicate_across_areas")
            seen.add(token)
        result.extend(rows)
    require(len(editions)==1, "different_editions")
    return result
