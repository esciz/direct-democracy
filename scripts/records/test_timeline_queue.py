"""Offline checks for the boundary between discovery, checkpoint and release."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from timeline_queue import scan_queue, QUEUE
from refresh import atomic


class TimelineQueueTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.registry = self.root / "registry.json"
        self.out = self.root / QUEUE.name
        self.config = {"id": "district-a", "ledgerFormat": "washoe",
                       "ledgerUrl": "https://district-a.spending.socrata.com/api/ledger.csv"}
        self.registry.write_text(json.dumps([self.config]))
        self.fetch = Mock()

    def scan(self, states, replay=False):
        with patch("builtins.print"):
            return scan_queue(self.root, {}, states, replay=replay, destination=self.out,
                              fetch=self.fetch, save=atomic, registry=self.registry)

    @patch("timeline_queue.discover")
    def test_additional_area_and_source_loss(self, discover):
        report = dict(jurisdiction="district-a", candidates=[{"status": "review-only"}])
        discover.return_value = report
        self.scan({})
        self.fetch.assert_called_once_with(self.config["ledgerUrl"], self.root / "district-a.csv", ledger=True)
        old = json.loads(self.out.read_bytes())["areas"]["district-a"]
        self.assertEqual(old["status"], "scanned")
        self.assertEqual(old["report"], report)
        discover.side_effect = ValueError("source changed")
        held = self.scan({})["areas"]["district-a"]
        self.assertEqual(held, {**old, "status": "held"})
        self.assertNotIn("source changed", self.out.read_text())

    @patch("timeline_queue.discover")
    def test_held_and_replay(self, discover):
        result = self.scan({"district-a": {"status": "held"}})
        self.assertIsNone(result["areas"]["district-a"]["report"])
        discover.assert_not_called()
        discover.return_value = dict(jurisdiction="district-a", candidates=[])
        self.assertEqual(self.scan({}, True)["areas"]["district-a"]["status"], "replay")
        self.fetch.assert_not_called()

    def test_invalid_registry(self):
        self.registry.write_text(json.dumps([self.config, self.config]))
        with self.assertRaises(ValueError):
            self.scan({})
        self.registry.write_text(json.dumps([{**self.config, "ledgerUrl": "https://example.com"}]))
        self.assertEqual(self.scan({})["areas"]["district-a"]["status"], "held")
        self.fetch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
