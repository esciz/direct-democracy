"""Bounded reads of public records. No account, cookie jar, form submissions or automatic redirects."""

import hashlib
import ipaddress
from html.parser import HTMLParser
from pathlib import Path
import re
import socket
import subprocess
from urllib.parse import urlsplit, urljoin

MAX_BYTES = 20 * 1024 * 1024


def public_endpoint(url, allowed):
    u = urlsplit(url)
    if (
        u.scheme != "https"
        or u.port not in (None, 443)
        or u.username is not None
        or u.hostname not in allowed
        # Only the dedicated collector tracks state access pauses, including redirects.
        or (u.hostname or "").lower().rstrip(".").split(".")[-2:] == ["nvsos", "gov"]
        or not re.fullmatch(r"[a-zA-Z0-9.-]+", u.netloc)
        or len(url) > 2300
        or re.search(
            r"[\x00-\x20\\]|(?i:[?&](token|sig|key|password|secret|access_token)=)", url
        )
    ):
        raise ValueError("unapproved_public_location")
    return u.hostname


def fetch_public(url, allowed, remaining=2, public_download=False):
    # Pin the validated DNS result for this connection. Never inherit credentials or follow unapproved redirects.
    host = public_endpoint(url.split("?", 1)[0] if public_download else url, allowed)
    ips = {
        ipaddress.ip_address(r[4][0])
        for r in socket.getaddrinfo(
            host, 443, family=socket.AF_INET, type=socket.SOCK_STREAM
        )
    }
    if not ips or any(not i.is_global or i.is_multicast for i in ips):
        raise ValueError("nonpublic")
    body = subprocess.run(
        [
            "curl",
            "-q",
            "--silent",
            "--fail",
            "--proto",
            "=https",
            "--noproxy",
            "*",
            "--globoff",
            "--connect-timeout",
            "5",
            "--max-time",
            "15",
            "--max-filesize",
            str(MAX_BYTES),
            "--resolve",
            f"{host}:443:{min(ips)}",
            "--user-agent",
            "DirectDemocracy-PublicRecords/1",
            "--write-out",
            "\n%{http_code} %{redirect_url}",
            "--",
            url,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        env={"PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"},
        timeout=18,
        check=True,
    ).stdout
    data, _, suffix = body.rpartition(b"\n")
    if suffix[:3] in (b"301", b"302", b"303", b"307", b"308") and remaining:
        target = suffix[4:].decode("utf-8")
        # PrimeGov hands off public PDFs to a short-lived Azure URL. Retain only the stable public link.
        if (
            host.endswith(".primegov.com")
            and urlsplit(target).hostname == "pgwest.blob.core.windows.net"
        ):
            return fetch_public(target, {"pgwest.blob.core.windows.net"}, 0, True)
        return fetch_public(target, allowed, remaining - 1)
    if suffix[:3] != b"200" or len(data) > MAX_BYTES:
        raise ValueError("fetch_status")
    return data


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.skip = 0
        self.words = []
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript", "svg"):
            self.skip += 1
        if tag == "a" and dict(attrs).get("href") and not self.skip:
            self.links.append(dict(attrs)["href"])

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "svg"):
            self.skip = max(self.skip - 1, 0)

    def handle_data(self, value):
        if not self.skip:
            self.words.append(value)


def pdf_pages(body):
    if not body.startswith(b"%PDF-"):
        raise ValueError("wrong_type")
    # Limit memory, CPU, disk and page count for untrusted documents.
    proc = subprocess.run(
        ["pdftotext", "-f", "1", "-l", "80", "-layout", "-", "-"],
        input=body,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        env={"PATH": "/usr/bin:/bin:/opt/homebrew/bin"},
        check=True,
        timeout=20,
    )
    return proc.stdout[:1500000].decode("utf-8", "replace").split("\f")[:80]


def safe_excerpt(text):
    text = re.sub(
        r"\S+@\S+|(?:\+?1[. -]?)?\(?\d{3}\)?[. -]\d{3}[. -]\d{4}|\b\d{3}-\d{2}-\d{4}\b",
        "[redacted]",
        text,
    )
    return " ".join(text.split())[:390]


