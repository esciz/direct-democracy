"""Collect public headline metadata only. No article URLs are fetched."""
from datetime import UTC, date, datetime, timedelta
from email.utils import parsedate_to_datetime
from html import unescape
from http.client import HTTPException, HTTPSConnection
import json
import re
import sys
from time import monotonic
from unicodedata import normalize
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET
from zoneinfo import ZoneInfo

HOST = "www.carsonnow.org"
FEEDS = ("https://www.carsonnow.org/feed", "https://www.carsonnow.org/category/business/feed")
PACIFIC = ZoneInfo("America/Los_Angeles")
MAX_BYTES = 1_000_000
MAX_AGE = timedelta(days=14)
TIMEOUT = 10


def download(source):
    if source not in FEEDS:
        raise ValueError("unknown feed")
    # Use a new HTTPS connection to a fixed host. Never follow redirects, feed
    # discovery links, item links, enclosures or image references.
    deadline = monotonic() + TIMEOUT
    conn = HTTPSConnection(HOST, timeout=TIMEOUT)
    try:
        conn.request("GET", urlsplit(source).path, headers={
            "User-Agent": "DirectYourDemocracy/1.0 (public headline index)",
            "Accept": "application/rss+xml, application/xml, text/xml",
            "Accept-Encoding": "identity",
        })
        response = conn.getresponse()
        if (response.status != 200 or
                response.headers.get_content_type() not in {"application/rss+xml", "application/xml", "text/xml"} or
                response.getheader("Content-Encoding", "identity").lower() != "identity" or
                (response.length is not None and response.length > MAX_BYTES)):
            raise ValueError("unexpected feed response")
        body = bytearray()
        while len(body) <= MAX_BYTES:
            if monotonic() > deadline:
                raise TimeoutError("feed deadline")
            block = response.read1(min(65536, MAX_BYTES + 1 - len(body)))
            if not block:
                if response.length:
                    raise ValueError("incomplete response")
                return bytes(body)
            body.extend(block)
        raise ValueError("feed too large")
    finally:
        conn.close()


class LimitedTree(ET.TreeBuilder):
    def __init__(self):
        super().__init__()
        self.depth = self.nodes = 0

    def doctype(self, *args):
        raise ValueError("DTD forbidden")

    def start(self, tag, attrs):
        self.nodes += 1
        self.depth += 1
        if self.nodes > 12000 or self.depth > 20:
            raise ValueError("excess XML complexity")
        return super().start(tag, attrs)

    def end(self, tag):
        self.depth -= 1
        return super().end(tag)


# A local category alone also captures statewide syndication and ad listings.
# Match public business in the headline, never keywords in ads or body copy.
EXCLUDE = re.compile(
    r"\b(?:opinions?|letters? to|editorials?|column|reader content|commentary|obituaries|"
    r"crime|arrests?|arrested|bookings?|suspect|burglary|accused|sentenced|homicide|shooting|"
    r"accident|crash|weather|forecast|sports|arts and entertainment|holiday guide|"
    r"ads?|advertisements?|sponsored|advertorial|promotions?|giveaway|for sale|press release|"
    r"fundraisers?|festival|gala|concert|celebration|celebrate|roundup|events?)\b", re.I)
TOPICS = [
    ("Labor", r"(?:un)?employment|labor market|workforce|jobs?|layoffs?|wages?|labor agreement|collective bargaining"),
    ("Development", r"data cent(?:er|re)s?|(?:re)?zoning|subdivision|land use|housing|(?:re)?development|"
                    r"planning commission|special use permit|annexation|industrial park|affordable homes"),
    ("Infrastructure", r"road (?:report|work|closures?|projects?)|roadwork|paving|highway project|"
                       r"public works|transit|infrastructure|water (?:rates?|supply|rights?|use|system)|"
                       r"sewer|wastewater|utilities|electricity|power grid|broadband"),
    ("Public health", r"public health|health inspections?|health department|health district|air quality|drinking water"),
    ("Government", r"board of supervisors|school board|school district|city council|legislature|ordinances?|"
                   r"public hearings?|ballot|elections?|voters?|budget|tax(?:es)?|bond measures?|"
                   r"public spending|procurement|contracts?|invoices?|public records|city grants?|"
                   r"mayor|supervisors?|resolutions?|school closures?|moratorium|rate increase"),
    ("Business", r"economic development|business (?:proposal|license|expansion)|new (?:factory|plant|warehouse)|"
                 r"gaming revenue|incentives?|tax abatements?"),
]
CIVIC = [(name, re.compile(r"\b(?:" + words + r")\b", re.I)) for name, words in TOPICS]


