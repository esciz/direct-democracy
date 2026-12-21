"""Offline, synthetic feed fixtures. No network, article bodies or credentials."""
from contextlib import redirect_stderr
from datetime import UTC, datetime
from email.message import Message
from io import BytesIO, StringIO
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from xml.etree.ElementTree import ParseError

sys.path.insert(0, str(Path(__file__).resolve().parent))
import collect as news


NOW = datetime(2026, 12, 21, 3, 15, tzinfo=UTC)
URL = "https://www.carsonnow.org/12/20/2026/ebay-announces-carson-city-waterless-cooling-data-center-plans-along-us-50-east-corridor"
TITLE = "eBay announces Carson City ‘waterless cooling’ data center plans along US-50 East corridor"


def item(title=TITLE, url=URL, date="Sun, 20 Dec 2026 20:30:17 +0000", categories=("Business", "Carson City")):
    tags = "".join(f"<category><![CDATA[{v}]]></category>" for v in categories)
    return (f"<item><title>{title}</title><link>{url}</link><pubDate>{date}</pubDate>{tags}"
            "<description>Do not store or parse the full story.</description>"
            '<enclosure url="https://example.org/never-fetch" /></item>')


def feed(*items):
    return ("<rss><channel>" + "".join(items) + "</channel></rss>").encode()


