"""Rebuild the public evidence supplement from reviewed records without copying research notes."""
import argparse
from collections import Counter
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / "data/seed/nevada-records-coverage.json"


def require(ok, reason):
    if not ok:
        raise ValueError("Review " + reason)


def pick(row, keys):
    return {key: row[key] for key in keys.split()}


def source(path, sha):
    data = path.read_bytes()
    require(hashlib.sha256(data).hexdigest() == sha, path.name)
    return json.loads(data)


def token(url):
    require(urlparse(url).hostname == "www.nvsos.gov" and "syn=" in url, "state form link")
    return unquote(unquote(url.split("syn=")[-1]))


def schedules(review, seed):
    finance = review["finance"]
    rows = {r["url"]: r for c in finance["candidates"] for r in c["reports"]}
    require(set(rows) == {r["url"] for r in seed["reports"]} and len(rows) == 70, "filing list")
    flows = {}
    for name in ("gifts", "refunds", "spending"):
        totals = Counter()
        positions = set()
        for entry in finance[name]:
            key = entry["url"], entry["section"], entry["row"], entry["entry"]
            require(key not in positions and entry["candidate"] == rows[key[0]]["candidate"], "transaction identity")
            positions.add(key)
            totals[key[0]] += entry["cents"]
        flows[name] = totals
    index_by_token = {}
    for n, index in enumerate(seed["indexes"]):
        for form in index["forms"]:
            code = token(form)
            require(code not in index_by_token, "duplicate version")
            index_by_token[code] = n
    used = set()
    owners = {}
    result = []
    for report in seed["reports"]:
        url = report["url"]
        r = rows[url]
        require(all(r[k] == v for k, v in report.items()), "report identity")
        require(r["scheduled"] == flows["gifts"][url] + flows["refunds"][url]
                and r["refund"] == flows["refunds"][url] and r["scheduledExpense"] == flows["spending"][url],
                "itemized schedules")
        for total, items, small, line, sub in [
            ("raised", "scheduled", "small", 8, 7), ("spent", "scheduledExpense", "smallExpense", 12, 11)
        ]:
            require(r["lines"][line - 1] == r[total] and r["lines"][sub - 1] == r[small]
                    and r[total] - r[items] in (0, r[small]), "summary reconciliation")
        code = token(url)
        require(code not in used, "duplicate selected form")
        used.add(code)
        if code in index_by_token:
            n = index_by_token[code]
            require(owners.setdefault(n, r["candidate"]) == r["candidate"], "commission index attribution")
        result.append(pick(r, "scheduled scheduledExpense small smallExpense"))
    require(len(set(owners.values())) == len(owners) == 11, "commission index coverage")
    versions = [dict(candidate=owners[n], excluded=[i for i, url in enumerate(idx["forms"]) if token(url) not in used])
                for n, idx in enumerate(seed["indexes"])]
    require(sum(len(v["excluded"]) for v in versions) == 5, "superseded versions")
    return result, versions


def proceedings(root, agenda):
    # Match first readings to later actions separately. A file on the
    # earlier agenda must never inherit a later motion or tally.
    rows = source(root / "washoe-2026/audit18/november.json",
                  "77a4ff7db5e86d8c427efce41bf0d7f63297a60c135dd40b1f0ebdc475491bfb")
    files = {(m["date"], i["file"]): i for m in rows for i in m["items"]}
    meetings = {m["date"]: m for m in rows}
    links = {
        "TMP-12286": ("Invocation", "", "", ""),
        "TMP-12760": ("First reading on leave for board members seeking a commission seat. The agenda proposed January 12, 2027 for the next hearing.", "", "", ""),
        "TMP-12777": ("Axon amendment pulled on December 8 and heard as item 9 on December 15.", "", "", "TMP-12777"),
        "TMP-12371": ("Invocation", "26-0795", "", ""),
        "TMP-12289": ("Truckee Meadows Fire & Rescue update", "26-0796", "", ""),
        "TMP-12666": ("First reading on school permits. The agenda proposed December 8. The minutes put the second reading on December 15.", "26-0811", "1965", "TMP-12753"),
        "TMP-12683": ("First reading on approval of food and entertainment expenses.", "26-0812", "1966", "TMP-12793"),
        "TMP-12557": ("First reading on Stadium Authority meetings.", "26-0813", "1967", "TMP-12558"),
        "TMP-12606": ("The minutes heading mentions labor negotiations. The deputy district attorney described an attorney-client meeting after adjournment.", "26-0785", "", ""),
    }
    result = []
    for entry in agenda:
        if entry["event"]:
            continue
        day, code = entry["day"], entry["file"]
        subject, ref, bill, next_file = links.pop(code)
        minutes = meetings[day]
        file = files[(day, code)]
        require(file["url"] == entry["url"] and file["item"].rstrip(".") == entry["item"], "earlier item")
        if ref:
            passage = " ".join(minutes["text"].split()).split(ref + " AGENDA ITEM " + entry["item"] + " ")
            require(len(passage) == 2 and minutes["published"], "written action reference")
            section = re.split(r"26-\d{4} AGENDA ITEM", passage[1], maxsplit=1)[0]
            if bill:
                require("Bill No. " + bill + " was introduced" in section and "first reading" in file["title"], "bill")
                if bill == "1965":
                    require("December 15" in section and "December 8" in file["title"], "revised hearing date")
            if code == "TMP-12606":
                require("labor negotiations" in section and "attorney-client meeting" in section, "closed session")
        event = ""
        if next_file:
            later = [row for row in agenda if row["day"] > day and row["file"] == next_file and row["event"]]
            require(len(later) == 1, "later action")
            later_title = files[(later[0]["day"], next_file)]["title"]
            terms = {"1965": "school", "1966": "food and entertainment", "1967": "Stadium Authority", "": "Axon"}
            require(all(terms[bill] in t for t in (file["title"], later_title)) and
                    (not bill or "second reading" in later_title.lower()), "later subject")
            event = later[0]["event"]
        result.append(dict(day=day, file=code, subject=subject, reference=ref, bill=bill, later=event))
    require(not links and len(result) == 9, "unpaired agenda files")
    return result


