"""One verified release at a time. No I/O, source IDs in results, or identity merges.

A state adapter supplies current reports, in-period signed cash entries in
cents, and public name fields. Candidate and committee keys must be namespaced.
Placeholders and corrections stay visible as counts outside positive receipts.
"""
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date
import re


def require(value):
    if not value:
        raise ValueError("invalid_funding_evidence")


def spelling(value):
    return " ".join(value.upper().split())


def displayable(name):
    return (bool(name) and len(name) <= 240 and
            not re.search(r'[\x00-\x1f<>@]|://|www\.|(?:\d[\s.()+-]*){7}|'
                          r'\bP\.?\s*O\.?\s+BOX\s+\d|\b\d{1,6}\s+\w+\s+(?:STREET|ROAD|AVENUE|BLVD|DRIVE)\b',
                          name, re.I))


def identifiable(label):
    return (displayable(label) and bool(re.search(r"[A-Z]", label)) and
            not re.search(r'\b(?:ANONYMOUS|UNKNOWN|UNITEMIZED|NOT PROVIDED|NOT REPORTED|'
                          r'VARIOUS|MULTIPLE DONORS|MEMBER CONTRIBUTIONS|TOTAL CONTRIBUTIONS|'
                          r'UNDER \$[0-9]+)\b|^(?:NONE|N/?A|MISC\.?|OTHER|CASH|NO NAME)$', label))


@dataclass(frozen=True)
class Recipient:
    label: str
    kind: str
    office: str = ""
    jurisdiction: str = ""
    conflict: bool = False
    # The collection authority and unspecified values are not local jurisdictions.
    local: bool = False


@dataclass(frozen=True)
class Edition:
    recipient: object
    period: int
    filed: str
    amended: bool
    # Index into the independently verified form list, only on a strict match.
    form: int | None = None


@dataclass(frozen=True)
class Name:
    label: str
    entity_field: bool


class FundingPaths:
    def __init__(self, recipients, reports):
        self.recipients = recipients
        self.reports = reports
        seen = set()
        for report in reports.values():
            pair = (report.recipient, report.period)
            require(pair not in seen and report.recipient in recipients)
            seen.add(pair)
            who = recipients[report.recipient]
            require(who.kind in ("candidate", "group") and displayable(who.label))
            require(not who.local or (who.kind == "candidate" and who.jurisdiction))
            date.fromisoformat(report.filed)
        self.cash = Counter()
        self.edges = defaultdict(lambda: defaultdict(list))

    def add(self, report_key, contact, received, cents):
        require(report_key in self.reports and contact and type(cents) is int)
        date.fromisoformat(received)
        self.cash["rows"] += 1
        if cents <= 0:
            self.cash["negative" if cents else "zero"] += 1
            self.cash["adjustmentCents"] += cents
            return
        self.cash["positive"] += 1
        self.cash["grossCents"] += cents
        self.edges[contact][report_key].append((received, cents))

    def summarize(self, names, registrations=()):
        """One card per source key. Shared spelling is only a queue for checking."""
        labels = defaultdict(set)
        valid = {}
        metrics = Counter(self.cash)
        reviewed = {spelling(x) for x in registrations}
        for key, parts in self.edges.items():
            name = names[key]
            label = spelling(name.label)
            if not identifiable(label):
                metrics["heldNames"] += 1
                metrics["heldRows"] += sum(map(len, parts.values()))
                continue
            labels[(label, name.entity_field)].add(key)
            valid[key] = (label, name.entity_field)
        metrics["named"] = len(valid)
        metrics["splitLabels"] = sum(len(keys) > 1 for keys in labels.values())
        cards = []
        for key, (label, entity_field) in valid.items():
            parts = self.edges[key]
            destinations = {self.reports[r].recipient for r in parts}
            candidates = {k for k in destinations if self.recipients[k].kind == "candidate"}
            scopes = {self.recipients[k].jurisdiction for k in candidates
                      if self.recipients[k].local and not self.recipients[k].conflict}
            count = len(labels[(label, entity_field)])
            llc = bool(entity_field and re.search(r'(?:^|[\s,])L\.?\s*L\.?\s*C\.?$', label))
            repeat = len(destinations) > 1
            registry = entity_field and label in reviewed
            if not (repeat or registry or (llc and count > 1)):
                continue
            metrics["repeat"] += repeat
            metrics["campaigns"] += len(candidates) > 1
            metrics["cross"] += len(scopes) > 1
            metrics["llcRepeat"] += llc and repeat
            metrics["llcCampaigns"] += llc and len(candidates) > 1
            metrics["llcCross"] += llc and len(scopes) > 1
            metrics["registry"] += registry
            history = []
            for rid, gifts in parts.items():
                report = self.reports[rid]
                who = self.recipients[report.recipient]
                history.append(dict(recipient=who.label, kind=who.kind, office=who.office,
                                    scope=who.jurisdiction, conflict=who.conflict, period=report.period,
                                    filed=report.filed, amended=report.amended, form=report.form,
                                    gifts=sorted(gifts)))
            history.sort(key=lambda h: (h["gifts"][0], h["recipient"], h["filed"]))
            total = sum(v for entries in parts.values() for _, v in entries)
            require(0 < total <= 2**53 - 1)
            cards.append(dict(label=label, llc=llc, registry=registry, spellings=count,
                              campaigns=len(candidates), groups=len(destinations)-len(candidates),
                              scopes=sorted(scopes), total=total, history=history))
        cards.sort(key=lambda c: (not c["registry"], len(c["scopes"]) < 2,
                                  c["campaigns"] < 2, -c["total"], c["label"]))
        metrics["splitLLC"] = len({c["label"] for c in cards if c["llc"] and c["spellings"] > 1})
        require(metrics["rows"] == metrics["positive"] + metrics["negative"] + metrics["zero"])
        return {"metrics": dict(metrics), "cards": cards}
