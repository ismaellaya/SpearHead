# -*- coding: utf-8 -*-
"""Full-page extracts for the top web results, via Decodo /scrape (Markdown).

Search snippets are ~200 chars; the Profiler gets much more signal from the
page itself (personal blogs, company "team" pages, talks, news). Only public,
non-login pages are fetched: social networks return login walls and scraping
logged-in content is against Decodo's usage policy.
"""
import re
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

from ..core.logger import get_logger
from .decodo_client import DecodoClient, DecodoError

log = get_logger("page_enricher")

# Categories whose pages are publicly readable without login.
_ENRICHABLE_CATEGORIES = frozenset({
    "GENERAL_WEB", "NEWS_MEDIA", "OFFICIAL_RECORD",
    "CERTIFICATION_ACHIEVEMENT", "TECHNICAL_PORTFOLIO",
})
# Login-walled or JS-only hosts: fetching them returns a sign-in page.
_BLOCKED_HOSTS = (
    "linkedin.com", "facebook.com", "instagram.com", "twitter.com", "x.com",
    "tiktok.com", "pinterest.com", "threads.net",
)
_SKIP_EXTENSIONS = (".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".zip")
# Shorter than this is an empty JS shell or an error page, not content.
MIN_CONTENT_CHARS = 200
# Wall-clock budget for the whole enrichment pass (all pages in parallel).
ENRICH_BUDGET_S = 30

# Markdown images carry long CDN URLs and no text the Profiler can use.
_MD_IMAGE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
_BLANK_LINES = re.compile(r"\n\s*\n+")
_HTML_START = ("<!doctype", "<html")


def is_enrichable(source: dict) -> bool:
    """True if *source* is a public web page worth fetching in full."""
    if source.get("category") not in _ENRICHABLE_CATEGORIES:
        return False
    link = source.get("link") or ""
    try:
        parts = urlparse(link)
    except ValueError:
        return False
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return False
    host = parts.netloc.lower().split(":")[0]
    if any(host == h or host.endswith("." + h) for h in _BLOCKED_HOSTS):
        return False
    return not parts.path.lower().endswith(_SKIP_EXTENSIONS)


def clean_markdown(content: str) -> str:
    """Drop images and blank-line runs; '' if Decodo sent raw HTML instead of Markdown."""
    text = content.strip()
    if text[:20].lower().startswith(_HTML_START):
        return ""
    text = _MD_IMAGE.sub("", text)
    return _BLANK_LINES.sub("\n\n", text).strip()


def _truncate(text: str, max_chars: int) -> str:
    text = text.strip()
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + " [...]"


def _fetch(client: DecodoClient, source: dict, max_chars: int) -> dict | None:
    link = source["link"]
    try:
        content = clean_markdown(client.scrape_markdown(link))
    except DecodoError as exc:
        log.warning("Decodo scrape failed for %s: %s", link, exc)
        return None
    if len(content) < MIN_CONTENT_CHARS:
        log.info("Decodo scrape of %s returned no usable content", link)
        return None
    return {
        "title": source.get("title") or "",
        "link": link,
        "content": _truncate(content, max_chars),
    }


def fetch_page_extracts(sources: list, client: DecodoClient, top_n: int, max_chars: int,
                        budget_s: float = ENRICH_BUDGET_S) -> list:
    """Fetch the first *top_n* enrichable sources; return [{title, link, content}].

    Never raises: failed, empty or overrunning pages are skipped. Order follows
    *sources* (search rank), not completion order.
    """
    candidates = [s for s in sources if is_enrichable(s)][:max(0, top_n)]
    if not candidates:
        return []

    executor = ThreadPoolExecutor(max_workers=len(candidates), thread_name_prefix="decodo")
    started = time.monotonic()
    futures = [executor.submit(_fetch, client, s, max_chars) for s in candidates]
    extracts = []
    try:
        for future, source in zip(futures, candidates):
            remaining = max(0.0, budget_s - (time.monotonic() - started))
            try:
                extract = future.result(timeout=remaining)
            except Exception as exc:  # timeout or unexpected bug in _fetch
                if not future.done():
                    log.warning("Decodo scrape of %s timed out (>%ss) — skipped", source["link"], budget_s)
                else:
                    log.warning("Decodo scrape of %s failed: %s", source["link"], exc)
                continue
            if extract:
                extracts.append(extract)
    finally:
        executor.shutdown(wait=False, cancel_futures=True)

    log.info("Page extracts: %d/%d page(s) fetched via Decodo", len(extracts), len(candidates))
    return extracts
