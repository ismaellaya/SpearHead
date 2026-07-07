import re
import subprocess
import json
import whois
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError

from ..core.logger import get_logger

log = get_logger("whois_search")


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


class WhoisSearch:
    """
    WHOIS domain lookup tool.
    No API key required. Looks up domain registration info:
    registrant org, creation/expiry dates, registrar, nameservers.
    Always active (fail-silent on any error).
    """

    def search(self, query: str) -> list:
        """
        Look up WHOIS for the domain found in *query*.
        Returns a list with 0 or 1 {title, link, snippet, category} dict.
        """
        domain = _extract_domain(query)
        if not domain:
            log.debug("WHOIS: no domain found in '%s'", query)
            return []

        log.info("WHOIS lookup for domain: %s", domain)
        try:
            # python-whois can hang indefinitely on certain TLDs.
            # Run it in a thread with a hard timeout so it can never stall the caller.
            try:
                with ThreadPoolExecutor(max_workers=1) as _ex:
                    _future = _ex.submit(whois.whois, domain)
                    try:
                        w = _future.result(timeout=12)
                    except FuturesTimeoutError:
                        log.warning("WHOIS timed out for %s (>12s), trying CLI fallback", domain)
                        raise ValueError("Timed out")

                # Check if it actually returned meaningful data, sometimes it returns empty on timeout internally
                if not w or (not w.get("domain_name") and not w.get("creation_date")):
                    raise ValueError("Empty response from primary whois")
                    
            except Exception as e:
                log.debug("Primary WHOIS failed (%s), trying fallback CLI approach for %s", e, domain)
                # Fallback to direct CLI whois if available, which can be more robust for certain TLDs
                try:
                    import shutil
                    if not shutil.which("whois"):
                        log.debug("CLI whois not found, cannot use fallback for %s", domain)
                        return []
                        
                    result = subprocess.run(["whois", domain], capture_output=True, text=True, timeout=15)
                    stdout = result.stdout.lower()
                    
                    # Basic parsing of raw whois output as fallback
                    org_match = re.search(r'(?:registrant|org|organization)[^:]*:\s*(.+)', stdout)
                    registrar_match = re.search(r'registrar[^:]*:\s*(.+)', stdout)
                    
                    org = org_match.group(1).strip() if org_match else "Unknown"
                    registrar = registrar_match.group(1).strip() if registrar_match else "Unknown"
                    
                    return [{
                        "title": f"WHOIS: {domain} — registered by {org}",
                        "link": f"https://who.is/whois/{domain}",
                        "snippet": f"Registrant: {org} | Registrar: {registrar} | Note: Partial data via fallback lookup.",
                        "category": "DOMAIN_REGISTRATION",
                    }]
                except Exception as fallback_err:
                    log.warning("Fallback WHOIS also failed for '%s': %s", domain, fallback_err)
                    return []

            # Process successfully retrieved `w` object from python-whois
            # Registrant / org
            org = w.get("org") or w.get("registrant") or w.get("registrant_name") or "Unknown"
            if isinstance(org, list):
                org = org[0]

            # Creation date
            created = w.get("creation_date")
            if isinstance(created, list):
                created = created[0]
            created_str = created.strftime("%Y-%m-%d") if hasattr(created, "strftime") else str(created or "Unknown")

            # Expiry date
            expires = w.get("expiration_date")
            if isinstance(expires, list):
                expires = expires[0]
            expires_str = expires.strftime("%Y-%m-%d") if hasattr(expires, "strftime") else str(expires or "Unknown")

            # Registrar
            registrar = w.get("registrar") or "Unknown"
            if isinstance(registrar, list):
                registrar = registrar[0]

            # Nameservers
            ns = w.get("name_servers") or []
            if isinstance(ns, str):
                ns = [ns]
            ns_str = ", ".join(list(dict.fromkeys(str(n).lower() for n in ns))[:3]) or "Unknown"

            snippet_parts = [
                f"Registrant: {org}",
                f"Created: {created_str}",
                f"Expires: {expires_str}",
                f"Registrar: {registrar}",
                f"Nameservers: {ns_str}",
            ]

            return [{
                "title": f"WHOIS: {domain} — registered by {org}",
                "link": f"https://who.is/whois/{domain}",
                "snippet": " | ".join(snippet_parts),
                "category": "DOMAIN_REGISTRATION",
            }]

        except Exception as e:
            log.warning("WHOIS lookup failed for '%s': %s", domain, e)
            return []
