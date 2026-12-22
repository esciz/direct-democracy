"""Replay state links, versions and individual summary lines on the private worker."""
from collections import defaultdict
from datetime import date
import re
from campaign_directory import identifier as form_id, require

MISSING={"","office","office not specified","n/a","unknown"}

def keyed(rows,field):
    by_id={form_id(x[field]):x for x in rows}
    require(len(by_id)==len(rows),"duplicate_edition")
    return by_id

def check_money(lines):
    require(type(lines) is list and len(lines)==12 and
            all(type(n) is int and 0<=n<=2**53-1 for n in lines) and
            sum(lines[:7])==lines[7] and sum(lines[8:11])==lines[11],"invalid_money")

def office_status(form,office):
    label=form["office"].strip()
    district=form["district"].strip()
    if label.lower() not in MISSING and label!=office:
        return "conflict"
    number=re.search(r"\bDistrict (\d+|[A-Z])$",office)
    nums=re.findall(r"\d+",district)
    if nums and (not number or len(nums)!=1 or not number[1].isdigit() or int(nums[0])!=int(number[1])):
        return "conflict"
    for pattern,value in ((r"\b(?:Assembly\b|AD(?=\s*\d))","Assembly"),
                          (r"\b(?:Senate\b|SD(?=\s*\d))","Senate"),(r"\bCommission","Commission")):
        if re.search(pattern,district,re.I) and value not in office:
            return "conflict"
    if label.lower() in MISSING:
        return "incomplete"
    if district and not nums and district.casefold() not in office.casefold():
        return "check"
    return "explicit"

def identities(links):
    require(type(links) is list and len(links)==4,"invalid_periods")
    return tuple(form_id(a) if a else None for a in links)

def inventory(records,asof):
    by_id={}
    for r in records:
        k=form_id(r["sourceUrl"])
        q=r["quarter"]
        require(k not in by_id and type(q) is int and 1<=q<=4 and type(r["year"]) is int
                and type(r["amended"]) is bool and r["candidate"].strip() and
                date(r["year"],q*3,[31,30,30,31][q-1])<=date.fromisoformat(r["filedOn"])<=asof,
                "invalid_quarter")
        check_money(r["linesCents"])
        check_money(r["cumulativeCents"])
        if q==1:require(r["linesCents"]==r["cumulativeCents"],"bad_first_quarter")
        by_id[k]=r
    old=defaultdict(list)
    for k,r in by_id.items():
        links=identities(r["quarterLinks"])
        active=links[r["quarter"]-1]
        require(active in by_id,"missing_selected")
        selected=by_id[active]
        if k!=active:
            require(selected["amended"] and r["filedOn"]<=selected["filedOn"] and
                    (r["quarter"],r["candidate"],r["year"])==(selected["quarter"],selected["candidate"],selected["year"])
                    and identities(selected["quarterLinks"])==links,"version_conflict")
            old[active].append(r)
        for q,link in enumerate(links,1):
            if link is None:continue
            require(link in by_id,"missing_linked")
            other=by_id[link]
            require((other["quarter"],other["candidate"],other["year"])==(q,r["candidate"],r["year"])
                    and identities(other["quarterLinks"])==links,"inconsistent_crosslinks")
    return by_id,old

def subtract(a,b):
    return [n-m for n,m in zip(a,b,strict=True)]

def differences(now,before):
    return subtract(subtract(now["cumulativeCents"],before["cumulativeCents"]),now["linesCents"])

def outline(r):
    return dict(quarter=r["quarter"],url=r["sourceUrl"],filed=r["filedOn"],amended=r["amended"],
                raised=r["linesCents"][7],spent=r["linesCents"][11],office=r["office"],district=r["district"])

def resolve(doc,baseline):
    """Drive the review from gaps in the frozen cohort, never from a manual name list."""
    by_id,old=inventory(doc["forms"],date.fromisoformat(doc["checkedOn"]))
    targets=keyed(baseline["reports"],"sourceUrl")
    seen={(r["candidate"],r["office"],baseline["year"],r["quarter"]) for r in targets.values()}
    require(len(seen)==len(targets),"duplicate_target")
    cases=[]
    for k,target in targets.items():
        quarter=target["quarter"]
        if quarter==1 or (target["candidate"],target["office"],baseline["year"],quarter-1) in seen:continue
        case=dict(candidate=target["candidate"],office=target["office"],quarter=quarter,anchor=target["sourceUrl"])
        if k not in by_id:
            cases.append(dict(**case,status="unavailable",reason="missing_anchor"))
            continue
        anchor=by_id[k]
        linked=identities(anchor["quarterLinks"])
        require(linked[quarter-1]==k,"anchor_replaced")
        for original,known in targets.items():
            if (known["candidate"],known["office"])==(target["candidate"],target["office"]):
                require(linked[known["quarter"]-1]==original,"baseline_period_replaced")
        # Verify ALL adjacent periods still agree with their frozen observations.
        chain=[]
        for idx,source in enumerate(linked,1):
            if source is None:continue
            f=by_id[source]
            require(f["year"]==baseline["year"],"year_changed")
            if source in targets:
                base=targets[source]
                require(all(f[s]==base[s] for s in ("candidate","quarter","office","district","amended","filedOn","linesCents"))
                        and [f["cumulativeCents"][i] for i in (7,11)]==
                        base["ytd"],"changed_form")
            chain.append(f)
        if any(x is None for x in linked[:quarter]):
            cases.append(dict(**case,status="unavailable",reason="missing_predecessor"))
            continue
        before=by_id[linked[quarter-2]]
        recovered=[f for f in chain if f["quarter"]<quarter and form_id(f["sourceUrl"]) not in targets]
        require(bool(recovered),"wrong_scope")
        checks=[]
        for prev,f in zip(chain,chain[1:]):
            if prev["quarter"]+1!=f["quarter"]:continue
            delta=differences(f,prev)
            checks.append(dict(quarter=f["quarter"],differentLines=[i+1 for i,x in enumerate(delta) if x],
                               raisedDelta=delta[7],spentDelta=delta[11]))
        flags=[office_status(f,target["office"]) for f in chain]
        flag=next((s for s in ("conflict","check","incomplete") if s in flags),"explicit")
        delta=differences(anchor,before)
        fitting=[x for x in old[linked[quarter-2]] if x["filedOn"]<=anchor["filedOn"]<before["filedOn"]
                 and not any(differences(anchor,x))] if any(delta) else []
        status=("late_amendment" if len(fitting)==1 and sum(bool(c["differentLines"]) for c in checks)==1
                else "difference" if any(c["differentLines"] for c in checks)
                else "district_conflict" if flag=="conflict"
                else "filer_only" if flag!="explicit" else "matched")
        versions=[outline(r) for f in recovered for r in old[form_id(f["sourceUrl"])]]
        cases.append(dict(**case,status=status,officeCheck=flag,checks=checks,prior=outline(before),
                          recovered=[outline(r) for r in recovered],chain=[outline(r) for r in chain],
                          earlierVersions=versions,matchingEarlier=outline(fitting[0]) if len(fitting)==1 else None))
    return cases
