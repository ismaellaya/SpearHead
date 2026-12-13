import os
from dataclasses import dataclass
from dotenv import load_dotenv

load_dotenv()


def _env_int(name: str, default: int) -> int:
    """Read an int env var; empty or malformed values fall back to *default* instead of crashing startup."""
    try:
        return int(os.getenv(name, "").strip() or default)
    except ValueError:
        return default


@dataclass
class Config:
    environment: str = os.getenv("ENVIRONMENT", "development")
    neo4j_uri: str = os.getenv("NEO4J_URI", "bolt://localhost:7687")
    neo4j_user: str = os.getenv("NEO4J_USER", "neo4j")
    neo4j_password: str = os.getenv("NEO4J_PASSWORD", "changeme")
    llm_provider: str = os.getenv("LLM_PROVIDER", "local")
    ollama_base_url: str = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
    ollama_model: str = os.getenv("OLLAMA_MODEL", "llama3")
    # Optional API key for Ollama Cloud (https://ollama.com). When set, requests
    # send 'Authorization: Bearer <key>' so the same provider drives cloud models
    # (e.g. gpt-oss:120b) without local GPU. Leave empty for a local Ollama.
    ollama_api_key: str = os.getenv("OLLAMA_API_KEY", "")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3-pro-preview")
    google_api_key: str = os.getenv("GOOGLE_API_KEY", "")
    anthropic_api_key: str = os.getenv("ANTHROPIC_API_KEY", "")
    anthropic_model: str = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-4-6")
    openai_api_key: str = os.getenv("OPENAI_API_KEY", "")
    openai_model: str = os.getenv("OPENAI_MODEL", "gpt-4o")
    # Optional OpenAI-compatible endpoint override (OpenRouter, Together, Groq,
    # Fireworks, DeepInfra, local vLLM...). Leave empty to use the default
    # OpenAI API. Lets the 'openai' provider drive hosted open-weight models.
    openai_base_url: str = os.getenv("OPENAI_BASE_URL", "")
    # Max output tokens per LLM call (Claude + OpenAI/OpenAI-compatible).
    # Raise it for reasoning models, whose thinking tokens count toward the limit.
    llm_max_tokens: int = int(os.getenv("LLM_MAX_TOKENS", "4096"))

    # Storage settings
    results_dir: str = os.getenv("RESULTS_DIR", "results")
    google_cse_id: str = os.getenv("GOOGLE_CSE_ID", "")

    # Optional OSINT tool API keys (pipeline works without these)
    github_token: str = os.getenv("GITHUB_TOKEN", "")
    hunter_api_key: str = os.getenv("HUNTER_API_KEY", "")
    apify_api_token: str = os.getenv("APIFY_API_TOKEN", "")
    apify_enabled: bool = os.getenv("APIFY_ENABLED", "true").lower() != "false"
    hibp_api_key: str = os.getenv("HIBP_API_KEY", "")
    # Decodo Web Data API: real Google SERP (replaces DuckDuckGo when set) and
    # full-page Markdown extracts of the top web results for the Profiler.
    decodo_api_key: str = os.getenv("DECODO_API_KEY", "")
    decodo_enabled: bool = os.getenv("DECODO_ENABLED", "true").lower() != "false"
    decodo_geo: str = os.getenv("DECODO_GEO", "")              # e.g. "Spain"; empty = Decodo default (US)
    decodo_enrich_top_n: int = _env_int("DECODO_ENRICH_TOP_N", 3)        # 0 disables page extracts
    decodo_enrich_max_chars: int = _env_int("DECODO_ENRICH_MAX_CHARS", 2000)

    # Use case selected during first-run setup (academic, red_team, blue_team, awareness, threat_intel)
    use_case: str = os.getenv("USE_CASE", "")

    # CORS — comma-separated list of allowed origins for the dashboard
    cors_origins: str = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")

    # Dashboard API key — if set, all non-health endpoints require X-Api-Key header.
    # Leave empty for local development (a CRITICAL warning is logged at startup).
    dashboard_api_key: str = os.getenv("DASHBOARD_API_KEY", "")


config = Config()
