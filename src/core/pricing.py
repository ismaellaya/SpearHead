# -*- coding: utf-8 -*-
"""Model pricing (USD per 1M tokens) resolved from live, community-maintained catalogs.

Lookup order for a (model, provider) pair:
  1. Local providers (Ollama) are free.
  2. Live catalogs, cached on disk for 24 h:
       - LiteLLM's model_prices_and_context_window.json (native IDs such as
         "gpt-4o" or "claude-sonnet-4-6")
       - OpenRouter's public /api/v1/models ("vendor/model" IDs)
     Models routed through OpenRouter try its catalog first: that is the
     price actually charged.
  3. STATIC_PRICING, a small offline fallback (no network and no cache).

New models therefore get a price without code changes. Unknown models
report pricing_known=False instead of a wrong number.
"""
import json
import os
import re
import threading
import time
from typing import Optional

import requests

from .config import config
from .logger import get_logger

log = get_logger("pricing")

LITELLM_PRICES_URL = (
    "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json"
)
OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models"
CACHE_TTL_SECONDS = 24 * 3600
FETCH_TIMEOUT_SECONDS = 8

# Offline fallback only. USD per 1M tokens: model_id -> (input, output).
STATIC_PRICING: dict[str, tuple[float, float]] = {
    "gemini-3.1-pro-preview":   (2.00, 12.00),
    "gemini-3-pro-preview":     (2.00, 12.00),
    "gemini-3-flash-preview":   (0.10, 0.40),
    "gemini-2.5-pro":           (1.25, 10.00),
    "gemini-2.5-flash":         (0.30, 2.50),
    "gpt-4.1":                  (2.00, 8.00),
    "gpt-4.1-mini":             (0.40, 1.60),
    "gpt-4o":                   (2.50, 10.00),
    "gpt-4o-mini":              (0.15, 0.60),
    "claude-sonnet-4-6":        (3.00, 15.00),
    "claude-sonnet-4-5":        (3.00, 15.00),
    "claude-haiku-4-5":         (1.00, 5.00),
}

# provider -> (LiteLLM key prefix, OpenRouter vendor) for translating native IDs
_PROVIDER_PREFIXES = {
    "gemini": ("gemini", "google"),
    "claude": ("anthropic", "anthropic"),
    "openai": ("openai", "openai"),
}
_LOCAL_PROVIDERS = {"ollama", "local"}

_catalogs: Optional[dict] = None   # {"litellm": {...}, "openrouter": {...}}
_catalogs_loaded_at = 0.0
_lock = threading.Lock()


def _cache_path() -> str:
    return os.path.join(config.results_dir, "pricing_cache.json")


def _fetch_litellm() -> dict:
    resp = requests.get(LITELLM_PRICES_URL, timeout=FETCH_TIMEOUT_SECONDS)
    resp.raise_for_status()
    prices = {}
    for model_id, entry in resp.json().items():
        if not isinstance(entry, dict):
            continue
        try:
            prices[model_id] = (
                float(entry["input_cost_per_token"]) * 1_000_000,
                float(entry["output_cost_per_token"]) * 1_000_000,
            )
        except (KeyError, TypeError, ValueError):
            continue
    return prices


def _fetch_openrouter() -> dict:
    resp = requests.get(OPENROUTER_MODELS_URL, timeout=FETCH_TIMEOUT_SECONDS)
    resp.raise_for_status()
    prices = {}
    for entry in resp.json().get("data", []):
        pricing = entry.get("pricing") or {}
        try:
            prices[entry["id"]] = (
                float(pricing["prompt"]) * 1_000_000,
                float(pricing["completion"]) * 1_000_000,
            )
        except (KeyError, TypeError, ValueError):
            continue
    return prices


