"""Nevada candidate quarterly C&E viewer. Offline projection, never a race assignment.

Follows the project's direct-filing-parser.ts contract. Unlike the publishing
parser, this private reader preserves an explicit 'Office Not Specified'.
All comparisons to other filings and approved snapshots belong to the caller.
"""
from datetime import date
from html.parser import HTMLParser
import re
from urllib.parse import unquote, urljoin

_MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
_URL = re.compile(r"https://www\.nvsos\.gov/SOSCandidateServices/AnonymousAccess/"
                  r"ViewCCEReport\.aspx\?syn=((?:[a-z0-9]|%[0-9a-f]{2})+)", re.I | re.ASCII)
_MARK = "_mobjreportsummary_"
_FIELDS = {"tdcandidatenamecell": "candidate", "tdofficecell": "office", "tddistrictcell": "district"}
_TOTALS = {8: "8. Total Amount of All Contributions (Add Lines 1 through 7)",
           12: "12. Total Amount of All Expenses (Add Lines 9 through 11)"}


class QuarterVersionMismatch(ValueError):
    """Checked official link differs. Fetch and validate this public form separately."""

    def __init__(self, canonical_url):
        super().__init__("different_checked_quarter_link")
        self.canonical_url = canonical_url


def _check(condition):
    if not condition:
        raise ValueError("invalid_quarter_form")


def _identifier(url):
    _check(isinstance(url, str) and len(url) <= 512)
    match = _URL.fullmatch(url)
    _check(match)
    # Literal + is part of the identifier, never form-encoded whitespace.
    value = unquote(unquote(match[1]))
    _check(re.fullmatch(r"[a-zA-Z0-9_+/=-]{8,160}", value))
    return value


def _date(text):
    m = re.fullmatch(r"([A-Z][a-z]{2}) ([0-9]{1,2}),? (20[0-9]{2})", text)
    _check(m and m[1] in _MONTHS)
    return date(int(m[3]), _MONTHS.index(m[1]) + 1, int(m[2]))


def _cents(text):
    match = re.fullmatch(r"\$ ?((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\.[0-9]{2})", text)
    _check(match and len(text) <= 26)
    n = int(match[1].replace(",", "").replace(".", ""))
    _check(n < 2**53)
    return n


def _district(office, district):
    if not district or office == "Office Not Specified":
        return
    for term, expected in ((r"\b(?:AD(?= *\d)|Assembly\b)", "Assembly"),
                           (r"\b(?:SD(?= *\d)|Senat(?:e|or)\b)", "Senate"),
                           (r"\bCommissioner\b", "Commissioner")):
        if re.search(term, district, re.I):
            _check(re.search(r"\b" + expected + r"\b", office, re.I))
    seat = re.search(r"\bDistrict (\d{1,2}|[A-Z])$", office, re.I)
    nums = re.findall(r"\d+", district)
    letter = re.fullmatch(r"(?:District )?([a-z])", district, re.I)
    if nums:
        _check(seat and len(nums) == 1 and seat[1].isdigit() and int(seat[1]) == int(nums[0]))
    if letter:
        _check(seat and seat[1].upper() == letter[1].upper())


def _text(parts):
    return " ".join(" ".join(parts).split())


