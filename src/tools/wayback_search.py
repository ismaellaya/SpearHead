import re
import requests
import time

class WaybackSearch:
    WAYBACK_URL = "https://web.archive.org/cdx/search/cdx"
    SLEEP_BETWEEN_ATTEMPTS = 15
    MAX_ATTEMPTS = 3
    MAX_RESULTS = 150  # hard cap — large orgs can have 100k+ archived URLs

    def search(self, domain: str) -> list:
        print(f"   [Wayback] Searching endpoints for: {domain}")
        params = {
            "url": f"{domain}/*",
            "output": "text",
            "fl": "original",
            "collapse": "urlkey",
            "limit": self.MAX_RESULTS,
        }

        for attempt in range(1, self.MAX_ATTEMPTS + 1):
            try:
                if attempt > 1:
                    print(f"   [Wayback] Retry {attempt}/{self.MAX_ATTEMPTS} for {domain}. Waiting {self.SLEEP_BETWEEN_ATTEMPTS}s...")
                    time.sleep(self.SLEEP_BETWEEN_ATTEMPTS)

                response = requests.get(self.WAYBACK_URL, params=params, timeout=10)
                if response.status_code == 200:
                    if response.text.strip():
                        urls = list(dict.fromkeys(response.text.splitlines()))  # deduplicate preserving order
                        print(f"   [Wayback] Found {len(urls)} URLs for {domain} (capped at {self.MAX_RESULTS})")
                        return urls
                    else:
                        print(f"   [Wayback] No URLs found for {domain}")
                        return []
            except Exception as e:
                print(f"   [Wayback] Error searching {domain}: {e}")
                time.sleep(self.SLEEP_BETWEEN_ATTEMPTS)

        return []

    def search_as_osint(self, query: str) -> list:
        """
        Extract domain-like patterns from *query* and search Wayback Machine for each.
        Returns results in the standard {title, link, snippet, category} OSINT format.
        Skips gracefully if no domains are found in the query.
        """
        query = query.strip('"\'')
        domains = re.findall(
            r"(?:https?://)?(?:www\.)?([\w-]+\.[a-z]{2,}(?:\.[a-z]{2})?)",
            query,
        )
        domains = list(dict.fromkeys(domains))  # deduplicate preserving order

        if not domains:
            return []

        results = []
        for domain in domains[:2]:  # cap at 2 to avoid long delays
            urls = self.search(domain)
            if not urls:
                continue
            sample = ", ".join(urls[:5])
            results.append({
                "title": f"Wayback Machine: {len(urls)} archived pages for {domain}",
                "link": f"https://web.archive.org/web/*/{domain}/*",
                "snippet": f"Archived URLs: {sample}",
                "category": "ARCHIVED_WEB",
            })

        print(f"   [Wayback] {len(results)} OSINT entries from query domains")
        return results
