# -*- coding: utf-8 -*-
"""Google SERP via Decodo /search, filtered exactly like the DuckDuckGo backend."""
from ..core.logger import get_logger
from .decodo_client import SEARCH_MAX_LIMIT, DecodoClient, DecodoError
from .google_search import GoogleSearch

log = get_logger("decodo_search")


class DecodoSearch:
    def __init__(self, client: DecodoClient, geo: str = ""):
        self._client = client
        self._geo = geo
        self._filters = GoogleSearch()

    def search(self, query: str, max_results: int = 15) -> list:
        """Return [{title, link, snippet, category}] or [] on any Decodo failure."""
        final_query = GoogleSearch.prepare_query(query)
        try:
            # Ask for the max: the identity/noise filters drop part of the SERP.
            items = self._client.search(final_query, geo=self._geo, limit=SEARCH_MAX_LIMIT)
        except DecodoError as exc:
            log.warning("Decodo search failed for '%s': %s", final_query, exc)
            return []

        raw = [{"title": i["title"], "href": i["link"], "body": i["description"]} for i in items]
        results = self._filters.format_results(raw, query)[:max_results]
        log.info("Decodo search '%s': %d raw, %d kept", final_query, len(items), len(results))
        return results
