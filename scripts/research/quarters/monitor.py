"""Read-only Nevada public source monitor. Only aggregate counters go to stdout."""
from collections import Counter
from datetime import date, datetime, timedelta
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import campaign_directory as directory
import comparisons as comp
from campaign_directory import identifier as ID, require
from quarter_form import parse_form, QuarterVersionMismatch

PACIFIC = ZoneInfo("America/Los_Angeles")
LIMIT = 3
BALLOTS = {
    "https://washoecounty.gov/voters/results/datafiles/WASHOE2026PRIMARYSummaryFINAL.pdf":
        "a6086d3fec8706f51f6e16c1ac1761688b215739517cec3197aa9f4a12c866b9",
    "https://washoecounty.gov/voters/files/Washoe%20County%202026%20General%20Election%20Contests.xlsx":
        "5604642ba869b95e029c937930373b691ff73fa74cf76df34079a4cc8e38ad18",
}


def sha(payload):
    return hashlib.sha256(payload).hexdigest()


def encoded(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def ballot_check(url, pin):
    # Compare the exact county publication reviewed at onboarding. A change
    # prompts review and never updates a candidate's office automatically.
    require(url in BALLOTS and BALLOTS[url] == pin, "unregistered_source")
    try:
        p = subprocess.run(["curl", "-q", "--fail", "--silent", "--connect-timeout", "6",
            "--max-time", "25", "--max-filesize", "10000000", "--proto", "=https",
            "--write-out", "\n%{http_code}", url], stdin=subprocess.DEVNULL,
            capture_output=True, timeout=28, check=True)
        raw, code = p.stdout.rsplit(b"\n", 1)
        if code != b"200" or not raw.startswith(b"%PDF-" if url.endswith(".pdf") else b"PK\x03\x04"):
            return {"status":"unavailable"}
        digest = sha(raw)
        return {"status":"unchanged" if digest == pin else "changed", "digest":digest}
    except (OSError, ValueError, subprocess.SubprocessError):
        return {"status":"unavailable"}


def replay(seed):
    """Keep reviewed arithmetic, source dates and candidacy evidence independent."""
    require(seed["version"] == 1, "schema")
    base = seed["baseline"]
    years = {f["year"] for f in base}
    require(len(years) == 1, "scope_year")
    cases = comp.resolve(seed, {"reports":base, "year":years.pop()})
    gaps = comp.keyed(cases, "anchor")
    forms = comp.keyed(seed["forms"], "sourceUrl")
    periods = {(f["candidate"], f["office"], f["quarter"]): f for f in base}
    require(len(periods)==len(base), "period_collision")
    checks = Counter()
    exceptions = []
    for row in base:
        comp.check_money(row["linesCents"])
        expected = [row["linesCents"][i] for i in (7,11)]
        key = ID(row["sourceUrl"])
        if key in gaps:
            case = gaps[key]
            require("prior" in case, "missing_history")
            prev = forms[ID(case["prior"]["url"])]
            before = [prev["cumulativeCents"][i] for i in (7,11)]
        elif row["quarter"] == 1:
            before = [0,0]
        else:
            before = periods[row["candidate"],row["office"],row["quarter"]-1]["ytd"]
        diff = comp.subtract(comp.subtract(row["ytd"], before), expected)
        if any(diff):
            checks["difference"] += 1
            exceptions.append(dict(url=row["sourceUrl"], delta=diff,
                status=gaps.get(key,{}).get("status","difference"), action="flag_only"))
        else:
            checks["agreement"] += 1
    open_forms = {k:f for k,f in forms.items() if f["office"]=="Office Not Specified"
                  and ID(f["quarterLinks"][f["quarter"]-1])==k}
    offices, seen, profiles = [], set(), set()
    for item in seed["offices"]:
        require(item["profile"] not in profiles and
                item["source"].split("#")[0] in BALLOTS, "bad_profile")
        profiles.add(item["profile"])
        if item["disclosure"]: ID(item["disclosure"])
        for url in item["urls"]:
            key = ID(url)
            f = open_forms[key]
            require(key not in seen and item["candidate"] == f["candidate"], "profile_link")
            seen.add(key)
            chain = [forms[ID(link)] for link in f["quarterLinks"] if link]
            require([x["quarter"] for x in chain] == list(range(1,len(chain)+1)) and
                    all(not any(comp.differences(b,a)) for a,b in zip(chain,chain[1:])), "unlinked_form")
            other = {x["office"] for x in chain if x["office"] != f["office"]}
            require(other <= {item["office"]}, "office_conflict")
            offices.append(dict(candidate=f["candidate"], url=url, asFiled=f["office"],
                district=f["district"], corroboratedCandidacy=item["office"],
                namedQuarter=bool(other), profile=item["profile"], disclosure=item["disclosure"],
                countySource=item["source"], locator=item["locator"], includeInRace=False))
    require(seen==set(open_forms), "incomplete_office_review")
    return dict(checkedOn=seed["checkedOn"], arithmetic=dict(checks), exceptions=exceptions,
                offices=offices, cases=cases)


def delta(old, new, field="sourceUrl"):
    def fields(row):
        return {k:v for k,v in row.items() if k!=field}
    before, now = comp.keyed(old, field), comp.keyed(new, field)
    result=[]
    for k in sorted(before.keys() | now.keys()):
        if k not in now:
            result.append(dict(reason="removed", row=before[k]))
        elif k not in before:
            result.append(dict(reason="added", row=now[k]))
        elif fields(before[k]) != fields(now[k]):
            result.append(dict(reason="changed", row=now[k], previous=before[k]))
    return result


def scan(seed, prior):
    old = prior["inventory"] if prior else seed["inventory"]
    disclosures = prior["disclosures"] if prior else seed["disclosures"]
    retained = dict(inventory=old, disclosures=disclosures,
                    asOf=prior["inventoryAsOf"] if prior else seed["checkedOn"])
    live_disclosures=[]
    try:
        current = directory.discover(live_disclosures)
        require(len(current) <= 3500 and 0 < len(live_disclosures) <= 1000, "directory_size")
        changes = delta(old,current)
        other = delta(disclosures,live_disclosures,"url")
        against_seed = delta(seed["inventory"],current)
        disclosure_diff = delta(seed["disclosures"],live_disclosures,"url")
        require({r["year"] for r in current}=={r["year"] for r in seed["inventory"]},"edition")
        if any(x["reason"]=="removed" for x in changes+other+against_seed+disclosure_diff):
            return dict(**retained, status="coverage_loss", updates=changes, disclosureUpdates=other)
        status = "review" if changes or other or against_seed or disclosure_diff else "unchanged"
        return dict(inventory=current, disclosures=live_disclosures, asOf=None, status=status,
                    updates=changes, disclosureUpdates=other)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        return dict(**retained,status="unavailable",updates=[],disclosureUpdates=[])


def queue(seed, snapshot, previous, day):
    history = {k:dict(v) for k,v in previous.items()}
    def track(row, reason, rank):
        # Version identity includes metadata and preserves literal plus signs.
        identity = dict(row, sourceUrl=ID(row["sourceUrl"]))
        k = sha(encoded([reason,identity]))
        if k not in history:
            history[k] = dict(row=row, reason=reason, rank=rank, first=day, due=day)
    for change in snapshot["updates"]:
        row=change["row"]
        track(row,change["reason"],0 if row["amended"] else 1)
    for f in seed["forms"]:
        if ID(f["sourceUrl"]) != ID(f["quarterLinks"][f["quarter"]-1]):continue
        if comp.office_status(f,f["office"])!="explicit":
            track(dict(name=f["candidate"], **{k:f[k] for k in ("sourceUrl","year","quarter","filedOn","amended")}),
                  "office",2)
    require(len(history)<=4500, "history_limit")
    # Reserve a slot for ongoing checks when a new filing season arrives.
    due = sorted((k for k,t in history.items() if t.get("due") and t["due"]<=day),
                 key=lambda k:(history[k]["rank"],history[k]["due"],k))
    batch=due[:LIMIT]
    older=next((k for k in due if history[k]["rank"]==2),None)
    if older and older not in batch:batch[-1]=older
    return history, batch, len(due)


def read_public(url):
    ID(url)
    try:
        proc = subprocess.run(["node", str(HERE.parent/"quarter-viewer.mjs")], input=url.encode(),
            capture_output=True, timeout=35, check=True)
    except (subprocess.SubprocessError, OSError):
        raise OSError("viewer_unavailable") from None
    form = parse_form(proc.stdout, url)
    for link in form["quarterLinks"]:
        if link:ID(link)
    require(all(len(form[k])<=180 and not re.search(r"[\x00-\x1f<>@]",form[k])
                for k in ("candidate","office","district")), "projection")
    return form


def check_form(target, pinned):
    row = read_public(target["sourceUrl"])
    if row["candidate"]!=target["name"] or any(row[k]!=target[k] for k in ("quarter","year","amended","filedOn")):
        return dict(status="metadata_changed",form=row)
    q=row["quarter"]
    position=2 if q==1 else q-1
    url=row["quarterLinks"][position-1]
    if not url:return dict(status="missing_period",form=row)
    neighbor=read_public(url)
    observed=dict(form=row,neighbor=neighbor)
    if ((neighbor["year"],neighbor["candidate"],neighbor["quarter"])!=(row["year"],row["candidate"],position)
        or comp.identities(row["quarterLinks"])!=comp.identities(neighbor["quarterLinks"])):
        return dict(status="identity_conflict",**observed)
    for f in (row,neighbor):
        prev=pinned.get(ID(f["sourceUrl"]))
        if prev and (any(f[k]!=prev[k] for k in ("candidate","year","quarter","amended","office","district",
                         "filedOn","linesCents","cumulativeCents")) or
                     comp.identities(f["quarterLinks"])!=comp.identities(prev["quarterLinks"])):
            return dict(status="source_changed",**observed)
    earlier,later=(row,neighbor) if q==1 else (neighbor,row)
    diff=comp.differences(later,earlier)
    flags=[comp.office_status(f,later["office"]) for f in (earlier,later)]
    status="amount_review" if any(diff) else "office_review" if set(flags)!={"explicit"} else "adjacent_agreement"
    return dict(status=status,delta=diff,**observed)


def follow(history, batch, seed, day):
    results=[]
    pinned=comp.keyed(seed["forms"],"sourceUrl")
    for key in batch:
        work=history[key]
        try:
            found=check_form(work["row"], pinned)
        except QuarterVersionMismatch as err:
            ID(err.canonical_url)
            found=dict(status="different_version", selected=err.canonical_url)
        except OSError:
            found=dict(status="unavailable")
        except ValueError:
            found=dict(status="unreadable")
        outcome = found["status"]
        blocked=outcome in ("unavailable","unreadable")
        work.update(last=day, status=outcome)
        if not blocked:
            work["observedOn"]=day
            work["lastObservation"]=found
        retry = 7 if blocked else 28 if work["reason"]=="office" else None
        work["due"]=(date.fromisoformat(day)+timedelta(days=retry)).isoformat() if retry else None
        results.append(dict(key=key,status=outcome))
        if blocked:break
    return results


def run(seed, prior, day):
    if prior:require(prior["day"]<day and prior["seed"]==sha(encoded(seed)), "stale_parent")
    review = replay(seed)
    snapshot=scan(seed,prior)
    history,batch,due=queue(seed,snapshot,prior["history"] if prior else {},day)
    outcomes=follow(history,batch,seed,day)
    ballots={u:ballot_check(u,p) for u,p in BALLOTS.items()}
    summary=dict(directory=snapshot["status"], links=len(snapshot["inventory"]),
        disclosures=len(snapshot["disclosures"]), changes=len(snapshot["updates"]),
        disclosureChanges=len(snapshot["disclosureUpdates"]), dueAtStart=due,
        ballotChecks=dict(Counter(v["status"] for v in ballots.values())),
        outcomes=dict(Counter(x["status"] for x in outcomes)), published=0)
    when=snapshot["asOf"] or day
    return dict(version=1,day=day,seed=sha(encoded(seed)),summary=summary,
        inventory=snapshot["inventory"],inventoryAsOf=when, disclosures=snapshot["disclosures"],
        changes=snapshot["updates"],disclosureChanges=snapshot["disclosureUpdates"],
        history=history,review=review,checks=outcomes,ballots=ballots)


def main(folder):
    os.umask(0o077)
    root=Path(folder)
    day=datetime.now(PACIFIC).date().isoformat()
    raw=(root/"seed.json").read_bytes()
    marker=json.loads((root/"quarters-parent.json").read_bytes())
    require(marker["day"]==day and marker["seed"]==sha(raw), "unverified_seed")
    path=root/"prior-quarters.json"
    require(bool(marker["parent"])==path.exists(),"prior_missing")
    prior=json.loads(path.read_bytes()) if path.exists() else None
    seed=json.loads(raw)
    result=run(seed,prior,day)
    if "SCHEDULE_REFERENCE" in os.environ:
        import schedule_watch
        result["schedules"]=schedule_watch.check(root,seed,prior,day)
    with (root/"quarters.json").open("xb") as f:f.write(encoded(result))
    summary=result["summary"]
    print("Private quarterly checks", json.dumps(summary,sort_keys=True))
    if summary["directory"]!="unchanged" or set(summary["ballotChecks"])-{"unchanged"} or (
          set(summary["outcomes"])-{"office_review","adjacent_agreement"}):
        print("::warning::Source changes or gaps remain. Inspect the private daily checkpoint.")


if __name__=="__main__":
    try:main(sys.argv[1])
    except Exception:
        print("Quarter review held. Check private input integrity and tooling.",file=sys.stderr)
        sys.exit(1)
