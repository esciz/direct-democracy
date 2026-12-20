"""Check the reviewed city grants offline or verify all reviewed Carson payments live."""
import argparse
from contextlib import redirect_stdout
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parent / "records"))
from carson_reconciliation import (REGISTERS, SEED, ledger_projection, monitor, pdf_pages, require, verify_register)


def check_ledger(file, review):
    result = ledger_projection(file, review)
    require(not result["reviewNeeded"], "New grant candidates or newer postings need review")


def check_registers(files, review):
    expected = {c["check"]: c for c in review["checks"]}
    checks = {key: dict(status="unconfirmed", checkCents=sum(i["cents"] for i in c["invoices"]))
              for key, c in expected.items()}
    for name, spec in zip(("september", "october"), REGISTERS[-2:]):
        pages = pdf_pages(files[name], spec[-1])
        verify_register(pages, spec, expected, checks, review)
    require(sum(row["status"] == "cleared" for row in checks.values()) == 4, "Clearance evidence changed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="Re-fetch the ledger, AP registers and authorizations")
    parser.add_argument("files", nargs="*", type=Path, help="Offline files in order: ledger.csv september.pdf october.pdf")
    args = parser.parse_args()
    if args.live:
        if args.files:
            parser.error("Choose --live or three local files")
        from refresh import SEED as records_seed, fetch, refresh
        records = json.loads(records_seed.read_bytes())
        with TemporaryDirectory() as directory, redirect_stdout(sys.stderr):
            root = Path(directory)
            ledger = refresh("carson", root / "carson.csv", records, {}, True)
            result = monitor(root, fetch, None, ledger, records["payments"])
        print(json.dumps(result, indent=2))
        if result["status"] != "verified" or result["data"]["reviewNeeded"]:
            raise SystemExit("Review the changed or unavailable evidence.")
        return
    if len(args.files) != 3:
        parser.error("Supply ledger.csv september.pdf october.pdf or --live")
    snapshot = json.loads(SEED.read_bytes())
    ledger, september, october = args.files
    check_ledger(ledger, snapshot)
    check_registers({"september": september, "october": october}, snapshot)
    print("Five checks, six paid entries, four clearances and the Meals on Wheels exclusion verified.")


if __name__ == "__main__":
    main()
