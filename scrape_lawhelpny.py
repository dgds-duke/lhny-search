#!/usr/bin/env python3
"""
Recursive, polite scraper for lawhelpny.org.

Breadth-first crawl that:
  - starts at the homepage and follows <a href> links,
  - stays on the lawhelpny.org domain (incl. subdomains),
  - skips external links and non-HTML assets,
  - de-duplicates via a normalized-URL "seen" set,
  - honors robots.txt,
  - saves each page as HTML mirroring its URL path,
  - writes url_index.csv mapping every URL -> saved file (handy for indexing
    the corpus into an AI search POC).

Run:   python3 scrape_lawhelpny.py
Stop:  Ctrl-C (progress is saved incrementally; re-running resumes-ish by
       skipping files already on disk is NOT automatic -- see note below).
"""

import csv
import os
import queue
import sys
import threading
import time
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse, urlunparse, parse_qsl, urlencode
from urllib.robotparser import RobotFileParser

import requests

# ----------------------------- configuration --------------------------------

START_URL   = "https://www.lawhelpny.org/"
OUTPUT_DIR  = "pages"
USER_AGENT  = "lawhelpny-research-poc (contact: keith@smallscale.org)"
NUM_WORKERS = 4          # "moderate": a few concurrent workers
DELAY_SECS  = 0.4        # per-request politeness delay (per worker)
TIMEOUT     = 20         # seconds per HTTP request
MAX_PAGES   = None       # None = whole site, no cap
RESUME      = True        # skip URLs whose HTML is already saved on disk
                         # (re-reads the cached file to keep following its links)

# File extensions we never treat as crawlable HTML pages.
SKIP_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".gif", ".svg", ".webp", ".ico",
    ".css", ".js", ".json", ".xml", ".rss",
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
    ".zip", ".gz", ".tar", ".mp3", ".mp4", ".mov", ".avi", ".woff",
    ".woff2", ".ttf", ".eot",
}

# Query params that are tracking noise -- stripped so they don't create
# duplicate copies of the same page.
TRACKING_PARAMS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "fbclid", "gclid", "mc_cid", "mc_eid", "_ga",
}

# --------------------------- domain / URL logic -----------------------------

def is_same_site(host: str) -> bool:
    """True for lawhelpny.org and any *.lawhelpny.org subdomain."""
    host = host.lower()
    return host == "lawhelpny.org" or host.endswith(".lawhelpny.org")


def normalize_url(url: str) -> str:
    """
    Canonicalize a URL so equivalent links collapse to one entry in the
    'seen' set. This is the core of de-duplication:
      - lowercase scheme + host
      - drop the #fragment (same document)
      - strip tracking query params, sort the rest for stable ordering
      - drop a trailing slash on non-root paths
    """
    p = urlparse(url)
    scheme = p.scheme.lower()
    netloc = p.netloc.lower()

    # strip default ports
    if netloc.endswith(":80") and scheme == "http":
        netloc = netloc[:-3]
    if netloc.endswith(":443") and scheme == "https":
        netloc = netloc[:-4]

    path = p.path or "/"
    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/")

    kept = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True)
            if k.lower() not in TRACKING_PARAMS]
    kept.sort()
    query = urlencode(kept)

    return urlunparse((scheme, netloc, path, "", query, ""))  # no params, no fragment


def looks_like_asset(url: str) -> bool:
    """Cheap pre-filter: skip obvious non-HTML files by extension."""
    path = urlparse(url).path.lower()
    _, ext = os.path.splitext(path)
    return ext in SKIP_EXTENSIONS


def url_to_filepath(url: str) -> str:
    """Map a URL to a local file path under OUTPUT_DIR."""
    p = urlparse(url)
    path = p.path
    if path.endswith("/") or path == "":
        path = path + "index.html"
    elif not path.lower().endswith((".html", ".htm")):
        path = path + ".html"

    # fold the query into the filename so paginated/variant pages don't clobber
    if p.query:
        safe_q = p.query.replace("/", "_").replace("&", "_").replace("=", "-")
        root, ext = os.path.splitext(path)
        path = f"{root}__{safe_q}{ext}"

    local = os.path.join(OUTPUT_DIR, p.netloc, path.lstrip("/"))
    return local


# ------------------------------ HTML parsing --------------------------------