def profiles(candidates):
    inventory = json.loads((ROOT / "data/generated/nevada-financial-coverage.json").read_bytes())
    rows = inventory["entityInventory"]["records"]
    result = []
    for candidate in candidates:
        title = candidate["office"]
        office = "County " + title.replace("Commission District", "Commissioner, District")
        if title == "School Board District F":
            office = "Washoe County School Board, District F At-Large"
        matches = [x for x in rows if x["entityType"] == "candidate" and x["electionYear"] == 2026
                   and x["jurisdiction"] in ("Washoe County", "Washoe County, Nevada")
                   and x["name"] == x["ballotName"] == candidate["roster"] and x["office"] == office]
        require(len(matches) == 1, "exact Washoe ballot identity")
        result.append(dict(pick(matches[0], "id office ballotName"), candidate=candidate["name"]))
    require(len({r["id"] for r in result}) == len(result) == 21, "candidate profile links")
    return result


def project(root):
    review = source(root / "washoe-2026/review/review.json",
                    "64c9ad1dfc75e54e081d6bb799d497505d8d931f5107c6baa2421f6ba89d89ae")
    seed = source(ROOT / "data/seed/nevada-records-dec-2026.json",
                  "e2395c7592878580d63c9accc0648e4d0ba14d70396c8e01b641c52520b91604")
    finance, versions = schedules(review, seed)
    meetings = []
    for m in review["county"]["meetings"]:
        if m["status"] in ("Test", "Canceled"):
            continue
        require(m["status"] in ("Published", "No documents", "Minutes pending") and
                bool(m["published"]) == (m["status"] == "Published"), "calendar status")
        require(((not m["detail"] and m["status"] == "No documents") or m["detail"].startswith("https://washoe-nv.legistar.com/MeetingDetail.aspx?ID=" + m["id"] + "&"))
                and m["count"] == sum(m["votes"].values()), "calendar reference")
        meetings.append(dict(pick(m, "date status detail published recording agenda"),
                             statements=m["count"] if m["published"] else None))
    require(len({m["date"] for m in meetings}) == len(meetings) == 30 and
            sum(m["statements"] or 0 for m in meetings) == 263, "minutes coverage")
    votes = []
    for vote in review["recordedVotes"]:
        event = vote["event"]
        minutes = [m for m in review["recordedMinutes"] if m["event"] == event]
        require(sum(v["event"] == event and v["day"] == vote["day"] for v in seed["votes"]) == 1
                and vote["panel"] == "https://washoe-nv.granicus.com/MetaViewer.php?meta_id=" + event,
                "recording identity")
        require([m["reference"] for m in minutes] == vote["references"] and
                all(m["tally"] == vote["minutesTally"] and m["opposed"] == vote["namedOpposition"]
                    and all(m[k] == vote[k] for k in ("day", "minutes", "mover", "seconder", "recording"))
                    for m in minutes), "minutes attribution")
        votes.append(dict(pick(vote, "day event panel references"), absent=minutes[0]["absent"] if minutes else ""))
    require(sum(len(v["references"]) for v in votes) == 15, "November statements")
    agenda = [pick(a, "day event file item url status") for a in review["recordedAgenda"]]
    require(len(agenda) == 89 and sum(bool(a["event"]) for a in agenda) == 80 and
            all(not a["event"] or sum(a["event"] == v["event"] and a["day"] == v["day"] for v in votes) == 1
                for a in agenda), "agenda linkage")
    return dict(asOf=review["asOf"], schedules=finance, versions=versions, meetings=meetings, votes=votes, agenda=agenda,
                profiles=profiles(review["finance"]["candidates"]), proceedings=proceedings(root, agenda))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review-root", type=Path, default=ROOT / ".local")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    supplement = project(args.review_root)
    data = (json.dumps(supplement, indent=2, ensure_ascii=False) + "\n").encode()
    if args.check:
        require(TARGET.read_bytes() == data, "public coverage projection")
    else:
        TARGET.write_bytes(data)
    print({k: len(v) for k, v in supplement.items() if isinstance(v, list)})
