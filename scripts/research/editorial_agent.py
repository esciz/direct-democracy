"""Private discussion drafts. Only fixed language can cross from evidence to copy."""

import re
from collections import Counter
from datetime import date
from urllib.parse import parse_qsl, urlsplit

from evidence import public_endpoint
from model import QUESTIONS
from planner import CARSON, SEED, fingerprint, read

# A mention establishes a topic, never an outcome. Keep model follow-ups separate
# from the resident question so a suggested investigation cannot become a claim.
TOPICS = (
    (r"data cent(?:er|re)s?", "Data centers",
     "Cooling and electricity demand can affect shared infrastructure.",
     "What information about utility use, jobs and local costs should residents have before a decision?", "DL"),
    (r"(?:affordable|workforce) housing", "Housing affordability",
     "Eligibility rules and the length of affordability commitments affect who can benefit.",
     "How should the community weigh the number of homes against how long rents stay affordable?", "AL"),
    (r"water (?:supply|rights|rates|use|conservation)", "Water policy",
     "Changes in demand, available supply and rates can affect households differently.",
     "How should local officials balance reliable service, conservation and household costs?", "AL"),
    (r"(?:road|street|pavement) (?:repair|maintenance|resurfacing|improvement)s?", "Street maintenance",
     "Street work can affect travel, safety and access to local businesses.",
     "How should safety, road conditions and neighborhood access shape the order of repairs?", "ADL"),
    (r"(?:purchase orders?|invoices?|payments? to)", "Public payments",
     "An invoice requests payment. A payment register can show whether money went out.",
     "Which details would help residents compare approved amounts with payments and credits?", "EF"),
    (r"(?:contracts?|not[ -]to[ -]exceed)", "Contract terms",
     "A spending limit can differ from the final amount paid. Check the signed terms and any amendments.",
     "What should a public contract disclose about costs, performance and changes to its terms?", "DE"),
    (r"grants? (?:award|agreement|application|funding)s?", "Grant funding",
     "An application, an award and a transfer of funds are separate steps.",
     "What results should residents be able to track over the life of a grant?", "GL"),
    (r"(?:zoning|rezoning|land use|conditional use permit)s?", "Land use",
     "A land use decision can affect nearby residents, housing options and public services.",
     "Which local impacts and alternatives should officials compare before changing permitted uses?", "AL"),
    (r"consent (?:agenda|calendar)", "Consent agenda",
     "A consent agenda groups items for a single vote. The minutes can show which items received separate consideration.",
     "What should trigger a separate public discussion of an item on the consent agenda?", "BA"),
    (r"(?:roll call vote|recorded vote|motion (?:passed|failed|carried))s?", "Voting records",
     "The motion states what was put to a vote. The roll call can show each member’s position.",
     "What should meeting minutes include so residents can follow changes to a motion?", "AL"),
)


def citation(source, ref):
    """Use the public record identifier, never a supplied title or excerpt."""
    sha, url, locator = (ref.get(k) for k in ("sha256", "url", "locator"))
    if not (isinstance(sha, str) and re.fullmatch("[0-9a-f]{64}", sha)
            and isinstance(locator, str) and re.fullmatch(r"PDF page [1-9]\d?|Web page match", locator)
            and isinstance(url, str) and url.startswith("https://")):
        return False
    allowed = set(source.get("allowedHosts", []))
    for field in ("sourceUrl", "website", "meetingIndexUrl", "minutesArchiveUrl",
                  "agendaArchiveUrl", "packetArchiveUrl"):
        if source.get(field):
            allowed.add(urlsplit(source[field]).hostname)
    if source["id"] == CARSON:
        allowed.add("carsoncity.granicus.com")
    try:
        public_endpoint(url, allowed)
        parts = urlsplit(url)
        # Avoid filenames with personal names, private parameters, and fragments.
        if (parts.fragment or not re.fullmatch(r"[a-zA-Z0-9_./-]*", parts.path)
                or ".." in parts.path or "%" in parts.query):
            return False
        if any(part.lower() not in {
                "agenda", "agendas", "packet", "packets", "minutes", "meeting", "meetings",
                "pdf", "download", "document", "documents", "documentcenter", "view", "file",
                "granicus", "legistar", "aspx", "php", "ashx", "viewpublisher",
                "government", "city", "commission", "county", "board", "supervisors", "media",
                "mediaplayer", "generated", "agendaonline", "calendar", "attachment", "api",
                "meta", "event", "events", "viewer", "meetingdetail", "item", "public",
                } for part in re.findall(r"[a-zA-Z]+", parts.path)
                if not re.fullmatch("[a-fA-F]+", part)):
            return False
        for key, value in parse_qsl(parts.query, keep_blank_values=True, strict_parsing=True, max_num_fields=10):
            if not (re.fullmatch(r"(?i)(?:(?:clip_|view_|file_|event_)?id|guid|m|g|type|options|n|a)", key)
                    and re.fullmatch(r"[a-fA-F0-9-]{1,64}|[A-Z]{1,3}|", value)):
                return False
    except ValueError:
        return False
    return True


