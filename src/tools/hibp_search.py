"""HaveIBeenPwned domain breach search.

Uses the public GET /api/v3/breaches?domain={domain} endpoint which does NOT
require an API key — it returns aggregate breach metadata for a corporate domain,
not individual account lookups (those would require a paid key).

This is a domain-only tool: run it against the target's company domain, not
against individual email addresses.
"""
import requests
from ..core.logger import get_logger

log = get_logger("hibp")

_HEADERS = {
    "User-Agent": "SpearHead-Research-Tool/1.0",
}

_PASTE_SOURCE_URLS: dict = {
    "Pastebin": "https://pastebin.com/",
    "Pastie":   "http://pastie.org/",
    "Slexy":    "https://slexy.org/view/",
}


class HIBPSearch:
    BASE_URL = "https://haveibeenpwned.com/api/v3"
    TIMEOUT = 10

    def search_domain(self, domain: str) -> list:
        """Return OSINT-format dicts for every known data breach that
        affected *domain*.  Returns [] on error or no results.

        Each result:  {title, link, snippet, category='DATA_BREACH'}
        """
        try:
            resp = requests.get(
                f"{self.BASE_URL}/breaches",
                params={"domain": domain},
                headers=_HEADERS,
                timeout=self.TIMEOUT,
            )
            if resp.status_code == 404:
                return []
            resp.raise_for_status()
            breaches = resp.json()
            if not isinstance(breaches, list):
                return []

            results = []
            for b in breaches:
                name       = b.get("Name", "")
                title_str  = b.get("Title", name)
                date       = b.get("BreachDate", "unknown date")
                pwn_count  = b.get("PwnCount", 0)
                data_classes = ", ".join(b.get("DataClasses", [])) or "unknown data types"
                verified   = b.get("IsVerified", False)

                snippet = (
                    f"Breach date: {date}. "
                    f"Compromised accounts: {pwn_count:,}. "
                    f"Exposed data types: {data_classes}. "
                    f"Verified: {'yes' if verified else 'no'}."
                )
                results.append({
                    "title": f"[DATA BREACH] {title_str} — {domain}",
                    "link":  f"https://haveibeenpwned.com/PwnedWebsites#{name}",
                    "snippet": snippet,
                    "category": "DATA_BREACH",
                })

            if results:
                log.info("HIBP: %d breach(es) found for domain '%s'", len(results), domain)
            return results

        except requests.exceptions.HTTPError as exc:
            if exc.response is not None and exc.response.status_code == 429:
                log.warning("HIBP rate-limited for '%s' — skipping", domain)
            else:
                log.warning("HIBP HTTP error for '%s': %s", domain, exc)
            return []
        except requests.RequestException as exc:
            log.warning("HIBP request failed for '%s': %s", domain, exc)
            return []

    def search_email(self, email: str, api_key: str) -> list:
        """Return OSINT-format dicts for every breach containing *email*.
        Requires a paid HIBP API key passed in the hibp-api-key header.
        Returns [] on 404 (not pwned), auth errors, or network failures.
        """
        try:
            resp = requests.get(
                f"{self.BASE_URL}/breachedaccount/{requests.utils.quote(email, safe='')}",
                params={"truncateResponse": "false"},
                headers={**_HEADERS, "hibp-api-key": api_key},
                timeout=self.TIMEOUT,
            )
            if resp.status_code == 404:
                log.info("HIBP: '%s' not found in any breach", email)
                return []
            if resp.status_code == 401:
                log.warning("HIBP: invalid API key")
                return []
            if resp.status_code == 403:
                log.warning("HIBP: forbidden (missing user-agent or unauthorized)")
                return []
            resp.raise_for_status()
            breaches = resp.json()
            if not isinstance(breaches, list):
                return []

            results = []
            for b in breaches:
                name        = b.get("Name", "")
                title_str   = b.get("Title", name)
                date        = b.get("BreachDate", "unknown")
                pwn_count   = b.get("PwnCount", 0)
                data_classes = ", ".join(b.get("DataClasses", [])) or "unknown data types"
                verified    = b.get("IsVerified", False)
                snippet = (
                    f"Account '{email}' confirmed in this breach. "
                    f"Breach date: {date}. "
                    f"Total accounts affected: {pwn_count:,}. "
                    f"Exposed data: {data_classes}. "
                    f"Verified: {'yes' if verified else 'no'}."
                )
                results.append({
                    "title":    f"[DATA BREACH] {title_str} — account confirmed",
                    "link":     f"https://haveibeenpwned.com/PwnedWebsites#{name}",
                    "snippet":  snippet,
                    "category": "DATA_BREACH",
                })

            if results:
                log.info("HIBP: %d breach(es) confirmed for '%s'", len(results), email)
            return results

        except requests.exceptions.HTTPError as exc:
            code = exc.response.status_code if exc.response is not None else "?"
            if code == 429:
                retry = exc.response.headers.get("retry-after", "?")
                log.warning("HIBP rate-limited for '%s' — retry after %s s", email, retry)
            else:
                log.warning("HIBP HTTP %s for '%s': %s", code, email, exc)
            return []
        except requests.RequestException as exc:
            log.warning("HIBP email search failed for '%s': %s", email, exc)
            return []

    def search_pastes(self, email: str, api_key: str) -> list:
        """Return OSINT-format dicts for every paste containing *email*.
        Requires a paid HIBP API key.
        """
        try:
            resp = requests.get(
                f"{self.BASE_URL}/pasteaccount/{requests.utils.quote(email, safe='')}",
                headers={**_HEADERS, "hibp-api-key": api_key},
                timeout=self.TIMEOUT,
            )
            if resp.status_code == 404:
                return []
            if resp.status_code in (401, 403):
                return []
            resp.raise_for_status()
            pastes = resp.json()
            if not isinstance(pastes, list):
                return []

            results = []
            for p in pastes:
                source     = p.get("Source", "Unknown")
                paste_id   = p.get("Id", "")
                title      = p.get("Title") or f"Paste {paste_id}"
                date       = p.get("Date", "unknown date")[:10] if p.get("Date") else "unknown"
                email_count = p.get("EmailCount", 0)
                base_url   = _PASTE_SOURCE_URLS.get(source, "https://haveibeenpwned.com/")
                paste_url  = f"{base_url}{paste_id}" if paste_id else base_url
                snippet = (
                    f"Email address found in public paste on {source}. "
                    f"Posted: {date}. Other emails in this paste: {email_count}."
                )
                results.append({
                    "title":    f"[PASTE] {title} — {source}",
                    "link":     paste_url,
                    "snippet":  snippet,
                    "category": "DATA_BREACH",
                })

            if results:
                log.info("HIBP: %d paste(s) found for '%s'", len(results), email)
            return results

        except requests.RequestException as exc:
            log.warning("HIBP paste search failed for '%s': %s", email, exc)
            return []
