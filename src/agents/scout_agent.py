# -*- coding: utf-8 -*-
from .base_agent import BaseAgent
from ..tools.registry import ToolRegistry
from ..tools.base_tool import BaseOSINTTool, TargetType, RunContext
from ..tools.source_filters import clean_person_sources, normalize_link
from ..tools.adapters import decodo_active
from ..tools.decodo_client import DecodoClient
from ..tools.page_enricher import fetch_page_extracts
from ..core.llm_provider import LLMProvider
from ..core.graph_db import GraphDB
from ..core.config import config
from ..core.logger import get_logger
from ..core.exceptions import GraphDBConnectionError, LLMError
from concurrent.futures import ThreadPoolExecutor
import time
import yaml
import os
import json
import re
from urllib.parse import urlparse

log = get_logger("scout")

class ScoutAgent(BaseAgent):
    """Scout agent: collects publicly available, ethically-sourced
    information and summarizes it using an LLM.
    Uses ONLY Google Search (LinkedIn and Twitter scrapers have been removed).

    HIBP individual email lookup is gated by config.hibp_api_key.
    For email targets with corporate (non-generic) domains, the free
    domain-level HIBP search is always attempted even without a key.
    """

    # Generic email providers — HIBP domain search on these gives no useful signal
    # (affects millions of unrelated users, not specifically the target).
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

    def __init__(self, name: str, llm=None, db=None):
        super().__init__(name, llm=llm, db=db)
        if self.llm is None:
            self.llm = LLMProvider()
        if self.db is None:
            try:
                self.db = GraphDB(config.neo4j_uri, config.neo4j_user, config.neo4j_password)
            except GraphDBConnectionError:
                log.warning("Neo4j unavailable – Scout running without graph memory")
                self.db = None

    def _load_prompt(self):
        prompt_path = os.path.join("models", "Prompts", "system_scout.yaml")
        try:
            with open(prompt_path, "r", encoding="utf-8") as f:
                content = yaml.safe_load(f)
                if isinstance(content, dict):
                    return content.get("role", "") + "\n" + content.get("instruction", "")
                return str(content)
        except FileNotFoundError:
            log.warning("system_scout.yaml not found, using default prompt")
            return "You are a specialized OSINT researcher. Summarize the following data into a clean report."
        except yaml.YAMLError as e:
            log.warning("Failed to parse system_scout.yaml: %s", e)
            return "You are a specialized OSINT researcher. Summarize the following data into a clean report."

    def _load_dork_prompt(self):
        prompt_path = os.path.join("models", "Prompts", "system_dork_generator.yaml")
        try:
            with open(prompt_path, "r", encoding="utf-8") as f:
                content = yaml.safe_load(f)
                if isinstance(content, dict):
                    return content.get("role", "") + "\n" + content.get("instruction", "")
                return str(content)
        except FileNotFoundError:
            log.warning("system_dork_generator.yaml not found, using default prompt")
            return "You are a Google Dorking Expert. Convert the input description into a specific Google search query."
        except yaml.YAMLError as e:
            log.warning("Failed to parse system_dork_generator.yaml: %s", e)
            return "You are a Google Dorking Expert. Convert the input description into a specific Google search query."

    @staticmethod
    def _deduplicate_sources(sources: list) -> list:
        """Deduplicate OSINT sources before LLM summarization.

        Rules (applied in order):
        - Sources with `image_url` (Apify profile pics) or category='DATA_BREACH'
          are ALWAYS kept - they carry unique data not available from generic web
          results. This check runs FIRST so a Google result for the same URL never
          silently shadows an Apify result that carries a profile picture.
        - Exact-link duplicates of non-special sources are dropped.
        - Max 3 results per domain (prevents one site flooding the context).
        - Snippet prefix dedup: drop results whose first 80 chars match a
          seen snippet (skipped for special sources above).
        - Hard cap: 50 results total to limit LLM token usage.
        """
        domain_counts: dict = {}
        seen_snippets: set = set()
        seen_links: set = set()
        filtered = []
        for s in sources:
            link = s.get('link') or ''
            # Sources with unique payload (profile picture, breach record) bypass
            # ALL deduplication — evaluated BEFORE the seen_links check so that
            # an Apify result with image_url is never silently dropped because a
            # Google result for the same URL arrived first (without image_url).
            always_keep = bool(s.get('image_url')) or s.get('category') == 'DATA_BREACH'
            if not always_keep and link in seen_links:
                continue
            if not always_keep:
                domain = urlparse(link).netloc
                snippet_key = (s.get('snippet') or '')[:80].lower()
                if domain_counts.get(domain, 0) >= 3:
                    continue
                if snippet_key and snippet_key in seen_snippets:
                    continue
                domain_counts[domain] = domain_counts.get(domain, 0) + 1
                if snippet_key:
                    seen_snippets.add(snippet_key)
            filtered.append(s)
            seen_links.add(link)
        return filtered[:50]

    @staticmethod
    def _fetch_page_extracts(sources: list) -> list:
        """Fetch full-page Markdown for the top web results when Decodo is active."""
        if not decodo_active(config) or config.decodo_enrich_top_n <= 0:
            return []
        log.info("Fetching page extracts for top %d web result(s) via Decodo...", config.decodo_enrich_top_n)
        return fetch_page_extracts(
            sources,
            DecodoClient(config.decodo_api_key),
            top_n=config.decodo_enrich_top_n,
            max_chars=config.decodo_enrich_max_chars,
        )

    @staticmethod
    def _is_domain(s: str) -> bool:
        """Return True if the string looks like a domain/hostname, not a person name."""
        return '.' in s and ' ' not in s and '@' not in s

    def _parse_target(self, raw: str) -> tuple:
        """Split 'Name (context hint)' : ('Name', 'context hint').
        If no parentheses, returns (raw, '')."""
        m = re.match(r'^(.*?)\s*\(([^)]+)\)\s*$', raw.strip())
        if m:
            return m.group(1).strip(), m.group(2).strip()
        return raw.strip(), ""

    def _generate_dork(self, user_input):
        """Generates a specialized Google Dork from a natural language description."""
        log.info("Generating Google Dork for: '%s'", user_input)
        system_prompt = self._load_dork_prompt()
        try:
            # Use the LLM to convert description to Dork
            dork = self.llm.generate(user_input, system_prompt=system_prompt, temperature=0.3)

            # Check for error messages from LLMProvider
            if not dork or dork.startswith("Error generating response"):
                log.warning("LLM returned error or empty response. Falling back.")
                return user_input

            # Basic cleanup: remove markdown code blocks if present
            dork = dork.replace("```", "").strip()
            if dork:
                log.info("Dork Generated: %s", dork)
                return dork
        except LLMError as e:
            log.error("Error generating dork: %s", e)

        return user_input  # Fallback to original input

    def run(self, targets, deep_search=False, org_context=None):
        results = []
        system_prompt = self._load_prompt()

        for target in targets:
            combined_results = []

            # Parse optional context hint: "Name (hint)" -> clean_target, target_context
            clean_target, target_context = self._parse_target(target)
            if target_context:
                log.info("Target context hint detected: '%s'", target_context)

            if org_context and org_context.get("org_name"):
                log.info("Org context active: %s (%s)", org_context.get("org_name"), org_context.get("org_type", ""))

            # 0. Memory Check (Neo4j)
            db_context = ""
            if self.db:
                log.info("Checking GraphDB for target: %s...", clean_target)
                existing_node = self.db.find_node(clean_target)
                if existing_node:
                    log.info("Target found in memory: %s (ID: %s)", existing_node.get('name'), existing_node.get('id'))
                    # Extract vulnerabilities if present in properties
                    vulns = existing_node.get('properties', {}).get('vulnerabilities', [])

                    # Get existing relationships
                    relationships = self.db.get_node_relationships(existing_node.get('id'))
                    rel_str = "\n".join([f"  - {r}" for r in relationships]) if relationships else "None"

                    db_context = f"\n[MEMORY CONTEXT]: Target exists in database.\nName: {existing_node.get('name')}\nType: {existing_node.get('labels')}\nKnown Vulnerabilities: {vulns}\nExisting Relationships:\n{rel_str}\n"
                else:
                    log.info("Target not found in memory. Proceeding with fresh search.")

            # 1. Dork generation (sequential — needed for Google search)
            dork_input = clean_target + (f" ({target_context})" if target_context else "")
            search_query = self._generate_dork(dork_input)

            is_domain = self._is_domain(clean_target)

            if is_domain:
                target_type = TargetType.DOMAIN
            elif "@" in clean_target:
                target_type = TargetType.EMAIL
            else:
                target_type = TargetType.NAME

            ctx = RunContext(
                config=config,
                deep=deep_search,
                search_query=search_query,
                org_context=org_context,
            )

            # ── Build task list for parallel execution ────────────────────────
            # Each entry: (key, callable, args, kwargs)
            # org_infra_keys: those results go to org_domain_results, not combined_results
            tasks: list = []
            org_infra_keys: set = set()
            pass_timeouts: dict = {}   # key -> seconds; missing keys use the default tool budget

            # Passes 1-9: all main tools via plugin registry
            log.info("Launching OSINT tools via registry (target_type=%s, deep=%s)...", target_type, deep_search)
            for tool in ToolRegistry.get_tools(target_type, config):
                tasks.append((tool.name, tool.run, (clean_target, ctx), {}))
                pass_timeouts[tool.name] = tool.timeout_s

            # Pass 1b: Org-scoped Google searches (different query per domain)
            if org_context and org_context.get("known_domains"):
                google_tool = ToolRegistry.get_tool("google")
                if google_tool:
                    for od in list(org_context["known_domains"])[:3]:
                        od = od.strip().lower()
                        if not od or "." not in od:
                            continue
                        org_query = f'"{clean_target}" site:{od}'
                        log.info("Pass 1b: Org-scoped search -- %s", org_query)
                        org_ctx = RunContext(config=config, deep=deep_search, search_query=org_query)
                        tasks.append((f"org_search_{od}", google_tool.run, (org_query, org_ctx), {}))

            # Pass 8: Org domain infrastructure scans (results kept separate)
            if is_domain and org_context and org_context.get("known_domains"):
                infra_ctx = RunContext(config=config, deep=deep_search)
                for od in list(org_context["known_domains"])[:5]:
                    od = od.strip().lower()
                    if not od or "." not in od:
                        continue
                    log.info("Org domain scan: %s", od)
                    for prefix, tool_name in [("org_whois", "whois"), ("org_dns", "dns"), ("org_crt", "crt")]:
                        t = ToolRegistry.get_tool(tool_name)
                        if t:
                            k = f"{prefix}_{od}"
                            tasks.append((k, t.run, (od, infra_ctx), {}))
                            org_infra_keys.add(k)

            # Pass 8b: HIBP for org known_domains (person/email targets only)
            if not is_domain and org_context and org_context.get("known_domains"):
                hibp_tool = ToolRegistry.get_tool("hibp")
                if hibp_tool:
                    hibp_ctx = RunContext(config=config, deep=deep_search)
                    for od in list(org_context["known_domains"])[:3]:
                        od = od.strip().lower()
                        if not od or "." not in od:
                            continue
                        tasks.append((f"hibp_org_{od}", hibp_tool.run, (od, hibp_ctx), {}))

            # ── Execute all passes in parallel ────────────────────────────────
            org_domain_results = []
            log.info("Launching %d OSINT passes in parallel...", len(tasks))
            executor = ThreadPoolExecutor(max_workers=8, thread_name_prefix="osint")
            started = time.monotonic()
            future_to_key = {
                executor.submit(fn, *args, **kwargs): key
                for key, fn, args, kwargs in tasks
            }
            try:
                for future, key in future_to_key.items():
                    # Budgets count from launch, not from when this pass's turn comes.
                    limit = pass_timeouts.get(key, BaseOSINTTool.timeout_s)
                    remaining = max(0.0, limit - (time.monotonic() - started))
                    try:
                        items = future.result(timeout=remaining) or []
                        if items:
                            log.info("Pass '%s': %d result(s)", key, len(items))
                    except Exception as exc:
                        if not future.done():
                            log.warning("OSINT pass '%s' timed out (>%ds) — skipped", key, limit)
                        else:
                            log.warning("OSINT pass '%s' failed: %s: %s", key, type(exc).__name__, exc)
                        items = []

                    if key in org_infra_keys:
                        org_domain_results.extend(items)
                    else:
                        combined_results.extend(items)
            finally:
                # Do not block on passes that overran; their results are discarded.
                executor.shutdown(wait=False, cancel_futures=True)

            # Normalize links (tracking/session params) and, for person targets,
            # drop results that do not actually name the person.
            if is_domain or "@" in clean_target:
                combined_results = [{**r, "link": normalize_link(r.get("link") or "")} for r in combined_results]
            else:
                combined_results, irrelevant = clean_person_sources(combined_results, clean_target)
                if irrelevant:
                    log.info(
                        "Dropped %d result(s) that do not name '%s': %s",
                        len(irrelevant), clean_target,
                        "; ".join((r.get("title") or r.get("link") or "?")[:60] for r in irrelevant[:5]),
                    )

            # Deduplicate by link, domain (max 3/domain), and snippet similarity; hard cap 50
            unique_results = self._deduplicate_sources(combined_results)
            log.info("Sources after deduplication: %d (raw: %d)", len(unique_results), len(combined_results))

            # Full text of the top public pages (needs the cleaned search results first).
            page_extracts = self._fetch_page_extracts(unique_results)

            raw_data = {
                "target": clean_target,
                "target_context": target_context,
                "sources": unique_results,
                # Infrastructure data for org-owned domains. Kept separate so the
                # profiler does NOT link registrars/nameservers/CAs to the person.
                "org_domain_sources": org_domain_results,
                # Markdown extracts of the top web results (Decodo); [] when disabled.
                "page_extracts": page_extracts,
                "memory_context": db_context,
                "org_context": org_context,
            }

            # 3. Refinement using LLM (with Memory + org context)
            context_line = (
                f"\nUSER CONTEXT HINT: {target_context} - use this to disambiguate and discard results about unrelated people.\n"
                if target_context else ""
            )
            org_line = ""
            if org_context:
                org_parts = []
                if org_context.get("org_name"):
                    org_parts.append(f"Organization: {org_context['org_name']}")
                if org_context.get("org_type"):
                    org_parts.append(f"Type: {org_context['org_type']}")
                if org_context.get("known_domains"):
                    org_parts.append(f"Known domains: {', '.join(org_context['known_domains'])}")
                if org_context.get("scope_notes"):
                    org_parts.append(f"Scope: {org_context['scope_notes']}")
                if org_parts:
                    org_line = f"\nORGANIZATION CONTEXT: {'; '.join(org_parts)} - use this to identify which search results refer to the correct person. Retain ALL data that could plausibly relate to the target; only discard results that clearly belong to a completely different individual (different country, different field, different name spelling).\n"
            prompt = (
                f"Summarize and clean the following raw OSINT data for the target '{clean_target}'."
                + context_line + org_line
                + "\n" + db_context
                + "\n\nRaw Data:\n"
                # Page extracts skip the summary prompt: they are long, untrusted
                # third-party text; the Profiler gets them sanitized and capped.
                + json.dumps({k: v for k, v in raw_data.items() if k != "page_extracts"})
            )

            try:
                summary = self.llm.generate(prompt, system_prompt=system_prompt, temperature=0.3)
                raw_data["summary"] = summary
            except LLMError as e:
                log.error("Error refining data for %s: %s", target, e)
                raw_data["summary"] = "Error during refinement."

            results.append(raw_data)
        return results