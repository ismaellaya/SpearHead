# -*- coding: utf-8 -*-
import re

import dns.resolver
import dns.exception

from ..core.logger import get_logger

log = get_logger("dns_lookup")

# MX hostname fragments → human-readable provider name
_MX_PROVIDERS = {
    "google.com": "Google Workspace",
    "googlemail.com": "Google Workspace",
    "outlook.com": "Microsoft 365",
    "protection.outlook.com": "Microsoft 365",
    "hotmail.com": "Microsoft 365",
    "zoho.com": "Zoho Mail",
    "mailgun.org": "Mailgun",
    "sendgrid.net": "SendGrid",
    "amazonses.com": "Amazon SES",
    "mimecast.com": "Mimecast",
    "protonmail.ch": "Proton Mail",
    "fastmail.com": "Fastmail",
}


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


def _identify_mx_provider(mx_records: list) -> str:
    """Map MX hostnames to a known email provider."""
    for mx in mx_records:
        mx_lower = mx.lower()
        for fragment, name in _MX_PROVIDERS.items():
            if fragment in mx_lower:
                return name
    return "Custom / Unknown"


def _query(domain: str, record_type: str) -> list:
    """Query DNS for *record_type* on *domain*. Returns list of strings."""
    try:
        answers = dns.resolver.resolve(domain, record_type, lifetime=5)
        return [str(r) for r in answers]
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer, dns.exception.Timeout,
            dns.resolver.NoNameservers, dns.exception.DNSException):
        return []


class DNSLookup:
    """
    DNS enumeration tool for OSINT.
    No API key required. Queries MX, TXT (SPF/DMARC), and A records.
    Always active (fail-silent on any error).
    """

    def search(self, query: str) -> list:
        """
        Look up DNS records for the domain found in *query*.
        Returns a list with 0 or 1 {title, link, snippet, category} dict.
        """
        domain = _extract_domain(query)
        if not domain:
            log.debug("DNS: no domain found in '%s'", query)
            return []

        log.info("DNS lookup for domain: %s", domain)
        try:
            # MX records
            mx_records = [r.split(" ", 1)[-1].rstrip(".") for r in _query(domain, "MX")]
            provider = _identify_mx_provider(mx_records)

            # TXT records — look for SPF and DMARC
            txt_records = _query(domain, "TXT")
            spf = next((r.strip('"') for r in txt_records if "v=spf1" in r.lower()), None)
            dmarc_records = _query(f"_dmarc.{domain}", "TXT")
            dmarc = next((r.strip('"') for r in dmarc_records if "v=dmarc1" in r.lower()), None)

            # A record (primary IP)
            a_records = _query(domain, "A")
            ip = a_records[0] if a_records else "Unknown"

            # Build snippet
            spf_summary = "Present" if spf else "Absent"
            if dmarc:
                # Extract policy= value
                pol_match = re.search(r"p=(\w+)", dmarc, re.IGNORECASE)
                dmarc_summary = f"Present (policy={pol_match.group(1)})" if pol_match else "Present"
            else:
                dmarc_summary = "Absent"

            mx_sample = ", ".join(mx_records[:2]) if mx_records else "None"

            snippet_parts = [
                f"Email provider: {provider}",
                f"MX: {mx_sample}",
                f"SPF: {spf_summary}",
                f"DMARC: {dmarc_summary}",
                f"IP: {ip}",
            ]

            mxtoolbox_url = f"https://mxtoolbox.com/SuperTool.aspx?action=mx%3a{domain}"
            return [{
                "title": f"DNS: {domain} — email via {provider}",
                "link": mxtoolbox_url,
                "snippet": " | ".join(snippet_parts),
                "category": "DNS_INFRASTRUCTURE",
            }]

        except Exception as e:
            log.warning("DNS lookup failed for '%s': %s", domain, e)
            return []