class _Reader(HTMLParser):
    """Process nested tables one row at a time. Retain only selected cells."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows = []
        self.fields = {}
        self.boxes = {}
        self.title = None
        self.pieces = None
        self.filed = None
        self.expect_date = self.ended = self.summary = self.expenses = False
        self.selected = None
        self.periods = {}
        self.lines, self.ytd = [], []

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            _check(self.pieces is None and self.title is None)
            self.pieces = []
        if tag not in ("input", "td", "tr", "a"):
            return
        a = dict(attrs)
        identifier = (a.get("id") or "").lower()
        field = identifier.split(_MARK, 1)[1] if _MARK in identifier else ""
        if self.ended:
            _check(field not in _FIELDS and field != "traffirmationsandsignature"
                   and field not in {"chkcandidate","chkamended","chkparty","chkpac","chklegaldefense"})
            return
        if field == "traffirmationsandsignature":
            _check(tag in ("tr","td") and len(self.lines) == 12)
            self.ended = True
            self.rows.clear()
            return
        if tag == "tr":
            _check(len(self.rows) < 50)
            self.rows.append(dict(cells=[], pieces=None, field="", links=[], checked=0))
            return
        row = self.rows[-1] if self.rows else None
        if tag == "input":
            if field.startswith("chk"):
                _check(len(a)==len(attrs) and field not in self.boxes and a.get("type","checkbox")=="checkbox")
                self.boxes[field] = "checked" in a
            elif "checked" in a:
                _check(row and len(a)==len(attrs) and a.get("type")=="checkbox")
                row["checked"] += 1
        if tag == "td" and row:
            _check(row["pieces"] is None)
            row["pieces"], row["field"] = [], field
            if field in _FIELDS:
                _check(len(a)==len(attrs))
        elif tag == "a" and row:
            row["links"].append((a.get("href"), len(a)==len(attrs)))

    def handle_data(self, text):
        if self.pieces is not None:
            self.pieces.append(text)
        if self.rows and self.rows[-1]["pieces"] is not None:
            self.rows[-1]["pieces"].append(text)

    def handle_endtag(self, tag):
        if tag == "title":
            _check(self.pieces is not None)
            self.title, self.pieces = _text(self.pieces), None
        if self.ended or not self.rows:
            return
        row = self.rows[-1]
        if tag == "td":
            _check(row["pieces"] is not None)
            text = _text(row["pieces"])
            row["pieces"] = None
            row["cells"].append(text)
            if row["field"] in _FIELDS:
                key = _FIELDS[row["field"]]
                _check(key not in self.fields and len(text)<=150 and "@" not in text)
                self.fields[key] = text
        if tag == "tr":
            self.rows.pop()
            _check(row["pieces"] is None)
            self.process(row)

    def process(self, row):
        cells = row["cells"]
        if self.expect_date:
            _check(len(cells)==1)
            self.filed, self.expect_date = _date(cells[0]), False
        elif cells == ["FILED"]:
            _check(not self.filed)
            self.expect_date = True
        text = _text(cells)
        if row["checked"] or text.startswith("Report #"):
            _check(not self.summary and len(row["links"])<=1)
            m = re.fullmatch(r"Report #([1-4]) - Due .{1,40} Period: (.+?) - (.+)", text)
            _check(m)
            q = int(m[1])
            _check(q not in self.periods)
            link = None
            if row["links"]:
                link, unique = row["links"][0]
                _check(unique and link and len(link)<=512 and not re.search(r"[\s\\#]",link))
            self.periods[q] = (_date(m[2]), _date(m[3]), link)
            if row["checked"]:
                _check(row["checked"]==1 and self.selected is None and link)
                self.selected = q
        label = cells[0] if cells else ""
        if label == "CONTRIBUTIONS SUMMARY":
            _check(not self.summary and self.selected and len(cells)==3 and
                   cells[1]=="This Period" and re.match(r"^Cumulative\b",cells[2]))
            self.summary = True
        elif label == "EXPENSES SUMMARY":
            _check(self.summary and len(self.lines)==8 and not self.expenses and cells==[label])
            self.expenses = True
        elif self.summary:
            m = re.match(r"^([1-9]|1[0-2])\. ",label)
            if m:
                n = int(m[1])
                _check(n==len(self.lines)+1 and self.expenses==(n>=9))
                if n in _TOTALS:
                    _check(label==_TOTALS[n])
                _check(len(cells)==3 or (len(cells)==4 and cells[1]==""))
                self.lines.append(_cents(cells[-2]))
                self.ytd.append(_cents(cells[-1]))

    def projection(self,url):
        _check(self.ended and self.title and self.filed and self.selected and len(self.fields)==3)
        heading = re.fullmatch(r"(20[0-9]{2}) Contributions & Expenses Report #([1-4])( \(Amended\))?"
                               r"(?: - Secretary of State of Nevada)?",self.title)
        _check(heading)
        year, q, amended = int(heading[1]), int(heading[2]), bool(heading[3])
        _check(self.boxes.get("chkcandidate") and self.boxes.get("chkamended") is amended)
        _check(not any(v for k,v in self.boxes.items() if k not in {"chkcandidate","chkamended"}))
        _check(self.fields["candidate"] and self.fields["office"])
        _district(self.fields["office"],self.fields["district"])
        _check(q == self.selected)
        links = [None] * 4
        identities = set()
        for i,(start,end,href) in self.periods.items():
            _check(start==date(year,i*3-2,1) and end==date(year,i*3,[31,30,30,31][i-1]))
            if i == q:
                _check(end<=self.filed<=date.today())
            if href:
                canonical = urljoin(url,href)
                identifier = _identifier(canonical)
                _check(identifier not in identities)
                identities.add(identifier)
                links[i-1] = canonical
        for money in (self.lines,self.ytd):
            _check(len(money)==12 and sum(money[:7])==money[7] and sum(money[8:11])==money[11])
        _check(self.ytd[7]>=self.lines[7] and self.ytd[11]>=self.lines[11])
        _check(q!=1 or self.lines==self.ytd)
        if _identifier(links[q-1]) != _identifier(url):
            raise QuarterVersionMismatch(links[q-1])
        return dict(**self.fields, year=year, quarter=q, amended=amended, filedOn=self.filed.isoformat(),
                    sourceUrl=url,linesCents=self.lines,cumulativeCents=self.ytd,quarterLinks=links,
                    raisedYtdCents=self.ytd[7],spentYtdCents=self.ytd[11])


def parse_form(raw: bytes, url: str) -> dict:
    """Return only the public quarter fields, or raise a content-free ValueError."""
    try:
        _check(type(raw) is bytes and 0<len(raw)<=8*1024*1024 and b"\0" not in raw)
        _identifier(url)
        html = raw.decode("utf-8-sig")
        _check(re.search(r"</html>\s*$", html, re.I))
        reader = _Reader()
        reader.feed(html)
        reader.close()
        return reader.projection(url)
    except QuarterVersionMismatch:
        raise
    except Exception:
        raise ValueError("invalid_quarter_form") from None
