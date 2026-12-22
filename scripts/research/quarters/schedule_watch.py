"""Compare anonymous public report schedules with private, pinned evidence digests."""
from collections import Counter
from datetime import date, timedelta
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from campaign_directory import identifier, require
from quarter_form import QuarterVersionMismatch
from schedule_form import parse_schedules


def digest(value):
    return sha256(json.dumps(value, separators=(",",":"), sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def key(url):
    return digest(["sos-public-quarter-v1", identifier(url)])


def fingerprint(url, events):
    # Bind duplicate-preserving, category-specific entries to one edition.
    return digest(["sos-schedule-v1", key(url), sorted(events)])


def read_report(url):
    identifier(url)
    try:
        proc = subprocess.run(["node",str(HERE.parent/"quarter-viewer.mjs"),"--schedules"],
            input=url.encode(),capture_output=True,check=True,timeout=38)
    except (OSError,subprocess.SubprocessError):
        raise OSError("public_form_unavailable") from None
    return parse_schedules(proc.stdout,url)


def compare(expected, reference, fetch):
    url = expected["sourceUrl"]
    try:
        result = fetch(url)
    except QuarterVersionMismatch:
        return "edition_changed"
    except OSError:
        return "unavailable"
    except ValueError:
        return "unreadable"
    form = result["form"]
    if (any(form[k]!=expected[k] for k in ("candidate","office","district","filedOn","year","quarter",
            "amended","linesCents")) or [form["raisedYtdCents"],form["spentYtdCents"]]!=expected["ytd"] or
            identifier(form["sourceUrl"])!=identifier(url)):
        return "form_changed"
    return "agrees" if fingerprint(url,result["events"])==reference else "schedule_changed"


def follow(seed, reference, prior, day, *, limit=6, fetch=read_report):
    today = date.fromisoformat(day)
    index = {key(r["sourceUrl"]):r for r in seed["baseline"]}
    require(len(index)==len(seed["baseline"])>0 and reference["version"]==1 and
            set(reference)=={"version","verified","forms"} and index.keys()==reference["forms"].keys()
            and date.fromisoformat(reference["verified"])<=today and
            all(re.fullmatch("[0-9a-f]{64}",s) for s in reference["forms"].values()),"reference_coverage")
    history = {}
    if prior and prior.get("reference")==digest(reference):
        require(prior["history"].keys()<=index.keys(),"unknown_form")
        history={k:dict(v) for k,v in prior["history"].items()}
    due=[k for k in index if k not in history or date.fromisoformat(history[k]["due"])<=today]
    due.sort(key=lambda k:(history.get(k,{}).get("due",""),not index[k]["amended"],
                            not index[k]["office"].startswith("State "),k))
    counts = Counter()
    for k in due[:limit]:
        status=compare(index[k],reference["forms"][k],fetch)
        counts[status]+=1
        current=history.setdefault(k,{})
        blocked=status in ("unavailable","unreadable")
        retry=7 if blocked or status!="agrees" else 28
        current.update(attempted=day,status=status,due=(today+timedelta(days=retry)).isoformat())
        if not blocked:
            current.update(observed=day,outcome=status)
        if blocked:
            break
    totals=Counter(row.get("outcome","unverified") for row in history.values())
    totals["unverified"]+=len(index)-len(history)
    return dict(version=1,reference=digest(reference),verified=reference["verified"],coverage=len(index),
                dueAtStart=len(due),attempts=dict(counts),lastObserved=dict(totals),history=history)


def read_pinned(path, variable):
    raw=path.read_bytes()
    require(sha256(raw).hexdigest()==os.environ[variable],"reference_pin")
    return json.loads(raw)


def check(root,seed,prior,day,probe=False):
    reference=read_pinned(root/"reference.json","SCHEDULE_REFERENCE")
    result=follow(seed,reference,(prior or {}).get("schedules"),day,limit=1 if probe else 6)
    print("Schedule probe" if probe else "Schedule checks",
          json.dumps({k:result[k] for k in ("coverage","dueAtStart","attempts","lastObserved")},sort_keys=True))
    if set(result["attempts"])-{"agrees"}:
        print("::warning::The state schedule check needs review. A blocked or changed filing does not count as a confirmed match.")
    return result


if __name__=="__main__":
    from datetime import datetime
    from zoneinfo import ZoneInfo
    # Read-only deployment probe when today's immutable checkpoint already exists.
    try:
        root=Path(sys.argv[1])
        require((root/"quarters-complete").is_file(),"not_complete")
        seed=read_pinned(root/"baseline"/"reference.json","QUARTER_SEED")
        check(root,seed,None,datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat(),True)
    except Exception:
        raise SystemExit("Schedule probe could not verify inputs.") from None