def highlights(pages):
    matches = []
    for number, page in enumerate(pages, 1):
        for match in re.finditer(r"[^\n\r]+", page):
            line = match[0]
            if re.search(
                r"(?i)items listed on the agenda|items may be|agenda may be|may be taken out of order|accommodations|posted on the following",
                line,
            ):
                continue
            score = 0
            if re.search(
                r"(?i)not[- ]to[- ]exceed|invoice|purchase order|contract no|\$[0-9]",
                line,
            ):
                score += 5
            if re.search(
                r"(?i)motion|vote|passed|failed|approved|denied|abstain|defer|amended",
                line,
            ):
                score += 3
            if re.search(
                r"(?i)meeting|agenda|minutes|rescheduled|cancelled|postponed|contribution|report period",
                line,
            ):
                score += 2
            if score and len(line.strip()) >= 14:
                pos = match.start()
                matches.append(
                    (
                        score,
                        number,
                        pos,
                        safe_excerpt(page[max(0, pos - 70) : pos + 240]),
                    )
                )
    result = []
    positions = []
    for _, n, pos, s in sorted(matches, key=lambda m: -m[0]):
        if any(p == n and abs(at - pos) < 240 for p, at in positions):
            continue
        positions.append((n, pos))
        if s and s not in [v for _, v in result]:
            result.append((n, s))
        if len(result) >= 4:
            break
    return result


def fiscal_gaps(pages, parsed):
    # A gap is an extraction lead. A numbered agenda line is never proof of a decision or expenditure.
    absent = []
    for number, page in enumerate(pages, 1):
        blocks = re.split(r"(?m)^\s*(?=\d{1,3}\.\s+)", page)
        for block in blocks:
            item = re.match(r"(\d{1,3})\.\s+", block)
            if item and item[1] not in parsed and re.search(r"\$[0-9]", block[:650]):
                absent.append(
                    dict(page=number, item=item[1], excerpt=safe_excerpt(block))
                )
    return absent[:8]


def check_source(body, url, parsed, school=False):
    sha = hashlib.sha256(body).hexdigest()
    links = []
    if body.startswith(b"%PDF-"):
        pages = pdf_pages(body)
        kind = "PDF"
    else:
        if len(body) > 4000000 or b"\0" in body[:500]:
            raise ValueError("unreadable")
        page = Page()
        page.feed(body.decode("utf-8", "replace"))
        words = " ".join(page.words)
        if len(words.strip()) < 100 or re.search(
            r"(?i)just a moment|verify you are human|access denied|enable javascript and cookies|checking your browser",
            words[:1400],
        ):
            raise ValueError("no_document")
        pages = [words]
        kind = "web"
        links = [
            urljoin(url, h)
            for h in page.links
            if re.search(r"(?i)(agenda|minutes|filing|\.pdf\b)", h)
        ][:20]
    focus = highlights(pages)
    # Keep only locators for school records. Do not retain student names, testimony or enrollment information.
    refs = [
        dict(
            url=url,
            sha256=sha,
            locator=(f"PDF page {n}" if kind == "PDF" else "Web page match"),
            text="Public school record. Inspect this location manually."
            if school
            else t,
        )
        for n, t in focus
    ]
    if school:
        refs = list({r["locator"]: r for r in refs}.values())
    gaps = [] if school or kind != "PDF" else fiscal_gaps(pages, parsed)
    return refs, gaps, links


def inspect(folder, item, provider, refs, parsed, allowed, offline=False):
    checked = []
    gaps = []
    attempts = 0
    seen = set()
    school = "school" in item["provider"]
    links = item.get("links", {})

    def process(body, url):
        digest = hashlib.sha256(body).hexdigest()
        if digest in seen:
            return []
        seen.add(digest)
        matches, missing, more = check_source(body, url, parsed, school)
        checked.extend(matches)
        gaps.extend(dict(g, url=url, sha256=digest) for g in missing)
        return more

    failures = (ValueError, OSError, subprocess.SubprocessError)
    for sha in item.get("hashes", [])[:3]:
        if not re.fullmatch("[a-f0-9]{64}", sha):
            continue
        path = Path(folder) / (sha + ".pdf")
        if not path.is_file():
            continue
        source = item.get("hash_urls", {}).get(sha)
        if not source:
            continue
        try:
            body = path.read_bytes()
            if hashlib.sha256(body).hexdigest() == sha:
                process(body, source)
        except failures:
            continue
    if offline:
        return checked, gaps, attempts
    urls = list(links.values())
    if item["kind"] == "finance":
        urls = [r["url"] for r in refs if r.get("url")] + [item.get("primary")]
    elif item["kind"] == "calendar" or not urls:
        urls.extend(provider.get("urls", [])[:2])
    if item.get("clip"):
        urls.insert(
            0,
            "https://carsoncity.granicus.com/MediaPlayer.php?view_id=2&clip_id="
            + str(int(item["clip"])),
        )
    tried = {r["url"] for r in checked}
    for url in urls:
        if not url or url in tried or len(checked) >= 6 or attempts >= 3:
            continue
        try:
            public_endpoint(url, allowed)
            tried.add(url)
            attempts += 1
            more = process(fetch_public(url, allowed), url)
            if more and attempts < 3:
                urls.insert(urls.index(url) + 1, more[0])
        except failures:
            continue
    return checked[:8], gaps[:8], attempts
