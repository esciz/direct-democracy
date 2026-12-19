"""Private review leads, isolated from the files served to residents."""
from datetime import datetime, timezone
import json
from pathlib import Path
import re

from timeline_discovery import discover

ROOT = Path(__file__).resolve().parents[2]
REGISTRY = ROOT / "data/seed/timeline-jurisdictions.json"
QUEUE = ROOT / "data/generated/nevada-financial-timeline-review-queue.json"


def scan_queue(folder, seed, results, *, replay, destination, fetch, save, registry=REGISTRY):
    jurisdictions = json.loads(registry.read_bytes())
    keys = [j["id"] for j in jurisdictions]
    if len(keys) != len(set(keys)) or not all(re.fullmatch("[a-z][a-z0-9-]{0,60}", k) for k in keys):
        raise ValueError("invalid timeline registry")
    previous = json.loads(destination.read_bytes()) if destination.exists() else {}
    attempted = datetime.now(timezone.utc).isoformat(timespec="seconds")
    queue = {"schema": 1, "attemptedAt": attempted, "areas": {}}
    for config in jurisdictions:
        key = config["id"]
        file = folder / (key + ".csv")
        try:
            if key in results:
                if results[key]["status"] != ("replayed" if replay else "verified"):
                    raise ValueError("ledger unavailable")
            elif not replay:
                # New jurisdictions can opt in to discovery before their projects
                # are reviewed. Use only registered public checkbook endpoints.
                url = config.get("ledgerUrl", "")
                if not re.fullmatch(r"https://[a-z0-9-]+\.spending\.socrata\.com/api/ledger\.csv", url):
                    raise ValueError("missing checkbook adapter")
                fetch(url, file, ledger=True)
            report = discover(config, file, seed)
            if report["jurisdiction"] != key or not isinstance(report["candidates"], list):
                raise ValueError("unexpected discovery result")
            queue["areas"][key] = dict(status="replay" if replay else "scanned", checkedAt=attempted, report=report)
            print("Timeline review", key, len(report["candidates"]), "candidates")
        except Exception as error:
            # Never log raw records and never interpret a failed scan as zero matches.
            old = previous.get("areas", {}).get(key, {})
            queue["areas"][key] = dict(status="held", checkedAt=old.get("checkedAt"), report=old.get("report"))
            print("::warning::Timeline scan held for", key, type(error).__name__)
    save(destination, queue)
    return queue