def plain(node):
    if node is None or len(node) or not node.text or len(node.text) > 2048:
        return ""
    value = " ".join(normalize("NFC", unescape(node.text)).split())
    if re.search(r"[<>\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]", value):
        return ""
    return value


def canonical(raw, published):
    if not raw or len(raw) > 1500 or re.search(r"[\s\\\x00-\x1f\x7f]", raw):
        return None
    url = urlsplit(raw)
    if url.scheme != "https" or url.netloc.lower() not in (HOST, "carsonnow.org"):
        return None
    path = url.path.removesuffix("/")
    if not re.fullmatch(r"/[0-9]{2}/[0-9]{2}/20[0-9]{2}/[a-z0-9]+(?:-[a-z0-9]+)*", path):
        return None
    _, month, day, year, slug = path.split("/")
    if len(slug) > 220:
        return None
    if date(int(year), int(month), int(day)) != published.astimezone(PACIFIC).date():
        return None
    return "https://" + HOST + path


def iso(dt):
    return dt.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def story(item, now):
    if any(len(item.findall(k)) != 1 for k in ("title", "link", "pubDate")):
        return None
    title = plain(item.find("title"))
    categories = {plain(c).casefold() for c in item.findall("category")}
    # The publication schema measures strings in UTF-16 code units.
    if (len(title) < 8 or len(title.encode("utf-16-le")) > 450 or "carson city" not in categories or
            EXCLUDE.search(title) or any(EXCLUDE.search(c) for c in categories)):
        return None
    category = next((name for name, search in CIVIC if search.search(title)), None)
    if not category:
        return None
    stamp = parsedate_to_datetime(plain(item.find("pubDate")))
    if stamp.tzinfo is None or not now - MAX_AGE <= stamp <= now:
        return None
    source = canonical(item.findtext("link", "").strip(), stamp)
    if not source:
        return None
    return {"title": title, "sourceUrl": source, "publishedAt": iso(stamp), "category": category}


def parse(data, now):
    if not 0 < len(data) <= MAX_BYTES or b"\x00" in data:
        raise ValueError("invalid XML length or encoding")
    text = data.decode("utf-8-sig")
    if re.search(r"<!\s*(?:doctype|entity)\b", text, re.I):
        raise ValueError("XML declarations forbidden")
    root = ET.fromstring(text, parser=ET.XMLParser(target=LimitedTree()))
    if root.tag != "rss" or len(root.findall("channel")) != 1:
        raise ValueError("not RSS")
    items = root.findall("channel/item")
    if not 1 <= len(items) <= 200:
        raise ValueError("unexpected item count")
    stories = []
    for item in items:
        try:
            row = story(item, now)
        except (ValueError, OverflowError, TypeError, IndexError):
            continue
        if row:
            stories.append(row)
    return stories


def collect(now, fetch=download):
    sources, seen = [], {}
    for source in FEEDS:
        try:
            rows = parse(fetch(source), now)
        except (HTTPException, OSError, ValueError, ET.ParseError) as error:
            print(f"{source} unavailable ({type(error).__name__})", file=sys.stderr)
            continue
        sources.append(source)
        for row in rows:
            seen.setdefault(row["sourceUrl"], row)
    if not sources:
        raise SystemExit("No valid local news feeds")
    rows = sorted(seen.values(), key=lambda row: row["publishedAt"], reverse=True)
    return {"checkedAt": iso(now), "sources": sources, "stories": rows[:50]}


if __name__ == "__main__":
    print(json.dumps(collect(datetime.now(UTC)), ensure_ascii=False, separators=(",", ":")))