class LinkExtractor(HTMLParser):
    """Collects href values from <a> tags using only the stdlib."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            for name, value in attrs:
                if name == "href" and value:
                    self.links.append(value)


def extract_links(html: str, base_url: str):
    parser = LinkExtractor()
    try:
        parser.feed(html)
    except Exception:
        pass  # tolerate malformed markup
    return [urljoin(base_url, href) for href in parser.links]


# ------------------------------- the crawler --------------------------------

class Crawler:
    def __init__(self):
        self.seen = set()              # normalized URLs we've enqueued
        self.lock = threading.Lock()
        self.q = queue.Queue()
        self.session = requests.Session()
        self.session.headers["User-Agent"] = USER_AGENT
        self.saved = 0
        self.cached = 0                # pages skipped because already on disk
        self.manifest = []             # (url, filepath, status)
        self.manifest_lock = threading.Lock()
        self.robots = self._load_robots()

    def _load_robots(self):
        rp = RobotFileParser()
        robots_url = urljoin(START_URL, "/robots.txt")
        try:
            txt = self.session.get(robots_url, timeout=TIMEOUT).text
            rp.parse(txt.splitlines())
        except Exception as e:
            print(f"[warn] could not load robots.txt ({e}); proceeding cautiously")
        return rp

    def should_enqueue(self, url: str) -> bool:
        """
        Decide whether a freshly-discovered link is worth crawling.
        Returns True only for new, same-site, HTML-ish, robots-allowed URLs.
        """
        p = urlparse(url)
        if p.scheme not in ("http", "https"):
            return False
        if not is_same_site(p.netloc):
            return False
        if looks_like_asset(url):
            return False
        if not self.robots.can_fetch(USER_AGENT, url):
            return False
        return True

    def enqueue(self, url: str):
        norm = normalize_url(url)
        with self.lock:
            if norm in self.seen:
                return
            if MAX_PAGES is not None and len(self.seen) >= MAX_PAGES:
                return
            self.seen.add(norm)
        self.q.put(norm)

    def fetch_and_process(self, url: str):
        # Resume/skip: if we already have this page from a previous run, don't
        # re-download it. We DO still read it off disk and harvest its links,
        # so the crawl keeps discovering everything reachable through it.
        if RESUME:
            cached_path = url_to_filepath(url)
            if os.path.exists(cached_path):
                try:
                    with open(cached_path, encoding="utf-8") as f:
                        html = f.read()
                except OSError:
                    html = ""
                with self.lock:
                    self.cached += 1
                    n = self.cached
                print(f"[skip] cached {n:>4}  {url}")
                self._record(url, cached_path, "cached")
                for link in extract_links(html, url):
                    if self.should_enqueue(link):
                        self.enqueue(link)
                return

        time.sleep(DELAY_SECS)
        try:
            resp = self.session.get(url, timeout=TIMEOUT, allow_redirects=True)
        except requests.RequestException as e:
            print(f"[err ] {url} -> {e}")
            self._record(url, None, f"error:{e}")
            return

        status = resp.status_code
        ctype = resp.headers.get("Content-Type", "")
        if status != 200 or "text/html" not in ctype.lower():
            print(f"[skip] {status} {ctype.split(';')[0]:<24} {url}")
            self._record(url, None, f"{status} {ctype.split(';')[0]}")
            return

        # The redirect target may differ from the requested URL; key off the final one.
        final_url = resp.url
        filepath = url_to_filepath(final_url)
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        with open(filepath, "w", encoding="utf-8") as f:
            f.write(resp.text)

        with self.lock:
            self.saved += 1
            n = self.saved
        print(f"[ ok ] {n:>4}  {url}")
        self._record(final_url, filepath, "200")

        for link in extract_links(resp.text, final_url):
            if self.should_enqueue(link):
                self.enqueue(link)

    def _record(self, url, filepath, status):
        with self.manifest_lock:
            self.manifest.append((url, filepath or "", status))

    def worker(self):
        while True:
            url = self.q.get()
            if url is None:
                self.q.task_done()
                return
            try:
                self.fetch_and_process(url)
            except Exception as e:
                print(f"[err ] unhandled for {url}: {e}")
            finally:
                self.q.task_done()

    def run(self):
        os.makedirs(OUTPUT_DIR, exist_ok=True)
        self.enqueue(START_URL)

        threads = [threading.Thread(target=self.worker, daemon=True)
                   for _ in range(NUM_WORKERS)]
        for t in threads:
            t.start()

        try:
            self.q.join()
        except KeyboardInterrupt:
            print("\n[stop] interrupted -- finishing in-flight requests...")
        finally:
            for _ in threads:
                self.q.put(None)
            self.write_manifest()
            print(f"\nDone. Downloaded {self.saved} new page(s); "
                  f"skipped {self.cached} already on disk.")
            print(f"Total HTML in ./{OUTPUT_DIR}/")
            print(f"Manifest: ./{OUTPUT_DIR}/url_index.csv")

    def write_manifest(self):
        path = os.path.join(OUTPUT_DIR, "url_index.csv")
        with self.manifest_lock:
            rows = list(self.manifest)
        with open(path, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(["url", "filepath", "status"])
            w.writerows(rows)


if __name__ == "__main__":
    print(f"Crawling {START_URL} (same-site only, robots-aware)\n")
    Crawler().run()
