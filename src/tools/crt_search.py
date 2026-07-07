import re
import requests
import time

from ..core.logger import get_logger

log = get_logger("crt_search")


def _extract_domain(text: str) -> str:
    """Extract a domain name from an email address or URL in *text*."""
    text = text.strip('"\'')
    m = re.search(r"@([\w.-]+\.[a-z]{2,})", text)
    if m:
        return m.group(1)
    m = re.search(r"(?:https?://)?(?:www\.)?([\w-]+\.[a-z]{2,}(?:\.[a-z]{2})?)", text)
    if m:
        return m.group(1)
    return ""


class CRTSearch:
    """
    Certificate Transparency log search via crt.sh public API.
    No API key required. Discovers subdomains and certificate issuers
    for a given domain.
    Always active (fail-silent on timeout or error).
    """

    CRT_URL = "https://crt.sh/"

    def search(self, query: str) -> list:
        """
        Query crt.sh for SSL certificates issued to *domain* and its subdomains.
        Returns a list with 0 or 1 {title, link, snippet, category} dict.
        """
        domain = _extract_domain(query)
        if not domain:
            log.debug("CRT: no domain found in '%s'", query)
            return []

        log.info("Certificate Transparency lookup for domain: %s", domain)
        
        max_retries = 2
        for attempt in range(max_retries):
            try:
                resp = requests.get(
                    self.CRT_URL,
                    params={"q": f"%.{domain}", "output": "json"},
                    timeout=25,  # Increased from 10 to 25, crt.sh can be very slow
                    headers={"Accept": "application/json"},
                )
                if not resp.ok:
                    if resp.status_code in [502, 503, 504] and attempt < max_retries - 1:
                        log.debug("crt.sh returned HTTP %d, retrying %s...", resp.status_code, domain)
                        time.sleep(3)
                        continue
                    log.warning("crt.sh returned HTTP %d for '%s'", resp.status_code, domain)
                    return []

                # Sometimes crt.sh returns successfully but the JSON parsing fails
                # if they returned an HTML error page.
                entries = resp.json()
                break  # Success
                
            except requests.exceptions.Timeout:
                if attempt < max_retries - 1:
                    log.debug("crt.sh timed out, retrying %s...", domain)
                    time.sleep(2)
                    continue
                log.warning("crt.sh timed out for '%s' after %d attempts", domain, max_retries)
                return []
            except ValueError:  # JSON decoding failed
                log.warning("crt.sh returned invalid JSON for '%s'", domain)
                return []
            except Exception as e:
                log.warning("CRT search failed for '%s': %s", domain, e)
                return []
            if not entries:
                return []

            # Extract unique common_name / name_value entries, filter wildcards
            seen: set = set()
            subdomains: list = []
            issuers: set = set()

            for entry in entries:
                # name_value may contain newline-separated names
                names = str(entry.get("name_value", "")).split("\n")
                for name in names:
                    name = name.strip().lower()
                    if name and name not in seen and not name.startswith("*"):
                        seen.add(name)
                        subdomains.append(name)
                # Collect issuer org names
                issuer = entry.get("issuer_name", "")
                if issuer:
                    # Extract O= from issuer string
                    m = re.search(r"O=([^,]+)", issuer)
                    if m:
                        issuers.add(m.group(1).strip())

            if not subdomains:
                return []

            sample = subdomains[:8]
            issuers_str = ", ".join(list(issuers)[:3]) or "Unknown"

            return [{
                "title": f"Certificate Transparency: {len(subdomains)} subdomains found for {domain}",
                "link": f"https://crt.sh/?q=%.{domain}",
                "snippet": (
                    f"Subdomains: {', '.join(sample)}"
                    + (f" (+ {len(subdomains) - len(sample)} more)" if len(subdomains) > len(sample) else "")
                    + f" | Issuers: {issuers_str}"
                ),
                "category": "SSL_CERTIFICATE",
            }]
