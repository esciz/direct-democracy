"""Recognize a Nevada bulk download offline. Never extract, upload or print file data."""
from contextlib import closing
import csv
import json
from pathlib import Path
import stat
import sys
import zipfile
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parent / "records"))
import aurora_bulk as bulk  # Same archive limits, names and layouts as the full comparison.


def inspect_export(path):
    stage = "unreadable_file"
    try:
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode):
            return {"status": "regular_file_required"}
        if not 0 < info.st_size <= bulk.MAX_ARCHIVE:
            return {"status": "invalid_size"}
        with path.open("rb") as stream:
            prefix = stream.read(512).removeprefix(b"\xef\xbb\xbf").lstrip()
            if prefix.startswith(b"<"):
                return {"status": "web_page_or_markup"}
            if not prefix.startswith(b"PK\x03\x04"):
                return {"status": "zip_required"}
            stage = "unsupported_archive"
            digest = bulk.archive_index(stream)
            with zipfile.ZipFile(stream) as archive:
                stage = "unexpected_table_set"
                members, fmt = bulk.members(archive)
                # LAYOUT deliberately omits contacts. Inspect one record per
                # data table to diagnose schema drift before a full comparison.
                for table in bulk.LAYOUT:
                    stage = "unrecognized_" + table + "_layout"
                    with closing(bulk.records(archive, members[table], table, fmt)) as rows:
                        next(rows)
            return {"status": "layout_sampled", "format": fmt, "archiveSha256": digest}
    except (OSError, ValueError, KeyError, RuntimeError, OverflowError, csv.Error, EOFError,
            zipfile.BadZipFile, zipfile.LargeZipFile, StopIteration, zlib.error):
        # Parser errors can contain fragments of a row or an untrusted filename.
        return {"status": stage}


if __name__ == "__main__":
    result = inspect_export(Path(sys.argv[1])) if len(sys.argv) == 2 else {"status": "one_local_file_required"}
    print(json.dumps(result, sort_keys=True))
    sys.exit(0 if result["status"] == "layout_sampled" else 1)