class NewsFeed(unittest.TestCase):
    def test_two_feeds_canonical_source_and_plain_text(self):
        main, business = news.FEEDS
        self.assertEqual((main,business), ("https://www.carsonnow.org/feed",
                                          "https://www.carsonnow.org/category/business/feed"))
        encoded = TITLE.replace("‘", "&amp;#8216;").replace("’", "&#8217;")
        feeds = {
            main: feed(item(title=encoded, url=URL.replace("www.", "") + "/?utm_source=rss#unused")),
            business: feed(item()),
        }
        calls = []
        def fetch(url):
            calls.append(url)
            return feeds[url]
        data = news.collect(NOW, fetch)
        self.assertEqual(calls, [main, business])
        self.assertEqual(data, {
            "checkedAt": "2026-12-21T03:15:00Z", "sources": calls,
            "stories": [{"title": TITLE, "sourceUrl": URL, "category": "Development",
                         "publishedAt": "2026-12-20T20:30:17Z"}],
        })

    def test_local_filter(self):
        accepted = [
            ("Carson City unemployment rate unchanged", "Labor"),
            ("Public works plans changes to Carson City water rates", "Infrastructure"),
            ("Carson City supervisors to consider housing proposal", "Development"),
            ("Carson City school board adopts new policy", "Government"),
            ("Mayor Lori Bagwell discusses Carson City priorities", "Government"),
            ("Carson City considers contract No. 25300205", "Government"),
            ("Carson City reviews new factory proposal", "Business"),
            ("Carson City health inspections update", "Public health"),
        ]
        for title, label in accepted:
            with self.subTest(title=title):
                self.assertEqual(news.parse(feed(item(title=title)), NOW)[0]["category"], label)
        rejected = [
            item(categories=["Business"]), item(categories=["Carson City area"]),
            item(categories=["Carson City", "Opinion & Letters to the Editor"]),
            item(categories=["Carson City", "Reader Content"]),
            item(categories=["Carson City", "Arts and Entertainment"]),
            item(categories=["Carson City", "Events"]),
            item(title="Arrested after Carson City school board meeting"),
            item(title="Column: Carson City water rates"),
            item(title="Sponsored: New housing in Carson City"),
            item(title="Carson City school district fundraiser"),
            item(title="Community roundup and weather forecast"),
            item(title="A new book makes the rounds in Carson City"),
            item(title="<![CDATA[<a>Carson City data center</a>]]>"),
            item(title="<b>Carson City data center</b>"),
            item(title=TITLE + "\u202e"), item(title=TITLE * 4), item(title=TITLE + "🗳" * 80),
        ]
        self.assertEqual(news.parse(feed(*rejected), NOW), [])

    def test_dates_urls_and_pacific_day(self):
        malformed = [item(url=v) for v in (
            URL.replace("https:", "http:"), URL.replace(".org", ".org.evil.test"),
            URL.replace("www.", "example@www."), URL.replace(".org", ".org:8080"),
            URL.replace("12/20", "12/25"), URL + "/other", URL + "%2fetc", URL + "/../", URL + "n" * 221,
            "/12/20/2026/abc", "javascript:alert(1)",
        )]
        malformed.extend([
            item(date="bad time"), item(date="Sun, 20 Dec 2026 20:30:17"),
            item(date="Mon, 21 Dec 2026 03:16:00 +0000"),
            item(date="Sat, 05 Dec 2026 11:00:00 -0800",url=URL.replace("12/20","12/05")),
            item().replace("<link>","<link>https://example.com/</link><link>"),
        ])
        self.assertEqual(news.parse(feed(*malformed), NOW), [])
        late = item(date="Sun, 20 Dec 2026 19:00:00 -0800")
        self.assertEqual(news.parse(feed(late), NOW)[0]["publishedAt"], "2026-12-21T03:00:00Z")

    def test_xml_guards(self):
        for body in (
            b'<!DOCTYPE rss [<!ENTITY x SYSTEM "file:///not-read">]>' + feed(item()),
            b'<!DOCTYPE rss [<!ENTITY x "x">]>' + feed(item()),
            feed(item()).decode().encode("utf-16"), feed(item()) + b"\0",
            feed("<a>" * 25 + "</a>" * 25, item()), feed("<a/>" * 12001, item()),
            b" " * news.MAX_BYTES + feed(item()), b"<html>not a feed</html>",
            feed(item())[:-2], feed(), feed(item() * 201),
        ):
            with self.assertRaises((ValueError, ParseError)):
                news.parse(body, NOW)

    def test_outages_do_not_restamp_past_items(self):
        main, business = news.FEEDS
        calls = []
        def partial(url):
            calls.append(url)
            if url == main:
                raise TimeoutError("Do not print this upstream response")
            return feed(item())
        log = StringIO()
        with redirect_stderr(log):
            batch = news.collect(NOW, partial)
            self.assertEqual(calls, [main,business])
            self.assertEqual(batch["sources"], [business])
            self.assertEqual(len(batch["stories"]), 1)
            with self.assertRaises(SystemExit):
                news.collect(NOW, lambda _: b"<html/>")
        self.assertNotIn("upstream response", log.getvalue())
        later = datetime(2027,1,10,tzinfo=UTC)
        self.assertEqual(news.collect(later,lambda _: feed(item()))["stories"], [])

    def test_cap_newest_first(self):
        entries = [item(url=URL+"-"+str(n), date=f"Sun, 20 Dec 2026 18:{n:02}:00 +0000") for n in range(55)]
        rows = news.collect(NOW, lambda _: feed(*entries))["stories"]
        self.assertEqual(len(rows), 50)
        self.assertEqual(rows[0]["sourceUrl"], URL+"-54")
        self.assertEqual(rows[-1]["sourceUrl"], URL+"-5")

    @patch.object(news, "HTTPSConnection")
    def test_fixed_endpoints_no_redirects_and_bounded_response(self, connect):
        with self.assertRaises(ValueError):
            news.download("https://www.carsonnow.org/other")
        connect.assert_not_called()
        connection = connect.return_value
        response = connection.getresponse.return_value
        response.status = 302
        with self.assertRaises(ValueError):
            news.download(news.FEEDS[0])
        connect.assert_called_once_with("www.carsonnow.org",timeout=news.TIMEOUT)
        connection.request.assert_called_once()
        self.assertEqual(connection.request.call_args.args, ("GET","/feed"))
        connection.close.assert_called_once()
        response.status = 200
        response.headers = Message()
        response.headers["Content-Type"] = "application/rss+xml"
        response.getheader.return_value = "identity"
        response.length = None
        response.read1.side_effect = BytesIO(b"x" * (news.MAX_BYTES + 1)).read1
        with self.assertRaises(ValueError):
            news.download(news.FEEDS[0])
        response.read1.side_effect = BytesIO(feed(item())).read1
        self.assertEqual(news.download(news.FEEDS[1]), feed(item()))


if __name__ == "__main__":
    unittest.main()