def compose(row, source):
    for ref in row["sources"][:8]:
        if not isinstance(ref, dict) or not citation(source, ref):
            continue
        text = ref.get("text")
        if not isinstance(text, str) or not 14 <= len(text) <= 390:
            continue
        for pattern, topic, explanation, question, codes in TOPICS:
            if not re.search(r"\b(?:" + pattern + r")\b", text, re.I):
                continue
            suggested = row.get("question")
            valid = [QUESTIONS[code] for code in codes]
            chosen = suggested in valid
            return {
                "provider": source["id"],
                "title": source["jurisdiction"] + " / " + topic,
                "brief": "A topic to check in this record is " + topic.lower() + ". " + explanation,
                "question": question,
                "followup": suggested if chosen else valid[0],
                "questionSource": "model" if chosen else "template",
                "reviewRequired": True,
                "url": ref["url"], "locator": ref["locator"], "sha256": ref["sha256"],
            }


def draft(research, audit):
    """Use the verification day's clock. An earlier batch is never a new draft."""
    rows = research.get("results") if isinstance(research, dict) else None
    def hold(reason):
        count = len(rows) if isinstance(rows, list) else 0
        return dict(status="held", drafts=[], held=count, reasons={reason: count})

    if not isinstance(rows, list) or not isinstance(audit, dict):
        return hold("missing_snapshot")
    release, day = audit.get("release"), audit.get("day")
    if (not isinstance(release, str) or not re.fullmatch("[0-9a-f]{64}", release)
            or research.get("release") != release or research.get("day") != day
            or not isinstance(day, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day)):
        return hold("stale_snapshot")
    try:
        date.fromisoformat(day)
    except ValueError:
        return hold("stale_snapshot")
    providers = audit.get("providers")
    if audit.get("held") != [] or not isinstance(providers, dict):
        return hold("verification_incomplete")
    catalog = {s["id"]: s for s in read(SEED / "public-meeting-sources.json")
               if s.get("active", True) and s.get("providerGroup") in ("city", "county", "state")}
    reasons, seen, drafts = Counter(), set(), []
    for row in rows:
        if (not isinstance(row, dict) or row.get("reviewed") != day
                or row.get("kind") not in ("meeting", "minutes")
                or row.get("outcome") != "source comparison" or row.get("gaps") != []
                or row.get("same") is not False or not isinstance(row.get("provider"), str)):
            reasons["unavailable_or_unchanged"] += 1
            continue
        key = row["provider"]
        provider = providers.get(key)
        if key not in catalog or not isinstance(provider, dict) or provider.get("blocking") is not False:
            reasons["provider_unavailable"] += 1
            continue
        refs = row.get("sources")
        if not isinstance(refs, list) or not refs or fingerprint([refs, []]) != row.get("content"):
            reasons["evidence_mismatch"] += 1
            continue
        item = compose(row, catalog[key])
        if not item:
            reasons["no_citable_topic"] += 1
        elif item["sha256"] in seen:
            reasons["duplicate_document"] += 1
        else:
            drafts.append(item)
            seen.add(item["sha256"])
    return dict(status="drafts" if drafts else "held" if rows else "empty",
                drafts=drafts, held=sum(reasons.values()), reasons=dict(reasons))
