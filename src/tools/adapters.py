# -*- coding: utf-8 -*-
from .base_tool import BaseOSINTTool, TargetType, RunContext

_GENERIC_EMAIL_DOMAINS: frozenset = frozenset({
    'gmail.com', 'googlemail.com',
    'hotmail.com', 'hotmail.es', 'hotmail.fr', 'hotmail.co.uk',
    'hotmail.it', 'hotmail.de', 'hotmail.nl', 'hotmail.pt',
    'outlook.com', 'outlook.es', 'outlook.fr', 'outlook.de',
    'live.com', 'live.es', 'live.co.uk', 'live.nl', 'live.fr',
    'yahoo.com', 'yahoo.es', 'yahoo.fr', 'yahoo.co.uk',
    'yahoo.it', 'yahoo.de', 'ymail.com',
    'icloud.com', 'me.com', 'mac.com',
    'protonmail.com', 'proton.me',
    'aol.com', 'msn.com', 'mail.com', 'gmx.com',
    'inbox.com', 'zoho.com', 'yandex.com', 'yandex.ru',
    'tutanota.com', 'fastmail.com', 'mailfence.com',
})


class GoogleAdapter(BaseOSINTTool):
    name = "google"
    description = "DuckDuckGo/Google search"
    target_types = [TargetType.ANY]
    requires_config = []

    def run(self, target: str, ctx: RunContext) -> list:
        from .google_search import GoogleSearch
        query = ctx.search_query if ctx.search_query else target
        max_r = 40 if ctx.deep else 15
        return GoogleSearch().search(query, max_results=max_r) or []


class GitHubAdapter(BaseOSINTTool):
    name = "github"
    description = "GitHub OSINT"
    target_types = [TargetType.ANY]
    requires_config = []

    def run(self, target: str, ctx: RunContext) -> list:
        from .github_osint import GitHubOSINT
        return GitHubOSINT().search(target, token=ctx.config.github_token) or []


class HunterAdapter(BaseOSINTTool):
    name = "hunter"
    description = "Hunter.io email finder"
    target_types = [TargetType.ANY]
    requires_config = ["hunter_api_key"]

    def run(self, target: str, ctx: RunContext) -> list:
        from .hunter_search import HunterSearch
        domain = HunterSearch.extract_domain_from_text(target)
        return HunterSearch().search(target, ctx.config.hunter_api_key, domain=domain) or []


class WaybackAdapter(BaseOSINTTool):
    name = "wayback"
    description = "Wayback Machine OSINT"
    target_types = [TargetType.DOMAIN]
    requires_config = []

    def run(self, target: str, ctx: RunContext) -> list:
        from .wayback_search import WaybackSearch
        query = ctx.search_query if ctx.search_query else target
        return WaybackSearch().search_as_osint(query) or []


class WhoisAdapter(BaseOSINTTool):
    name = "whois"
    description = "WHOIS domain information"
    target_types = [TargetType.DOMAIN]
    requires_config = []

    def run(self, target: str, ctx: RunContext) -> list:
        from .whois_search import WhoisSearch
        return WhoisSearch().search(target) or []


class DNSAdapter(BaseOSINTTool):
    name = "dns"
    description = "DNS lookup"
    target_types = [TargetType.DOMAIN]
    requires_config = []

    def run(self, target: str, ctx: RunContext) -> list:
        from .dns_lookup import DNSLookup
        return DNSLookup().search(target) or []


class CRTAdapter(BaseOSINTTool):
    name = "crt"
    description = "Certificate Transparency (crt.sh)"
    target_types = [TargetType.DOMAIN]
    requires_config = []

    def run(self, target: str, ctx: RunContext) -> list:
        from .crt_search import CRTSearch
        return CRTSearch().search(target) or []


class HIBPAdapter(BaseOSINTTool):
    name = "hibp"
    description = "Have I Been Pwned breach check"
    target_types = [TargetType.EMAIL, TargetType.DOMAIN]
    requires_config = []

    def run(self, target: str, ctx: RunContext) -> list:
        from .hibp_search import HIBPSearch
        h = HIBPSearch()
        if "@" in target:
            if ctx.config.hibp_api_key:
                results = h.search_email(target, ctx.config.hibp_api_key) or []
                results += h.search_pastes(target, ctx.config.hibp_api_key) or []
                return results
            email_domain = target.split("@")[-1].lower()
            if email_domain not in _GENERIC_EMAIL_DOMAINS:
                return h.search_domain(email_domain) or []
            return []
        return h.search_domain(target) or []


class ApifyAdapter(BaseOSINTTool):
    name = "apify"
    description = "Apify social media scraping"
    target_types = [TargetType.ANY]
    requires_config = ["apify_api_token"]
    # Apify actors start a cloud container per run; they need longer than plain APIs.
    timeout_s = 90

    def is_available(self, config) -> bool:
        return bool(config.apify_api_token) and config.apify_enabled

    def run(self, target: str, ctx: RunContext) -> list:
        from .apify_search import ApifySearch
        return ApifySearch().search(target, ctx.config.apify_api_token) or []


def _register_builtin_tools() -> None:
    from .registry import ToolRegistry
    for cls in [
        GoogleAdapter, GitHubAdapter, HunterAdapter, WaybackAdapter,
        WhoisAdapter, DNSAdapter, CRTAdapter, HIBPAdapter, ApifyAdapter,
    ]:
        ToolRegistry.register(cls())
