"""Annual spending by published function/department. Never copy vendor or memo fields."""
from collections import Counter, defaultdict
import csv
from datetime import date
from decimal import Decimal


def totals(source, path, latest):
    county = source == "washoe"
    # Posting dates determine the comparison window. Some county account
    # years include adjustments booked outside July–June.
    through = date.fromisoformat(latest)
    end_year = through.year if through.month >= 7 else through.year - 1
    months, items = defaultdict(set), defaultdict(lambda: defaultdict(Counter))
    lines, no_clearance = Counter(), 0
    start, stop = f"{end_year - 2}-07-01", f"{end_year}-07-01"
    with path.open(encoding="utf-8-sig", newline="") as fp:
        rows = csv.reader(fp, strict=True)
        cols = {name.strip(): i for i, name in enumerate(next(rows))}
        for row in rows:
            stamp = row[cols["Posting Date" if county else "date"]][:10]
            if not start <= stamp < stop:
                continue
            when = date.fromisoformat(stamp)
            year = when.year + (when.month >= 7)
            if county:
                if row[cols["Acct Grp"]] != "Expenses":
                    continue
            elif (row[cols["entity"]] != "City" or row[cols["accounttype"]] != "Expense"
                  or row[cols["invoicestatus"]] != "Paid"):
                continue
            amount = Decimal(row[cols["Payment Budget" if county else "actual"]]) * 100
            if not amount.is_finite() or amount != int(amount):
                raise ValueError("invalid checkbook amount")
            cents = int(amount)  # both public columns are signed, including credits
            if not county:
                entry = row[cols["entrytype"]]
                if entry not in ("D", "C") or (entry == "C" and cents > 0) or (entry == "D" and cents < 0):
                    raise ValueError("unexpected city credit sign")
            elif year == end_year and not (row[cols["Clearing Date"]].strip() and row[cols["Clearing Doc"]].strip()):
                no_clearance += cents
            group = row[cols["Department" if county else "segment2"]].strip() or "Unclassified"
            detail = row[cols["Commitment Item Text" if county else "object"]].strip() or "Unclassified"
            if max(len(group), len(detail)) > 100:
                raise ValueError("unexpected department or account label")
            items[year][group][detail] += cents
            months[year].add(when.month)
            lines[year] += 1
    if len(months[end_year]) != 12 or not 1 <= len(items[end_year]) <= 150:
        raise ValueError("incomplete spending period")
    compare = len(months[end_year - 1]) == 12
    entries = []
    for name, components in items[end_year].items():
        detail = min(components, key=lambda k: (-components[k], k))
        prior = items[end_year - 1].get(name)
        entries.append(dict(name=name, cents=sum(components.values()), item=detail, itemCents=components[detail],
                            prior=sum(prior.values()) if compare and prior else None))
    entries.sort(key=lambda x: (-x["cents"], x["name"]))
    return dict(year=end_year, rows=lines[end_year], cents=sum(x["cents"] for x in entries),
                noClearance=no_clearance if county else None, groups=entries)
