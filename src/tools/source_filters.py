# -*- coding: utf-8 -*-
"""Clean-up applied to OSINT sources before they reach the Profiler.

- Link normalization: strips tracking/session query parameters so the same
  page is not stored twice (and nonces never end up as graph nodes).
- Person relevance: drops web results that do not actually name the target.
  Substring matching is not enough — "laya" is inside "malaya", a common
  Tagalog word, which let unrelated Philippine court records through.
"""
import re
import unicodedata
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

# Query parameters that never identify content: tracking, sessions, nonces.
_STRIP_PARAMS = frozenset({
    "fbclid", "gclid", "dclid", "msclkid", "igshid", "mc_cid", "mc_eid",
    "_wpnonce", "like_comment", "replytocom", "share", "ref", "ref_src",
    "sessionid", "sid", "phpsessid", "jsessionid", "trk", "trkinfo",
})
_STRIP_PREFIXES = ("utm_", "_hs", "pk_")

# Structured tool output tied to the target by construction (looked up by
# email/domain), not by free-text search — never filtered by name.
_STRUCTURED_CATEGORIES = frozenset({
    "DATA_BREACH", "EMAIL_DATA", "DNS_INFRASTRUCTURE",
    "SSL_CERTIFICATE", "DOMAIN_REGISTRATION",
})

# Name tokens shorter than this ("de", "la") are too common to identify anyone.
_MIN_TOKEN_LEN = 3


def normalize_link(link: str) -> str:
    """Drop tracking/session query params and the fragment; keep the rest."""
    if not link:
        return link
    try:
        parts = urlparse(link)
    except ValueError:
        return link
    kept = [
        (k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if k.lower() not in _STRIP_PARAMS and not k.lower().startswith(_STRIP_PREFIXES)
    ]
    return urlunparse(parts._replace(query=urlencode(kept), fragment=""))


def _fold(text: str) -> str:
    """Lowercase and strip accents ("Martínez" -> "martinez")."""
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()


def _name_tokens(name: str) -> list:
    return [t for t in re.findall(r"[a-z0-9]+", _fold(name)) if len(t) >= _MIN_TOKEN_LEN]


def is_relevant_to_person(source: dict, target_name: str) -> bool:
    """True if the source plausibly refers to the target person.

    Requires the first name token plus at least one other name token as WHOLE
    words in title/snippet/link, or a compact handle form ("ismaellaya",
    "laya.ismael", "ismael-laya") in the link. Sources carrying unique payload
    (profile picture, structured lookups) are always kept.
    """
    if source.get("image_url") or source.get("category") in _STRUCTURED_CATEGORIES:
        return True
    tokens = _name_tokens(target_name)
    if len(tokens) < 2:
        return True  # single-word targets are too ambiguous to filter safely

    link = _fold(source.get("link") or "")
    text = _fold(" ".join(str(source.get(k) or "") for k in ("title", "snippet")))
    words = set(re.findall(r"[a-z0-9]+", f"{text} {link}"))
    first, others = tokens[0], tokens[1:]
    if first in words and any(t in words for t in others):
        return True

    for other in others:
        for a, b in ((first, other), (other, first)):
            if any(f"{a}{sep}{b}" in link for sep in ("", ".", "-", "_")):
                return True
    return False


def clean_person_sources(sources: list, target_name: str) -> tuple:
    """Return (kept, dropped): sources with normalized links, minus irrelevant ones."""
    kept, dropped = [], []
    for source in sources:
        normalized = {**source, "link": normalize_link(source.get("link") or "")}
        (kept if is_relevant_to_person(normalized, target_name) else dropped).append(normalized)
    return kept, dropped
