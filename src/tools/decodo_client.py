# -*- coding: utf-8 -*-
"""Thin HTTP client for Decodo's Web Data API (https://data.decodo.com/v1).

Two calls are used by SpearAI:
- ``search()``  -> POST /search : parsed Google SERP (sync, sub-second).
- ``scrape_markdown()`` -> POST /scrape with ``markdown: true`` : any public
  page converted to Markdown (fewer LLM tokens than raw HTML).

Auth is ``Authorization: Bearer <API_KEY>``. Decodo bills every request except
500/524/613, so callers should never retry in a loop.
"""
import requests

DECODO_BASE_URL = "https://data.decodo.com/v1"
DEFAULT_TIMEOUT_S = 25
# /search accepts limit 1-20 (newer search ignores pagination).
SEARCH_MAX_LIMIT = 20


class DecodoError(Exception):
    """Any Decodo failure (HTTP error, failed scrape, malformed response)."""


class DecodoAuthError(DecodoError):
    """401/403: the API key is missing, invalid, or lacks access."""


class DecodoRateLimitError(DecodoError):
    """429: subscription rate limit exceeded."""


class DecodoClient:
    def __init__(self, api_key: str, timeout: float = DEFAULT_TIMEOUT_S, session=None):
        if not api_key:
            raise DecodoAuthError("Decodo API key is empty")
        self._timeout = timeout
        self._session = session or requests.Session()
        self._headers = {
            "Authorization": f"Bearer {api_key}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

    def search(self, query: str, geo: str = "", limit: int = 10) -> list:
        """Return Google organic results as a list of {title, link, description} dicts."""
        body = {"query": query, "limit": max(1, min(int(limit), SEARCH_MAX_LIMIT))}
        if geo:
            body["geo"] = geo
        data = self._post("/search", body)
        if data.get("status") == "failed":
            raise DecodoError(f"Search failed: {data.get('message') or 'no message'}")
        # Legacy search returns "organic", the newer one "search_results".
        items = data.get("organic") or data.get("search_results") or []
        return [
            {
                "title": item.get("title") or "",
                "link": item.get("link") or item.get("url") or "",
                "description": item.get("description") or item.get("desc") or "",
            }
            for item in items
            if isinstance(item, dict) and (item.get("link") or item.get("url"))
        ]

    def scrape_markdown(self, url: str) -> str:
        """Return the main content of *url* as Markdown ('' if Decodo sent nothing)."""
        body = {
            "url": url,
            "markdown": True,
            "main_content": True,       # drop nav/footer boilerplate
            # Most sites are JS apps: without rendering Decodo returns an empty
            # shell or raw HTML. Costs $0.75/1K instead of $0.50/1K.
            "headless": "html",
            "proxy_pool": "standard",   # cheapest pool; public pages only
        }
        data = self._post("/scrape", body)
        results = data.get("results") or []
        if not results or not isinstance(results[0], dict):
            return ""
        content = results[0].get("content")
        return content if isinstance(content, str) else ""

    def _post(self, path: str, body: dict) -> dict:
        try:
            resp = self._session.post(
                f"{DECODO_BASE_URL}{path}", json=body,
                headers=self._headers, timeout=self._timeout,
            )
        except requests.RequestException as exc:
            raise DecodoError(f"Network error calling Decodo {path}: {exc}") from exc

        if resp.status_code in (401, 403):
            raise DecodoAuthError(f"Decodo rejected the API key ({resp.status_code})")
        if resp.status_code == 429:
            raise DecodoRateLimitError("Decodo rate limit exceeded (429)")
        if resp.status_code != 200:
            raise DecodoError(f"Decodo {path} returned HTTP {resp.status_code}")
        try:
            data = resp.json()
        except ValueError as exc:
            raise DecodoError(f"Decodo {path} returned non-JSON body") from exc
        if not isinstance(data, dict):
            raise DecodoError(f"Decodo {path} returned unexpected JSON type")
        return data