def _read_disk_cache() -> dict:
    try:
        with open(_cache_path(), "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _write_disk_cache(data: dict) -> None:
    try:
        os.makedirs(config.results_dir, exist_ok=True)
        with open(_cache_path(), "w", encoding="utf-8") as f:
            json.dump(data, f)
    except OSError as e:
        log.warning("Could not write pricing cache: %s", e)


def _load_catalogs() -> dict:
    """Catalogs from memory, else disk (if fresh), else network; stale data beats none."""
    global _catalogs, _catalogs_loaded_at
    with _lock:
        if _catalogs is not None and time.time() - _catalogs_loaded_at < CACHE_TTL_SECONDS:
            return _catalogs

        disk = _read_disk_cache()
        fetched_at = disk.get("fetched_at", 0)
        catalogs = {name: {k: tuple(v) for k, v in disk.get(name, {}).items()}
                    for name in ("litellm", "openrouter")}

        if time.time() - fetched_at >= CACHE_TTL_SECONDS:
            refreshed = False
            for name, fetch in (("litellm", _fetch_litellm), ("openrouter", _fetch_openrouter)):
                try:
                    catalogs[name] = fetch()
                    refreshed = True
                except (requests.RequestException, ValueError) as e:
                    log.warning("Could not refresh %s pricing (using cached data if any): %s", name, e)
            if refreshed:
                fetched_at = time.time()
                _write_disk_cache({"fetched_at": fetched_at, **catalogs})

        _catalogs = catalogs
        # Retry the network after the TTL even if this attempt failed.
        _catalogs_loaded_at = time.time()
        return _catalogs


def _dotted(model: str) -> str:
    """Anthropic-style version dashes -> OpenRouter dots ("sonnet-4-6" -> "sonnet-4.6")."""
    return re.sub(r"(\d)-(\d)", r"\1.\2", model)


def _routed_via_openrouter(provider: str) -> bool:
    return provider == "openai" and "openrouter.ai" in (config.openai_base_url or "")


def _static_price(model: str) -> Optional[tuple]:
    if model in STATIC_PRICING:
        return STATIC_PRICING[model]
    # Versioned IDs ("gpt-4o-mini-2024-07-18"): longest matching prefix wins,
    # so "gpt-4o-mini-…" never falls back to the "gpt-4o" price.
    matches = [k for k in STATIC_PRICING if model.startswith(k)]
    return STATIC_PRICING[max(matches, key=len)] if matches else None


def get_price(model: str, provider: str = "") -> tuple:
    """((input_per_1m, output_per_1m) or None, source name)."""
    if provider in _LOCAL_PROVIDERS:
        return (0.0, 0.0), "local"

    catalogs = _load_catalogs()
    litellm_prefix, or_vendor = _PROVIDER_PREFIXES.get(provider, ("", ""))
    litellm_ids = [model] + ([f"{litellm_prefix}/{model}"] if litellm_prefix else []) + [f"openrouter/{model}"]
    or_ids = [model] if "/" in model else []
    if or_vendor and "/" not in model:
        or_ids += [f"{or_vendor}/{model}", f"{or_vendor}/{_dotted(model)}"]

    lookups = [("litellm", litellm_ids), ("openrouter", or_ids)]
    if _routed_via_openrouter(provider) or "/" in model:
        lookups.reverse()
    for source, ids in lookups:
        for model_id in ids:
            price = catalogs[source].get(model_id)
            if price is not None:
                return price, source

    price = _static_price(model)
    return (price, "static") if price else (None, "unknown")


def compute_cost(model: str, prompt_tokens: int, completion_tokens: int, provider: str = "") -> dict:
    """Cost breakdown for a token count. Keys match the previous llm_provider API."""
    price, source = get_price(model, provider)
    if price is None:
        return {
            "model": model,
            "input_cost_usd": None,
            "output_cost_usd": None,
            "total_cost_usd": None,
            "pricing_known": False,
            "source": source,
        }
    input_cost = prompt_tokens / 1_000_000 * price[0]
    output_cost = completion_tokens / 1_000_000 * price[1]
    return {
        "model": model,
        "input_cost_usd": round(input_cost, 6),
        "output_cost_usd": round(output_cost, 6),
        "total_cost_usd": round(input_cost + output_cost, 6),
        "pricing_known": True,
        "source": source,
    }
