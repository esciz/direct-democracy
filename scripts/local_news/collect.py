"""Collect registered headlines and short RSS summaries. Never fetch articles."""
import argparse
from datetime import UTC, date, datetime, timedelta
from email.utils import parsedate_to_datetime
from html import unescape
from html.parser import HTMLParser
from http.client import HTTPException, HTTPSConnection
import json
from pathlib import Path
import re
import sys
from time import monotonic
from unicodedata import normalize
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET
from zoneinfo import ZoneInfo

REGISTRY = Path(__file__).resolve().parents[2] / "lib/news/jurisdictions.json"
COMMUNITIES = {c["communityId"]: c for c in json.loads(REGISTRY.read_text(encoding="utf-8"))}
DEFAULT = "carson-city"
FEEDS = tuple(s["url"] for s in COMMUNITIES[DEFAULT]["sources"])
ENDPOINTS = frozenset(s["url"] for c in COMMUNITIES.values() for s in c["sources"])
PACIFIC = ZoneInfo("America/Los_Angeles")
MAX_BYTES = 1_000_000
MAX_AGE = timedelta(days=14)
TIMEOUT = 10


def download(source):
    if source not in ENDPOINTS:
        raise ValueError("unknown feed")
    location = urlsplit(source)
    if (location.scheme != "https" or location.netloc != location.hostname or
            location.query or location.fragment or not location.path.startswith("/")):
        raise ValueError("invalid registered feed")
    # Use a new HTTPS connection to a fixed host. Never follow redirects, feed
    # discovery links, item links, enclosures or image references.
    deadline = monotonic() + TIMEOUT
    conn = HTTPSConnection(location.hostname, timeout=TIMEOUT)
    try:
        conn.request("GET", location.path, headers={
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
    ("Public health", r"public health|health inspections?|health department|health district|air quality|drinking water|"
                       r"dust control permits?|emergency alert system"),
    ("Government", r"board of supervisors|school board|school district|city council|legislature|ordinances?|"
                   r"public hearings?|ballot|elections?|voters?|budget|tax(?:es)?|bond measures?|"
                   r"public spending|procurement|contracts?|invoices?|public records|city grants?|"
                   r"mayor|supervisors?|resolutions?|school closures?|moratorium|rate increase|county commissioners?|"
                   r"county manager|library system|assessment notices|schools and students|fire services study"),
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


def canonical(raw, published, source):
    if not raw or len(raw) > 1500 or re.search(r"[\s\\\x00-\x1f\x7f]", raw):
        return None
    url = urlsplit(raw)
    host = urlsplit(source["origin"]).hostname
    if url.scheme != "https" or url.netloc.lower() not in (host, host.removeprefix("www.")):
        return None
    path = url.path
    if "//" in path:
        return None
    if not re.fullmatch(source["pathPattern"], path):
        path = path.removesuffix("/") if path.endswith("/") else path + "/"
    if not re.fullmatch(source["pathPattern"], path):
        return None
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", path.rstrip("/").split("/")[-1]):
        return None
    if source.get("datePath") == "ym":
        if not path.startswith(published.astimezone(PACIFIC).strftime("/%Y/%m/")):
            return None
    elif source.get("datePath"):
        a, b, c = map(int, path.split("/")[1:4])
        expected = date(c, a, b) if source["datePath"] == "mdy" else date(a, b, c)
        if expected != published.astimezone(PACIFIC).date():
            return None
    return source["origin"] + path


def iso(dt):
    return dt.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


class SummaryText(HTMLParser):
    """Read only text from RSS descriptions. Ignore attributes and attachments."""

    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "iframe", "noscript", "form", "template", "svg"}:
            raise ValueError("unsupported content")
        if tag in {"p", "br", "div", "li", "blockquote"}:
            self.parts.append(" ")

    def handle_data(self, data):
        self.parts.append(data)


def excerpt(item):
    summaries = item.findall("description")
    if len(summaries) != 1 or len(summaries[0]):
        return ""
    fragment = summaries[0].text or ""
    if not 40 <= len(fragment) <= 16384:
        return ""
    parser = SummaryText()
    try:
        parser.feed(fragment)
        parser.close()
    except (ValueError, AssertionError):
        return ""
    value = " ".join(normalize("NFC", "".join(parser.parts)).split())
    value = re.split(r"\s+The post .+? appeared first on ", value, maxsplit=1)[0]
    if re.search(r"[<>@\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]|"
                 r"https?:|www\.|\b[\w-]+\.[a-z]{2,}\b|(?:\d[ ()+.-]*){7,}|"
                 r"\b\d{1,5}\s+(?:\w+\.?\s+){1,5}(?:street|road|avenue|boulevard|lane|way|St\.|Rd\.|Ave\.)\b",
                 value, re.I):
        return ""
    # A feed snippet may break off in the middle of a claim. Prefer the last
    # complete sentence and visibly mark a fragment when there is no sentence.
    if re.search(r"(?:\[(?:…|\.\.\.)\]|…|\.\.\.)$", value) or len(value.encode("utf-16-le")) > 960:
        value = re.sub(r"\s*(?:\[(?:…|\.\.\.)\]|…|\.\.\.)$", "", value)
        if len(value.encode("utf-16-le")) > 958:
            value = value.encode("utf-16-le")[:958].decode("utf-16-le", "ignore").rsplit(" ", 1)[0]
        ends = [m.end() for m in re.finditer(r"[.!?](?=\s+[A-Z]|$)", value)]
        value = value[:ends[-1]] if ends and ends[-1] >= 40 else value + "…"
    return value if len(value) >= 40 else ""


def story(item, now, source, place):
    if any(len(item.findall(k)) != 1 for k in ("title", "link", "pubDate")):
        return None
    title = plain(item.find("title"))
    categories = {plain(c).casefold() for c in item.findall("category")}
    # The publication schema measures strings in UTF-16 code units.
    if len(title) < 8 or len(title.encode("utf-16-le")) > 450 or EXCLUDE.search(title):
        return None
    required = {s.casefold() for s in source.get("requiredTags", [])}
    local = {s.casefold() for s in source.get("localTags", [])}
    if required and not required.intersection(categories):
        return None
    if not required and not local.intersection(categories) and not re.search(
            r"\b" + re.escape(place["name"]) + r"\b", title, re.I):
        return None
    # Courts & Crime also covers county procurement. Retain only explicitly
    # government-tagged contract reporting. Crime in a headline still fails.
    if "government" in categories and re.search(r"\bcontracts?\b", title, re.I):
        categories.discard("courts & crime")
    if any(EXCLUDE.search(c) or c in {"jobs", "job openings", "commission agenda"} for c in categories):
        return None
    if re.search(r"\b(?:upcoming .*meeting|meeting today)\b", title, re.I):
        return None
    category = next((name for name, search in CIVIC if search.search(title)), None)
    if not category:
        return None
    stamp = parsedate_to_datetime(plain(item.find("pubDate")))
    if stamp.tzinfo is None or not now - MAX_AGE <= stamp <= now:
        return None
    url = canonical(item.findtext("link", "").strip(), stamp, source)
    if not url:
        return None
    row = {"title": title, "sourceUrl": url, "publishedAt": iso(stamp), "category": category}
    summary = excerpt(item)
    if summary and summary != title:
        row["excerpt"] = summary
    return row


def parse(data, now, community=DEFAULT, endpoint=None):
    place = COMMUNITIES[community]
    source = next(s for s in place["sources"] if not endpoint or s["url"] == endpoint)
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
            row = story(item, now, source, place)
        except (ValueError, OverflowError, TypeError, IndexError):
            continue
        if row:
            stories.append(row)
    return stories


def collect(now, fetch=download, community=DEFAULT):
    sources, seen = [], {}
    for registered in COMMUNITIES[community]["sources"]:
        source = registered["url"]
        try:
            rows = parse(fetch(source), now, community, source)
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
    options = argparse.ArgumentParser()
    options.add_argument("--community", choices=COMMUNITIES, default=DEFAULT)
    args = options.parse_args()
    print(json.dumps(collect(datetime.now(UTC), community=args.community), ensure_ascii=False, separators=(",", ":")))
