"""Project the six quarterly Nevada schedules to duplicate-preserving transaction events.

Only the official quarter_form fields plus category, date and signed cents may
leave this parser. No names, descriptions or addresses from schedule cells.
"""
from collections import Counter
from datetime import date
from html.parser import HTMLParser
import re

if __package__:
    from .quarter_form import parse_form
else:
    from quarter_form import parse_form


# Same six grids as filing_audit.py. Indexes are zero-based. The last integer
# is the one-based summary line. Optional small receipts and expenses are
# checked separately because a filer may itemize them or only report a total.
_GRIDS = {
    "Contributions": (6, 1, 2, "DATE OF CONTRIBUTION", "AMOUNT OF CONTRIBUTION",
                      "Monetary Contribution", 1),
    "Commitments": (3, 1, 2, "DATE OF COMMITMENT", "AMOUNT OF COMMITMENT",
                    "Written Commitment", 4),
    "InKindContributions": (7, 1, 3, "DATE OF IN KIND CONTRIBUTION", "VALUE OR COST OF IN KIND CONTRIBUTION",
                            "In Kind Contribution", 5),
    "InKindCommitments": (3, 1, 2, "DATE OF IN KIND WRITTEN COMMITMENT", "VALUE OF IN KIND WRITTEN COMMITMENT",
                          "In Kind Written Commitment", 6),
    "Expenses": (4, 2, 3, "DATE OF EXPENSE", "AMOUNT OF EXPENSE", "Monetary Expense", 9),
    "InKindExpenses": (4, 2, 3, "DATE OF IN KIND EXPENSE", "VALUE OR COST OF IN KIND EXPENSE",
                       "In Kind Expense", 10),
}


def _require(ok):
    if not ok:
        raise ValueError("invalid_schedule")


def _day(value, year, quarter):
    m = re.fullmatch(r"([0-9]{1,2})/([0-9]{1,2})/(20[0-9]{2})", value)
    _require(m)
    stamp = date(int(m[3]), int(m[1]), int(m[2]))
    _require(stamp.year == year and (stamp.month - 1) // 3 + 1 == quarter)
    return stamp.isoformat()


def _cents(value):
    m = re.fullmatch(r"(-?)\$ ?(-?)((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\.[0-9]{2})", value)
    _require(m and not (m[1] and m[2]) and len(value) <= 26)
    amount = int(m[3].replace(",", "").replace(".", ""))
    _require(amount < 2**53)
    return -amount if m[1] or m[2] else amount


class _Table:
    def __init__(self, width, keep):
        self.width = width
        self.keep = keep
        self.count = 0
        self.row = self.cell = None
        self.values = []

    def start_row(self, cls, inner):
        _require(self.row is None and self.cell is None)
        if not inner:
            _require(cls == ("CUserData" if self.count else "CHeader"))
        self.row = []

    def start_cell(self):
        _require(self.row is not None and self.cell is None and len(self.row) < self.width)
        self.cell = []
        self.nested = None

    def append(self, data):
        if not data.strip():
            return
        _require(self.cell is not None and self.nested is None)
        if len(self.row) in self.keep:
            _require(len(data) <= 150 and len(self.cell) < 12)
            self.cell.append(data)
        elif not self.cell:
            # Preserve only whether this padding cell was empty.
            self.cell.append("*")

    def end_cell(self):
        _require(self.cell is not None)
        value = " ".join(" ".join(self.cell).split())
        self.row.append(self.nested if self.nested is not None else [value])
        self.cell = None

    def end_row(self):
        _require(self.cell is None and self.row is not None and len(self.row) == self.width)
        self.count += 1
        row, self.row = self.row, None
        return row


class _Schedules(HTMLParser):
    """One display row may have parallel nested tables for dates and amounts."""
    def __init__(self, form):
        super().__init__()
        self.form = form
        self.stack = []
        self.seen = set()
        self.events = []
        self.totals = Counter()

    def handle_starttag(self, tag, attrs):
        if tag not in ("table", "tr", "td"):
            if self.stack:
                _require(tag not in ("th", "script", "style", "iframe", "object", "input", "template"))
            return
        a = dict(attrs)
        if tag == "table":
            identifier = a.get("id") or ""
            _require(sum(k == "id" for k,_ in attrs) <= 1)
            if not self.stack and "_dg" not in identifier.lower():
                return
            if not self.stack:
                match = re.fullmatch(r"(?:ctl[0-9]+|view)_mobj(\w+)_dg(\w+)", identifier)
                _require(match and match[1] in _GRIDS and match[1] not in self.seen
                         and match[2] == match[1].removeprefix("InKind"))
                self.seen.add(match[1])
                self.grid = _GRIDS[match[1]]
                width, di, ai = self.grid[:3]
                self.stack.append(_Table(width, {di, ai}))
            else:
                outer = self.stack[-1]
                _require(len(self.stack) == 1 and "_dg" not in identifier.lower() and outer.count
                         and outer.cell == [] and outer.nested is None)
                self.stack.append(_Table(1, {0} if len(outer.row) in outer.keep else set()))
            return
        if not self.stack:
            return
        if tag == "tr":
            _require(sum(k == "class" for k,_ in attrs) <= 1)
            self.stack[-1].start_row(a.get("class"), len(self.stack) > 1)
        else:
            _require(all(v == "1" for k,v in attrs if k in ("rowspan", "colspan")))
            self.stack[-1].start_cell()

    def handle_data(self, data):
        if self.stack:
            self.stack[-1].append(data)

    def handle_endtag(self, tag):
        if not self.stack:
            return
        table = self.stack[-1]
        if tag == "td":
            table.end_cell()
        elif tag == "tr":
            row = table.end_row()
            if len(self.stack) == 2:
                table.values.append(row[0][0])
            else:
                self.process(row, table.count == 1)
        elif tag == "table":
            _require(table.row is None and table.cell is None)
            self.stack.pop()
            if self.stack:
                _require(table.values and (not table.keep or all(table.values)))
                self.stack[-1].nested = table.values
            else:
                _require(table.count >= 2)  # even a zero schedule has padding rows

    def process(self, row, header):
        _, di, ai, date_header, amount_header, kind, line = self.grid
        if header:
            _require(row[di] == [date_header] and row[ai] == [amount_header])
            return
        if all(cell == [""] for cell in row):
            return
        _require(len(row[di]) == len(row[ai]) > 0)
        for stamp, value in zip(row[di], row[ai], strict=True):
            issued = _day(stamp, self.form["year"], self.form["quarter"])
            amount = _cents(value)
            self.events.append([kind, issued, amount])
            self.totals[line] += amount

    def checked_events(self):
        _require(not self.stack and self.seen == _GRIDS.keys())
        lines = self.form["linesCents"]
        # No loan attribution can be inferred from the projected fields alone.
        # The combined monetary column includes the two loan lines.
        for *_, line in _GRIDS.values():
            main = sum(lines[:3]) if line == 1 else lines[line-1]
            small = lines[6] if line == 1 else lines[10] if line == 9 else 0
            _require(self.totals[line] in (main, main + small))
        return sorted(self.events)


def parse_schedules(raw: bytes, url: str) -> dict:
    """Validate identity first, preserving the original version-mismatch error."""
    form = parse_form(raw, url)
    try:
        parser = _Schedules(form)
        parser.feed(raw.decode("utf-8-sig"))
        parser.close()
        return dict(form=form, events=parser.checked_events())
    except Exception:
        raise ValueError("invalid_schedule") from None
