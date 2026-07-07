# -*- coding: utf-8 -*-
import re
import requests


class HunterSearch:
    """
    Email finder using Hunter.io API.
    Free tier: 25 email-finder requests/month.
    Requires HUNTER_API_KEY to be configured.
    """

    BASE_URL = "https://api.hunter.io/v2"

    def search(self, full_name: str, api_key: str, domain: str = "") -> list:
        """
        Search Hunter.io for email addresses associated with *full_name*.
        Optionally restricted to *domain*.
        Returns list of {title, link, snippet, category} dicts.
        """
        if not api_key:
            return []

        results = []

        # 1. Email Finder (name + domain → single best email)
        try:
            params: dict = {"full_name": full_name, "api_key": api_key}
            if domain:
                params["domain"] = domain

            resp = requests.get(
                f"{self.BASE_URL}/email-finder", params=params, timeout=10
            )

            if resp.status_code == 401:
                print("   [Hunter.io] Invalid API key — skipping")
                return []
            if resp.status_code == 429:
                print("   [Hunter.io] Monthly quota exhausted — skipping")
                return []
            if not resp.ok:
                print(f"   [Hunter.io] Email-finder failed: HTTP {resp.status_code}")
            else:
                data = resp.json().get("data", {})
                email = data.get("email")
                score = data.get("score", 0)
                if email:
                    parts = [f"Email: {email}", f"Confidence: {score}%"]
                    first = data.get("first_name", "")
                    last = data.get("last_name", "")
                    if first or last:
                        parts.append(f"Name: {first} {last}".strip())
                    if domain:
                        parts.append(f"Domain: {domain}")

                    results.append({
                        "title": f"Hunter.io Email Finder: {email}",
                        "link": (
                            f"https://hunter.io/email-finder/"
                            f"{full_name.lower().replace(' ', '-')}"
                        ),
                        "snippet": " | ".join(parts),
                        "category": "EMAIL_DATA",
                    })

        except Exception as e:
            print(f"   [Hunter.io] Email-finder error for '{full_name}': {e}")

        # 2. Domain Search (if domain available — lists known emails at that domain)
        if domain:
            results.extend(self._domain_search(domain, api_key))

        print(f"   [Hunter.io] {len(results)} results for '{full_name}'")
        return results

    def _domain_search(self, domain: str, api_key: str) -> list:
        """List known email addresses at *domain* to reveal naming patterns."""
        try:
            resp = requests.get(
                f"{self.BASE_URL}/domain-search",
                params={"domain": domain, "api_key": api_key, "limit": 5},
                timeout=10,
            )
            if not resp.ok:
                return []

            data = resp.json().get("data", {})
            emails = data.get("emails", [])
            if not emails:
                return []

            email_list = [e.get("value", "") for e in emails[:5] if e.get("value")]
            pattern = data.get("pattern", "")

            parts = [f"Emails at {domain}: {', '.join(email_list[:3])}"]
            if pattern:
                parts.append(f"Pattern: {pattern}")

            return [{
                "title": f"Hunter.io Domain Search: {domain} ({len(emails)} addresses found)",
                "link": f"https://hunter.io/domain-search/{domain}",
                "snippet": " | ".join(parts),
                "category": "EMAIL_DATA",
            }]
        except Exception:
            return []

    @staticmethod
    def extract_domain_from_text(text: str) -> str:
        """Extract a domain name from an email address or URL found in *text*."""
        # Match email domain
        m = re.search(r"@([\w.-]+\.[a-z]{2,})", text)
        if m:
            return m.group(1)
        # Match bare domain / URL
        m = re.search(r"(?:https?://)?(?:www\.)?([\w-]+\.[\w.]{2,})", text)
        if m:
            return m.group(1)
        return ""
