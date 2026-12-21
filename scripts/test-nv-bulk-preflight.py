"""Run with python3 -I -B scripts/test-nv-bulk-preflight.py. No network or real records."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here / "records"))
import test_aurora_bulk as fixtures


class Intake(unittest.TestCase):
    def setUp(self):
        self.t = fixtures.BulkTests()
        self.t.setUp()
        self.addCleanup(self.t.doCleanups)

    def check(self, status, path=None):
        path = path or self.t.archive
        process = subprocess.run([sys.executable, "-I", "-B", str(here / "nv-bulk-preflight.py"), str(path)],
                                 capture_output=True, text=True, check=False, timeout=10)
        self.assertEqual(process.stderr, "")
        self.assertEqual(process.returncode, 0 if status == "layout_sampled" else 1)
        result = json.loads(process.stdout)
        self.assertEqual(result["status"], status)
        if status != "layout_sampled":
            self.assertEqual(result, {"status": status})
        return result

    def test_recognized_files_are_unchanged(self):
        for fmt, files in [("fixed", self.t.fixed()), ("csv", self.t.csv_files())]:
            self.t.write(files)
            raw = self.t.archive.read_bytes()
            self.assertEqual(self.check("layout_sampled"), {
                "status": "layout_sampled", "format": fmt, "archiveSha256": hashlib.sha256(raw).hexdigest()})
            self.assertEqual(raw, self.t.archive.read_bytes())

    def test_non_exports_and_partial_downloads(self):
        for data, status in [(b"\xef\xbb\xbf  <html>Private</html>", "web_page_or_markup"),
                             (b"Private,CSV", "zip_required"), (b"PK\x03\x04", "unsupported_archive")]:
            self.t.archive.write_bytes(data)
            self.check(status)
        self.check("regular_file_required", self.t.root)
        alias = self.t.root / "Private.zip"
        alias.symlink_to(self.t.archive)
        self.check("regular_file_required", alias)

    def test_schema_drift_does_not_print_values(self):
        files = self.t.csv_files()
        files["../Private.csv"] = files.pop("Groups.csv")
        self.t.write(files)
        self.check("unexpected_table_set")
        files = self.t.csv_files()
        files["Reports.csv"] = b"Private,Unexpected\n1,2\n"
        self.t.write(files)
        self.check("unrecognized_reports_layout")


if __name__ == "__main__":
    unittest.main()
