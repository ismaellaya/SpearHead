# -*- coding: utf-8 -*-
"""
SPEARHEAD FastAPI Backend
========================
Provides REST API and WebSocket endpoints for the SPEARHEAD Dashboard.
"""

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Response, Security, Depends, Query
from fastapi.security import APIKeyHeader
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, field_validator, Field
from typing import List, Optional
import hmac
import asyncio
import json
import os
import pathlib
import glob
import re
import csv
import io
import zipfile
import xml.etree.ElementTree as ET
from collections import deque
from datetime import datetime
import time
import threading
from urllib.parse import urlparse
from queue import Queue
import requests

from .core.config import config
from .core.graph_db import GraphDB, source_context_for
from .core.logger import get_logger, setup_logging, set_log_sink
from .core.exceptions import GraphDBConnectionError, GraphDBQueryError
from .core.use_case import USE_CASES, USE_CASE_OPTIONS, get_use_case, is_setup_complete
from .defenses.detector import SpearDetector

log = get_logger("api")

# ============================================================================
# Validation Constants
# ============================================================================

MAX_TARGETS_PER_RUN   = 10
MAX_TARGET_LENGTH     = 300
MAX_CYPHER_LENGTH     = 2000
MAX_EMAIL_BYTES       = 102_400   # 100 KB
_FORBIDDEN_TARGET_RE  = re.compile(
    r'(<script|javascript:|MATCH\s*\(|DROP\s+|DELETE\s+|\$\{|#\{)', re.IGNORECASE
)

def _validate_target_str(target: str) -> str:
    target = target.strip()
    if not target:
        raise ValueError("Target cannot be empty")
    if len(target) > MAX_TARGET_LENGTH:
        raise ValueError(f"Target too long (max {MAX_TARGET_LENGTH} chars)")
    if _FORBIDDEN_TARGET_RE.search(target):
        raise ValueError("Target contains forbidden pattern")
    return target

# ============================================================================
# Rate Limiter (sliding window, no external deps)
# ============================================================================

class SimpleRateLimiter:
    """Thread-safe sliding-window rate limiter keyed by endpoint name."""

    def __init__(self, max_calls: int, period_seconds: float):
        self.max_calls = max_calls
        self.period = period_seconds
        self._calls: deque = deque()
        self._lock = threading.Lock()

    def is_allowed(self) -> bool:
        now = time.monotonic()
        with self._lock:
            cutoff = now - self.period
            while self._calls and self._calls[0] < cutoff:
                self._calls.popleft()
            if len(self._calls) < self.max_calls:
                self._calls.append(now)
                return True
            return False

# Per-endpoint limiters
_query_limiter       = SimpleRateLimiter(max_calls=20, period_seconds=60)   # 20 queries/min
_email_limiter       = SimpleRateLimiter(max_calls=10, period_seconds=60)   # 10 analyses/min
_pipeline_limiter    = SimpleRateLimiter(max_calls=5,  period_seconds=60)   # 5 pipeline starts/min

# Lazy singleton for SpearDetector — avoids recompiling ~100 regexes on every request.
_detector_instance: Optional["SpearDetector"] = None

def _get_detector() -> "SpearDetector":
    global _detector_instance
    if _detector_instance is None:
        _detector_instance = SpearDetector()
    return _detector_instance
_destructive_limiter = SimpleRateLimiter(max_calls=3,  period_seconds=60)   # 3 destructive ops/min

def _safe_error(e: Exception) -> str:
    """Return a generic error message for HTTP responses — never expose raw exception text."""
    if isinstance(e, (GraphDBConnectionError, GraphDBQueryError)):
        return str(e)  # our own typed errors are already safe
    return "An internal error occurred. Check server logs for details."

# ============================================================================
# API Key Authentication
# ============================================================================

_api_key_header = APIKeyHeader(name="X-Api-Key", auto_error=False)

async def verify_api_key(api_key: Optional[str] = Security(_api_key_header)) -> None:
    """Validate the X-Api-Key header against DASHBOARD_API_KEY.

    If DASHBOARD_API_KEY is not configured the check is skipped (open access,
    a CRITICAL warning is emitted at startup). This preserves the local-dev DX
    while protecting deployments that set the key.
    """
    expected = config.dashboard_api_key
    if not expected:
        return  # No key configured — open access (warning logged at startup)
    if not api_key or not hmac.compare_digest(api_key, expected):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")

# ============================================================================
# App Initialization
# ============================================================================

setup_logging()

app = FastAPI(
    title="SPEARHEAD API",
    description="Backend API for SPEARHEAD Offensive Security Dashboard",
    version="1.0.0"
)

# CORS configuration — reads from CORS_ORIGINS env var (comma-separated)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in config.cors_origins.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── API key middleware ────────────────────────────────────────────────────────
# Routes exempt from auth (always public)
_PUBLIC_PATHS = {"/", "/health", "/proxy-image"}

from fastapi import Request as _Request
from fastapi.responses import JSONResponse as _JSONResponse

@app.middleware("http")
async def api_key_middleware(request: _Request, call_next):
    """Enforce X-Api-Key on all non-public routes when DASHBOARD_API_KEY is set."""
    if config.dashboard_api_key and request.url.path not in _PUBLIC_PATHS:
        api_key = request.headers.get("X-Api-Key") or request.query_params.get("api_key")
        if not api_key or not hmac.compare_digest(api_key, config.dashboard_api_key):
            return _JSONResponse(status_code=401, content={"detail": "Invalid or missing API key"})
    return await call_next(request)

import logging as _logging
_startup_log = _logging.getLogger("api")

# Log a CRITICAL warning at startup if no API key is configured
if not config.dashboard_api_key:
    _startup_log.critical(
        "DASHBOARD_API_KEY is not set — the API is open to anyone who can reach port 8000. "
        "Set DASHBOARD_API_KEY in your .env for production deployments."
    )

# Startup config validation — surface a bad .env immediately instead of failing
# deep inside a pipeline run.
if config.neo4j_password == "changeme" and config.environment != "development":
    _startup_log.critical(
        "NEO4J_PASSWORD is still the default 'changeme' outside a development "
        "environment (ENVIRONMENT=%s). Set a strong NEO4J_PASSWORD in your .env.",
        config.environment,
    )

_VALID_LLM_PROVIDERS = {"local", "ollama", "gemini", "claude", "openai"}
if config.llm_provider not in _VALID_LLM_PROVIDERS:
    _startup_log.warning(
        "LLM_PROVIDER=%r is not one of %s — LLM calls will fail at runtime with NotImplementedError.",
        config.llm_provider, sorted(_VALID_LLM_PROVIDERS),
    )
else:
    _provider_key_present = {
        "local": bool(config.ollama_base_url),
        "ollama": bool(config.ollama_base_url),
        "gemini": bool(config.gemini_api_key),
        "claude": bool(config.anthropic_api_key),
        "openai": bool(config.openai_api_key),
    }
    if not _provider_key_present[config.llm_provider]:
        _startup_log.warning(
            "LLM_PROVIDER=%r is selected but its required credential/URL is not configured — "
            "LLM calls will fail at runtime.", config.llm_provider,
        )

# Premium reporting routes — only available if spearhead-pro is installed
try:
    from spearhead_pro import report_router, init_report_routes
    init_report_routes(config.results_dir)
    app.include_router(report_router)
    _REPORTS_AVAILABLE = True
except ImportError:
    _REPORTS_AVAILABLE = False

# ============================================================================
# Global State Management
# ============================================================================

def _empty_token_usage(provider: str = "") -> dict:
    """Per-run token/cost accumulator streamed to the dashboard.

    total.cost_usd sums the per-phase costs; cost_known turns False as soon as
    one phase used a model whose price could not be resolved.
    """
    return {
        "phases": {},
        "total": {"prompt": 0, "completion": 0, "total": 0, "cost_usd": 0.0},
        "cost_known": True,
        "provider": provider,
    }


class PipelineState:
    """Manages the global state of pipeline execution."""
    def __init__(self):
        self._lock = threading.Lock()
        self.is_running = False
        self.cancel_requested = False
        self.current_phase = 0
        self.total_phases = 5
        self.logs: deque = deque(maxlen=2000)
        self.log_queue: Queue = Queue()
        self.streaming_queue: Queue = Queue()
        self.results = None
        self.report_filename: Optional[str] = None
        self.error = None
        self.websocket_clients: List[WebSocket] = []
        # Batch processing state
        self.batch_info: dict = {}
        # Token usage tracking: keyed by phase number
        self.token_usage: dict = _empty_token_usage()

    def reset(self):
        with self._lock:
            self.is_running = False
            self.cancel_requested = False
            self.current_phase = 0
            self.logs = deque(maxlen=2000)
            self.streaming_queue = Queue()
            self.results = None
            self.report_filename = None
            self.error = None
            self.batch_info = {}
            self.token_usage = _empty_token_usage(config.llm_provider)

    def get_snapshot(self) -> dict:
        """Return a consistent snapshot of the current state."""
        with self._lock:
            return {
                "is_running": self.is_running,
                "current_phase": self.current_phase,
                "total_phases": self.total_phases,
                "logs": list(self.logs)[-100:],
                "results": self.results,
                "report_filename": self.report_filename,
                "error": self.error,
                "batch_info": self.batch_info,
                "token_usage": self.token_usage,
            }

    def ingest_log(self, message: str) -> None:
        """Receive a formatted log message from the logging system."""
        with self._lock:
            self.logs.append(message)
            # Update phase based on log content
            if "Phase 1:" in message:
                self.current_phase = 1
            elif "Phase 2:" in message:
                self.current_phase = 2
            elif "Phase 3:" in message:
                self.current_phase = 3
            elif "Phase 4:" in message:
                self.current_phase = 4
            elif "Phase 5:" in message:
                self.current_phase = 5

            # Parse structured token usage lines: PHASE_TOKENS|phase|agent|prompt|completion|total[|cost]
            # cost is a USD float, or "?" when the model's price is unknown.
            if "PHASE_TOKENS|" in message:
                try:
                    token_part = message.split("PHASE_TOKENS|")[1]
                    parts = token_part.strip().split("|")
                    if len(parts) < 5:
                        log.warning("Malformed PHASE_TOKENS line (expected 5 parts, got %d): %s", len(parts), message)
                    else:
                        phase_id = int(parts[0])
                        agent_name = parts[1]
                        prompt_t = int(parts[2])
                        completion_t = int(parts[3])
                        total_t = int(parts[4])
                        raw_cost = parts[5].strip() if len(parts) > 5 else "?"
                        cost = None if raw_cost == "?" else float(raw_cost)
                        self.token_usage["phases"][str(phase_id)] = {
                            "agent": agent_name,
                            "prompt": prompt_t,
                            "completion": completion_t,
                            "total": total_t,
                            "cost_usd": cost,
                        }
                        self.token_usage["total"]["prompt"] += prompt_t
                        self.token_usage["total"]["completion"] += completion_t
                        self.token_usage["total"]["total"] += total_t
                        if cost is None:
                            self.token_usage["cost_known"] = False
                        else:
                            self.token_usage["total"]["cost_usd"] += cost
                        self.token_usage["provider"] = config.llm_provider
                except (ValueError, IndexError) as e:
                    log.warning("Failed to parse PHASE_TOKENS: %s — %s", e, message)

        self.log_queue.put(message)

    def ingest_llm_token(self, token: str) -> None:
        """Receive a streaming LLM token and forward it to WebSocket clients."""
        self.streaming_queue.put(token)

pipeline_state = PipelineState()

# Wire up the logging system: every log message is forwarded to PipelineState
set_log_sink(pipeline_state.ingest_log)

# Shared Neo4j connection (reuses driver's built-in connection pool)
_shared_db: Optional[GraphDB] = None
_db_lock = threading.Lock()
_db_last_attempt: float = 0.0
_DB_RETRY_COOLDOWN = 30.0  # seconds between reconnection attempts when Neo4j is down

def get_db() -> GraphDB:
    """Return a shared GraphDB instance, creating it on first call.
    When the connection fails, retries at most once every _DB_RETRY_COOLDOWN seconds
    to avoid flooding logs during outages."""
    global _shared_db, _db_last_attempt
    with _db_lock:
        if _shared_db is not None and _shared_db._driver is not None:
            return _shared_db
        now = time.time()
        if now - _db_last_attempt < _DB_RETRY_COOLDOWN:
            raise GraphDBConnectionError("Neo4j unavailable (retry cooldown active)")
        _db_last_attempt = now
        _shared_db = GraphDB(config.neo4j_uri, config.neo4j_user, config.neo4j_password)
        return _shared_db

@app.on_event("shutdown")
def shutdown_db():
    global _shared_db
    if _shared_db:
        _shared_db.close()
        _shared_db = None

# ============================================================================
# Pydantic Models
# ============================================================================

class OrgContext(BaseModel):
    """Optional engagement context supplied by the operator.
    Used by Scout/Profiler to focus results and reduce false positives."""
    org_name: Optional[str] = Field(None, max_length=200)
    org_type: Optional[str] = None  # university | company | government | ngo | other
    known_domains: Optional[List[str]] = []
    scope_notes: Optional[str] = Field(None, max_length=1000)

    @field_validator('org_type')
    @classmethod
    def validate_org_type(cls, v: Optional[str]) -> Optional[str]:
        allowed = {None, 'university', 'company', 'government', 'ngo', 'other'}
        if v not in allowed:
            raise ValueError("org_type must be one of: university, company, government, ngo, other")
        return v


class PipelineRequest(BaseModel):
    targets: List[str]
    clean_db: bool = False
    extensions: Optional[List[str]] = None
    detection_method: str = "entropy"
    mode: str = "full"  # "full", "search", or "deep_search"
    org_context: Optional[OrgContext] = None
    variations_count: int = Field(default=1, ge=1, le=3)

    @field_validator('targets')
    @classmethod
    def validate_targets(cls, v: List[str]) -> List[str]:
        if not v:
            raise ValueError("At least one target is required")
        if len(v) > MAX_TARGETS_PER_RUN:
            raise ValueError(f"Maximum {MAX_TARGETS_PER_RUN} targets per run")
        return [_validate_target_str(t) for t in v]

    @field_validator('mode')
    @classmethod
    def validate_mode(cls, v: str) -> str:
        if v not in ('full', 'search', 'deep_search', 'deep_full'):
            raise ValueError("mode must be 'full', 'search', 'deep_search', or 'deep_full'")
        return v

    @field_validator('detection_method')
    @classmethod
    def validate_detection(cls, v: str) -> str:
        if v not in ('entropy', 'ai'):
            raise ValueError("detection_method must be 'entropy' or 'ai'")
        return v

class EmailAnalysisRequest(BaseModel):
    content: str = Field(..., max_length=MAX_EMAIL_BYTES)
    use_ai: bool = False

    @field_validator('content')
    @classmethod
    def validate_content(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Email content cannot be empty")
        return v

class NodeData(BaseModel):
    id: str
    label: str
    properties: dict

class LinkData(BaseModel):
    source: str
    target: str
    type: str

class RelationshipRequest(BaseModel):
    source: str
    target: str
    type: str

class NodeCreateRequest(BaseModel):
    label: str
    name: str
    properties: Optional[dict] = None

class NodeUpdateRequest(BaseModel):
    name: Optional[str] = None
    properties: Optional[dict] = None

class GraphData(BaseModel):
    nodes: List[dict]
    links: List[dict]

class SearchRequest(BaseModel):
    query: str

class QueryRequest(BaseModel):
    query: str

    @field_validator('query')
    @classmethod
    def validate_query(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Query cannot be empty")
        if len(v) > MAX_CYPHER_LENGTH:
            raise ValueError(f"Query too long (max {MAX_CYPHER_LENGTH} chars)")
        return v

class PipelineStatus(BaseModel):
    is_running: bool
    current_phase: int
    total_phases: int
    phase_name: str
    logs: List[str]
    results_available: bool = False
    token_usage: Optional[dict] = None

class ConfigUpdate(BaseModel):
    llm_provider: Optional[str] = None
    gemini_api_key: Optional[str] = None
    ollama_base_url: Optional[str] = None
    ollama_model: Optional[str] = None
    ollama_api_key: Optional[str] = None
    anthropic_api_key: Optional[str] = None
    anthropic_model: Optional[str] = None
    openai_api_key: Optional[str] = None
    openai_model: Optional[str] = None
    openai_base_url: Optional[str] = None
    llm_max_tokens: Optional[int] = Field(default=None, ge=256, le=200_000)

class ToolConfigRequest(BaseModel):
    github_token: Optional[str] = None
    hunter_api_key: Optional[str] = None
    apify_api_token: Optional[str] = None
    apify_enabled: Optional[bool] = None
    hibp_api_key: Optional[str] = None
    decodo_api_key: Optional[str] = None
    decodo_enabled: Optional[bool] = None

class ToolTestRequest(BaseModel):
    tool: str      # "github" | "hunter" | "hibp" | "decodo"
    api_key: str

class AnnotationRequest(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = Field(None, max_length=2000)
    tags: Optional[str] = Field(None, max_length=500)  # comma-separated

    @field_validator('status')
    @classmethod
    def validate_status(cls, v: Optional[str]) -> Optional[str]:
        allowed = {'confirmed', 'false_positive', 'needs_review'}
        if v is not None and v not in allowed:
            raise ValueError(f"status must be one of: {', '.join(sorted(allowed))}")
        return v

class ResumePipelineRequest(BaseModel):
    detection_method: str = "entropy"

    @field_validator('detection_method')
    @classmethod
    def validate_detection(cls, v: str) -> str:
        if v not in ('entropy', 'ai'):
            raise ValueError("detection_method must be 'entropy' or 'ai'")
        return v

class NodeAnalytics(BaseModel):
    id: str
    name: str
    label: str
    color: str
    degree_centrality: float
    betweenness_centrality: float
    raw_degree: int

class GraphAnalytics(BaseModel):
    nodes: List[NodeAnalytics]
    total_nodes: int
    total_edges: int
    components: int
    density: float
    most_influential_id: str
    most_influential_name: str
    most_influential_label: str
    most_influential_betweenness: float

# ============================================================================
# Constants
# ============================================================================

# Single source of truth for node label → color. Must stay in sync with
# dashboard/src/components/graph/types.ts → NODE_COLORS.
NODE_COLOR_MAP: dict = {
    "Person":    "#ff5555",
    "Website":   "#33ffff",
    "Email":     "#ff8888",
    "Company":   "#dd66ff",
    "Education": "#eebbff",
    "Location":  "#00c410",
    "Topic":     "#ffe033",
    "Username":  "#ffaa00",
    "Unknown":   "#aaaaaa",
}

# ============================================================================
# Helper Functions
# ============================================================================

# Keys that may be written to .env via the config API — all others are rejected.
_ENV_ALLOWED_KEYS: frozenset = frozenset({
    "ENVIRONMENT",
    "NEO4J_URI", "NEO4J_USER", "NEO4J_PASSWORD",
    "LLM_PROVIDER", "OLLAMA_BASE_URL", "OLLAMA_MODEL", "OLLAMA_API_KEY",
    "GEMINI_API_KEY", "GEMINI_MODEL", "GOOGLE_API_KEY",
    "ANTHROPIC_API_KEY", "ANTHROPIC_MODEL",
    "OPENAI_API_KEY", "OPENAI_MODEL", "OPENAI_BASE_URL", "LLM_MAX_TOKENS",
    "RESULTS_DIR", "GOOGLE_CSE_ID",
    "GITHUB_TOKEN", "HUNTER_API_KEY", "APIFY_API_TOKEN",
    "APIFY_ENABLED", "HIBP_API_KEY",
    "DECODO_API_KEY", "DECODO_ENABLED", "DECODO_GEO",
    "DECODO_ENRICH_TOP_N", "DECODO_ENRICH_MAX_CHARS",
    "USE_CASE", "CORS_ORIGINS", "DASHBOARD_API_KEY",
})

_env_write_lock = threading.Lock()


def update_env_file(updates: dict):
    """Updates the .env file with new values."""
    for key, value in updates.items():
        if key not in _ENV_ALLOWED_KEYS:
            raise ValueError(f"Unknown config key: {key}")
        if value is not None and ('\n' in str(value) or '\r' in str(value)):
            raise ValueError(f"Value for {key} must not contain newline characters")

    env_path = ".env"
    with _env_write_lock:
        if not os.path.exists(env_path):
            template = ".env.example" if os.path.exists(".env.example") else None
            with open(env_path, "w") as f:
                if template:
                    with open(template) as t:
                        f.write(t.read())

        with open(env_path, "r") as f:
            lines = f.readlines()

        new_lines = []
        updated_keys: set = set()
        for line in lines:
            if "=" in line:
                key = line.split("=")[0].strip()
                if key in updates and updates[key] is not None:
                    new_lines.append(f"{key}={updates[key]}\n")
                    updated_keys.add(key)
                else:
                    new_lines.append(line)
            else:
                new_lines.append(line)

        for key, value in updates.items():
            if key not in updated_keys and value is not None:
                new_lines.append(f"{key}={value}\n")

        with open(env_path, "w") as f:
            f.writelines(new_lines)

        # Restrict .env to owner-read/write only on POSIX systems.
        if hasattr(os, "chmod"):
            os.chmod(env_path, 0o600)

# ============================================================================
# Background Task: Run Pipeline
# ============================================================================

def execute_pipeline(targets: List[str], clean_db: bool, extensions: Optional[List[str]], detection_method: str, mode: str, org_context: Optional[dict] = None, variations_count: int = 1):
    """Executes the SPEARHEAD pipeline for each target sequentially in a background thread."""
    from .main_pipeline import run_pipeline

    with pipeline_state._lock:
        pipeline_state.is_running = True
        pipeline_state.cancel_requested = False
        pipeline_state.current_phase = 0
        pipeline_state.logs = []
        pipeline_state.error = None
        pipeline_state.results = None
        pipeline_state.batch_info = {
            "total": len(targets),
            "current_index": 0,
            "current_target": None,
            "completed": [],
            "failed": [],
        }
        pipeline_state.token_usage = _empty_token_usage(config.llm_provider)

    all_results = []
    last_report_filename = None

    try:
        for i, target in enumerate(targets):
            with pipeline_state._lock:
                if pipeline_state.cancel_requested:
                    pipeline_state.logs.append(
                        f"[{datetime.now().strftime('%H:%M:%S')}] Pipeline cancelled by user."
                    )
                    break
                pipeline_state.batch_info["current_index"] = i
                pipeline_state.batch_info["current_target"] = target

            log.info("Batch %d/%d — starting target: %s", i + 1, len(targets), target)
            try:
                pipeline_output = run_pipeline(
                    [target],
                    clean_db=(clean_db and i == 0),  # only clean DB on the first target
                    extensions=extensions,
                    detection_method=detection_method,
                    mode=mode,
                    org_context=org_context,
                    variations_count=variations_count,
                    stream_callback=pipeline_state.ingest_llm_token,
                )
                if isinstance(pipeline_output, tuple):
                    results, report_filename = pipeline_output
                    last_report_filename = report_filename
                else:
                    results = pipeline_output

                all_results.extend(results if results else [])

                with pipeline_state._lock:
                    pipeline_state.batch_info["completed"].append(target)

            except Exception as e:
                log.error("Batch target %s failed: %s", target, e, exc_info=True)
                with pipeline_state._lock:
                    pipeline_state.logs.append(
                        f"[{datetime.now().strftime('%H:%M:%S')}] Target '{target}' failed: {e}"
                    )
                    pipeline_state.batch_info["failed"].append(target)
                # Continue processing remaining targets

        with pipeline_state._lock:
            pipeline_state.results = all_results
            pipeline_state.report_filename = os.path.basename(last_report_filename) if last_report_filename else None
            pipeline_state.current_phase = 6
            pipeline_state.logs.append(
                f"[{datetime.now().strftime('%H:%M:%S')}] Pipeline completed for {len(targets)} target(s)!"
            )
    except Exception as e:
        log.error("Pipeline failed: %s", e, exc_info=True)
        with pipeline_state._lock:
            pipeline_state.error = str(e)
            pipeline_state.logs.append(f"[{datetime.now().strftime('%H:%M:%S')}] Pipeline error: {e}")
    finally:
        with pipeline_state._lock:
            pipeline_state.is_running = False


def execute_pipeline_resume(run_id: str, checkpoint: dict, detection_method: str):
    """Resume a pipeline from a checkpoint in a background thread."""
    from .main_pipeline import run_pipeline

    targets = checkpoint.get("targets", [])
    mode = checkpoint.get("mode", "full")
    extensions = checkpoint.get("extensions")
    completed_phases = checkpoint.get("completed_phases", [])

    with pipeline_state._lock:
        pipeline_state.is_running = True
        pipeline_state.current_phase = max(completed_phases) if completed_phases else 0
        pipeline_state.logs = []
        pipeline_state.error = None
        pipeline_state.results = None
        pipeline_state.batch_info = {}
        pipeline_state.token_usage = _empty_token_usage(config.llm_provider)

    try:
        pipeline_output = run_pipeline(
            targets=targets,
            extensions=extensions,
            detection_method=detection_method,
            mode=mode,
            run_id=run_id,
            _checkpoint=checkpoint,
            org_context=checkpoint.get("org_context"),
            variations_count=checkpoint.get("variations_count", 1),
            stream_callback=pipeline_state.ingest_llm_token,
        )
        if isinstance(pipeline_output, tuple):
            results, report_filename = pipeline_output
        else:
            results, report_filename = pipeline_output, None

        with pipeline_state._lock:
            pipeline_state.results = results
            pipeline_state.report_filename = os.path.basename(report_filename) if report_filename else None
            pipeline_state.current_phase = 6
            pipeline_state.logs.append(
                f"[{datetime.now().strftime('%H:%M:%S')}] Resumed pipeline completed successfully!"
            )
    except Exception as e:
        log.error("Resumed pipeline failed: %s", e, exc_info=True)
        with pipeline_state._lock:
            pipeline_state.error = str(e)
            pipeline_state.logs.append(f"[{datetime.now().strftime('%H:%M:%S')}] Pipeline error: {e}")
    finally:
        with pipeline_state._lock:
            pipeline_state.is_running = False

# ============================================================================
# API Endpoints
# ============================================================================

@app.get("/")
async def root():
    """Health check endpoint."""
    return {"status": "online", "service": "SPEARHEAD API", "version": "1.0.0"}

_ALLOWED_IMAGE_HOSTS = {
    "fbcdn.net", "cdninstagram.com", "instagram.com",
    "pbs.twimg.com", "abs.twimg.com",
}

@app.get("/proxy-image")
async def proxy_image(url: str):
    """Proxy external profile images to avoid CORS issues in the dashboard."""
    from urllib.parse import urlparse
    parsed = urlparse(url)
    host = parsed.hostname or ""
    if not any(host == h or host.endswith("." + h) for h in _ALLOWED_IMAGE_HOSTS):
        raise HTTPException(status_code=403, detail="Image host not allowed")
    try:
        resp = requests.get(url, timeout=8, allow_redirects=False, stream=True, headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Referer": "https://www.instagram.com/",
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            "Sec-Fetch-Dest": "image",
            "Sec-Fetch-Mode": "no-cors",
            "Sec-Fetch-Site": "cross-site",
        })
        resp.raise_for_status()
        content_type = resp.headers.get("content-type", "")
        if not content_type.startswith("image/"):
            raise HTTPException(status_code=502, detail="Remote URL did not return an image")
        _MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
        chunks: list[bytes] = []
        total = 0
        for chunk in resp.iter_content(chunk_size=65536):
            total += len(chunk)
            if total > _MAX_IMAGE_BYTES:
                raise HTTPException(status_code=502, detail="Image exceeds 5 MB limit")
            chunks.append(chunk)
        return Response(content=b"".join(chunks), media_type=content_type)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not fetch image: {exc}")


@app.get("/health")
async def health_check():
    """
    Check connectivity to all external services (Neo4j, Ollama, Gemini).
    Returns per-service status for the dashboard status indicators.
    """
    services = {}

    # Check Neo4j
    try:
        db = get_db()
        db.run_query("RETURN 1")
        services["neo4j"] = {"status": "online", "url": config.neo4j_uri}
    except Exception as e:
        services["neo4j"] = {"status": "offline", "url": config.neo4j_uri, "error": str(e)}

    # Check Ollama
    try:
        resp = requests.get(f"{config.ollama_base_url}/api/tags", timeout=3)
        models = [m["name"] for m in resp.json().get("models", [])] if resp.ok else []
        services["ollama"] = {
            "status": "online" if resp.ok else "offline",
            "url": config.ollama_base_url,
            "models": models,
        }
    except Exception as e:
        services["ollama"] = {"status": "offline", "url": config.ollama_base_url, "error": str(e)}

    # Check Gemini
    if config.gemini_api_key:
        services["gemini"] = {"status": "configured", "has_key": True}
    else:
        services["gemini"] = {"status": "not_configured", "has_key": False}

    # Check Claude
    if config.anthropic_api_key:
        services["claude"] = {"status": "configured", "has_key": True}
    else:
        services["claude"] = {"status": "not_configured", "has_key": False}

    # Check OpenAI
    if config.openai_api_key:
        services["openai"] = {"status": "configured", "has_key": True}
    else:
        services["openai"] = {"status": "not_configured", "has_key": False}

    all_ok = all(
        s.get("status") in ("online", "configured")
        for s in services.values()
    )

    return {
        "status": "healthy" if all_ok else "degraded",
        "services": services,
        "llm_provider": config.llm_provider,
        "reports_enabled": _REPORTS_AVAILABLE,
        "setup_complete": is_setup_complete(config.use_case),
    }


# ============================================================================
# Setup (first-run use-case selection)
# ============================================================================

@app.get("/setup-status")
async def setup_status():
    """Return whether initial setup (use-case selection) has been completed."""
    return {
        "setup_complete": is_setup_complete(config.use_case),
        "current_use_case": config.use_case if is_setup_complete(config.use_case) else None,
        "available_use_cases": [
            {"key": uc.key, "name": uc.name, "description": uc.description}
            for uc in USE_CASE_OPTIONS
        ],
    }


class SetupRequest(BaseModel):
    use_case: str

    @field_validator("use_case")
    @classmethod
    def validate_use_case(cls, v):
        if v not in USE_CASES:
            raise ValueError(f"Invalid use case. Must be one of: {', '.join(USE_CASES.keys())}")
        return v


@app.post("/setup")
async def complete_setup(req: SetupRequest):
    """Save the selected use case to .env and reload config."""
    update_env_file({"USE_CASE": req.use_case})
    config.use_case = req.use_case
    uc = get_use_case(req.use_case)
    log.info("Setup complete: use case set to '%s' (%s)", req.use_case, uc.name if uc else "unknown")
    return {
        "status": "ok",
        "use_case": req.use_case,
        "name": uc.name if uc else req.use_case,
    }


@app.get("/config")
async def get_config():
    """Get current configuration (sanitized)."""
    return {
        "llm_provider": config.llm_provider,
        "ollama_base_url": config.ollama_base_url,
        "ollama_model": config.ollama_model,
        "ollama_api_key": config.ollama_api_key[:4] + "***" if config.ollama_api_key else "",
        "has_ollama_key": bool(config.ollama_api_key),
        "gemini_api_key": config.gemini_api_key[:4] + "***" if config.gemini_api_key else "",
        "has_gemini_key": bool(config.gemini_api_key),
        "anthropic_api_key": config.anthropic_api_key[:4] + "***" if config.anthropic_api_key else "",
        "anthropic_model": config.anthropic_model,
        "has_anthropic_key": bool(config.anthropic_api_key),
        "openai_api_key": config.openai_api_key[:4] + "***" if config.openai_api_key else "",
        "openai_base_url": config.openai_base_url,
        "openai_model": config.openai_model,
        "has_openai_key": bool(config.openai_api_key),
        "llm_max_tokens": config.llm_max_tokens,
    }

@app.post("/config")
async def update_config(request: ConfigUpdate):
    """Update system configuration."""
    try:
        updates = {}

        # A secret echoed back from GET /config is masked (e.g. "sk-o***").
        # Never let a masked echo overwrite the real stored key — otherwise
        # changing an unrelated field (like the model) silently corrupts auth.
        def _is_real_secret(v) -> bool:
            return bool(v) and "***" not in v

        # LLM provider base URLs are forwarded straight to `requests`/the LLM SDKs.
        # Restrict to http(s) so this endpoint can't be used to redirect LLM traffic
        # (and API keys sent alongside it) to an arbitrary scheme or malformed host.
        def _is_valid_base_url(v) -> bool:
            if not v:
                return True  # empty is allowed — clears/keeps default
            parsed = urlparse(v)
            return parsed.scheme in ("http", "https") and bool(parsed.netloc)

        if not _is_valid_base_url(request.ollama_base_url):
            raise HTTPException(status_code=400, detail="ollama_base_url must be a valid http(s) URL")
        if not _is_valid_base_url(request.openai_base_url):
            raise HTTPException(status_code=400, detail="openai_base_url must be a valid http(s) URL")

        if request.llm_provider:
            config.llm_provider = request.llm_provider
            updates["LLM_PROVIDER"] = request.llm_provider

        if _is_real_secret(request.gemini_api_key):
            config.gemini_api_key = request.gemini_api_key
            updates["GEMINI_API_KEY"] = request.gemini_api_key

        if request.ollama_base_url:
            config.ollama_base_url = request.ollama_base_url
            updates["OLLAMA_BASE_URL"] = request.ollama_base_url

        if request.ollama_model:
            config.ollama_model = request.ollama_model
            updates["OLLAMA_MODEL"] = request.ollama_model

        if _is_real_secret(request.ollama_api_key):
            config.ollama_api_key = request.ollama_api_key
            updates["OLLAMA_API_KEY"] = request.ollama_api_key

        if _is_real_secret(request.anthropic_api_key):
            config.anthropic_api_key = request.anthropic_api_key
            updates["ANTHROPIC_API_KEY"] = request.anthropic_api_key

        if request.anthropic_model:
            config.anthropic_model = request.anthropic_model
            updates["ANTHROPIC_MODEL"] = request.anthropic_model

        if _is_real_secret(request.openai_api_key):
            config.openai_api_key = request.openai_api_key
            updates["OPENAI_API_KEY"] = request.openai_api_key

        if request.openai_model:
            config.openai_model = request.openai_model
            updates["OPENAI_MODEL"] = request.openai_model

        # Empty string is meaningful here: it clears the override and restores
        # the default OpenAI endpoint.
        if request.openai_base_url is not None:
            config.openai_base_url = request.openai_base_url
            updates["OPENAI_BASE_URL"] = request.openai_base_url

        if request.llm_max_tokens:
            config.llm_max_tokens = request.llm_max_tokens
            updates["LLM_MAX_TOKENS"] = str(request.llm_max_tokens)

        # Persist to .env
        update_env_file(updates)

        return {"status": "success", "message": "Configuration updated"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update config: {str(e)}")

@app.get("/config/tools")
async def get_tool_config():
    """Get OSINT tool configuration status (does not expose actual key values)."""
    return {
        "github":        bool(config.github_token),
        "hunter":        bool(config.hunter_api_key),
        "apify":         bool(config.apify_api_token),
        "apify_enabled": config.apify_enabled,
        "hibp":          bool(config.hibp_api_key),
        "decodo":         bool(config.decodo_api_key),
        "decodo_enabled": config.decodo_enabled,
    }

@app.post("/config/tools")
async def update_tool_config(request: ToolConfigRequest):
    """Update optional OSINT tool API keys at runtime (persisted to .env)."""
    try:
        updates = {}
        if request.github_token is not None:
            config.github_token = request.github_token
            if request.github_token:
                updates["GITHUB_TOKEN"] = request.github_token
        if request.hunter_api_key is not None:
            config.hunter_api_key = request.hunter_api_key
            if request.hunter_api_key:
                updates["HUNTER_API_KEY"] = request.hunter_api_key
        if request.apify_api_token is not None:
            config.apify_api_token = request.apify_api_token
            if request.apify_api_token:
                updates["APIFY_API_TOKEN"] = request.apify_api_token
        if request.apify_enabled is not None:
            config.apify_enabled = request.apify_enabled
            updates["APIFY_ENABLED"] = str(request.apify_enabled).lower()
        if request.hibp_api_key is not None:
            config.hibp_api_key = request.hibp_api_key
            if request.hibp_api_key:
                updates["HIBP_API_KEY"] = request.hibp_api_key
        if request.decodo_api_key is not None:
            config.decodo_api_key = request.decodo_api_key
            if request.decodo_api_key:
                updates["DECODO_API_KEY"] = request.decodo_api_key
        if request.decodo_enabled is not None:
            config.decodo_enabled = request.decodo_enabled
            updates["DECODO_ENABLED"] = str(request.decodo_enabled).lower()
        if updates:
            update_env_file(updates)
        return {"status": "success", "message": "Tool configuration updated"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update tool config: {str(e)}")

def _test_decodo_key(key: str) -> dict:
    """Validate a Decodo key with one 1-result search (Decodo has no free key-check endpoint)."""
    from .tools.decodo_client import DecodoAuthError, DecodoClient, DecodoError, DecodoRateLimitError
    try:
        DecodoClient(key, timeout=15).search("decodo", limit=1)
        return {"valid": True, "message": "API key is valid (1 search request used)"}
    except DecodoAuthError:
        return {"valid": False, "message": "Invalid API key (401/403)"}
    except DecodoRateLimitError:
        return {"valid": True, "message": "Key valid (rate limited — try again shortly)"}
    except DecodoError as e:
        return {"valid": False, "message": f"Decodo error: {e}"}


@app.post("/config/tools/test")
async def test_tool_config(request: ToolTestRequest):
    """Validate an API key by making a minimal call to the external service."""
    tool = request.tool.lower()
    key = request.api_key.strip()
    if not key:
        raise HTTPException(status_code=400, detail="api_key cannot be empty")

    try:
        if tool == "github":
            r = requests.get(
                "https://api.github.com/user",
                headers={"Authorization": f"token {key}", "Accept": "application/vnd.github+json"},
                timeout=10,
            )
            if r.status_code == 200:
                data = r.json()
                return {"valid": True, "message": f"Authenticated as {data.get('login', 'unknown')}"}
            elif r.status_code == 401:
                return {"valid": False, "message": "Invalid token (401 Unauthorized)"}
            else:
                return {"valid": False, "message": f"Unexpected response: {r.status_code}"}

        elif tool == "hunter":
            r = requests.get(
                f"https://api.hunter.io/v2/account",
                params={"api_key": key},
                timeout=10,
            )
            if r.status_code == 200:
                data = r.json()
                plan = data.get("data", {}).get("plan_name", "unknown")
                return {"valid": True, "message": f"Valid key — plan: {plan}"}
            elif r.status_code == 401:
                return {"valid": False, "message": "Invalid API key (401 Unauthorized)"}
            else:
                return {"valid": False, "message": f"Unexpected response: {r.status_code}"}

        elif tool == "hibp":
            # Use a known email; 200/404 both mean the key is valid; 401 means invalid
            r = requests.get(
                "https://haveibeenpwned.com/api/v3/breachedaccount/test@example.com",
                headers={"hibp-api-key": key, "User-Agent": "SPEARHEAD-validation"},
                params={"truncateResponse": "true"},
                timeout=10,
            )
            if r.status_code in (200, 404):
                return {"valid": True, "message": "API key is valid"}
            elif r.status_code == 401:
                return {"valid": False, "message": "Invalid API key (401 Unauthorized)"}
            elif r.status_code == 403:
                return {"valid": False, "message": "Access denied — check key permissions"}
            elif r.status_code == 429:
                # Rate limited but key is valid
                return {"valid": True, "message": "Key valid (rate limited — try again shortly)"}
            else:
                return {"valid": False, "message": f"Unexpected response: {r.status_code}"}

        elif tool == "decodo":
            return _test_decodo_key(key)

        else:
            raise HTTPException(status_code=400, detail=f"Unknown tool: {tool}. Must be 'github', 'hunter', 'hibp' or 'decodo'")

    except requests.exceptions.Timeout:
        return {"valid": False, "message": "Request timed out — check network connectivity"}
    except requests.exceptions.ConnectionError:
        return {"valid": False, "message": "Connection error — could not reach external service"}
    except Exception as e:
        log.warning("Tool test error (%s): %s", tool, e)
        raise HTTPException(status_code=500, detail=f"Test failed: {str(e)}")


@app.post("/run-pipeline")
async def start_pipeline(request: PipelineRequest):
    """
    Start the SPEARHEAD pipeline as a background task.

    Returns immediately with status, pipeline runs asynchronously.
    """
    if not _pipeline_limiter.is_allowed():
        raise HTTPException(status_code=429, detail="Too many pipeline requests. Please wait before starting another run.")

    with pipeline_state._lock:
        if pipeline_state.is_running:
            raise HTTPException(status_code=409, detail="Pipeline is already running")

    # Start pipeline in background thread
    thread = threading.Thread(
        target=execute_pipeline,
        args=(request.targets, request.clean_db, request.extensions, request.detection_method, request.mode,
              request.org_context.model_dump() if request.org_context else None,
              request.variations_count)
    )
    thread.start()

    return {
        "status": "started",
        "message": f"Pipeline started for targets: {request.targets} (Mode: {request.mode})",
        "targets": request.targets
    }


@app.post("/cancel-pipeline")
async def cancel_pipeline():
    """Request cancellation of the running pipeline. Takes effect after the current target finishes."""
    with pipeline_state._lock:
        if not pipeline_state.is_running:
            raise HTTPException(status_code=409, detail="No pipeline is currently running")
        pipeline_state.cancel_requested = True
        pipeline_state.logs.append(
            f"[{datetime.now().strftime('%H:%M:%S')}] Cancellation requested — stopping after current target..."
        )
    return {"status": "cancellation_requested"}


@app.post("/resume-pipeline/{run_id}")
async def resume_pipeline(run_id: str, request: Optional[ResumePipelineRequest] = None):
    """
    Resume a previously interrupted pipeline run from its last checkpoint.

    run_id must be the 12-character hex ID returned in the checkpoint file name
    (results/checkpoints/checkpoint_{run_id}.json).
    """
    if not _pipeline_limiter.is_allowed():
        raise HTTPException(status_code=429, detail="Too many pipeline requests. Please wait before resuming.")

    from .main_pipeline import load_checkpoint

    # Validate run_id to prevent path traversal
    if not re.match(r'^[a-f0-9]{12}$', run_id):
        raise HTTPException(status_code=400, detail="Invalid run_id format (expected 12-char hex)")

    with pipeline_state._lock:
        if pipeline_state.is_running:
            raise HTTPException(status_code=409, detail="Pipeline is already running")

    checkpoint = load_checkpoint(run_id)
    if checkpoint is None:
        raise HTTPException(status_code=404, detail=f"Checkpoint not found for run_id: {run_id}")

    detection_method = request.detection_method if request else checkpoint.get("detection_method", "entropy")

    thread = threading.Thread(
        target=execute_pipeline_resume,
        args=(run_id, checkpoint, detection_method),
    )
    thread.start()

    completed = checkpoint.get("completed_phases", [])
    return {
        "status": "resumed",
        "run_id": run_id,
        "message": f"Resuming pipeline from checkpoint (completed phases: {completed})",
        "targets": checkpoint.get("targets", []),
    }


@app.get("/checkpoints")
async def list_checkpoints():
    """List all available pipeline checkpoints (interrupted runs that can be resumed)."""
    from .main_pipeline import load_checkpoint
    checkpoint_dir = os.path.join(config.results_dir, "checkpoints")
    if not os.path.isdir(checkpoint_dir):
        return {"checkpoints": []}

    items = []
    for fname in os.listdir(checkpoint_dir):
        if not fname.startswith("checkpoint_") or not fname.endswith(".json"):
            continue
        run_id = fname[len("checkpoint_"):-len(".json")]
        if not re.match(r'^[a-f0-9]{12}$', run_id):
            continue
        ckpt = load_checkpoint(run_id)
        if ckpt is None:
            continue
        items.append({
            "run_id": run_id,
            "targets": ckpt.get("targets", []),
            "completed_phases": ckpt.get("completed_phases", []),
            "mode": ckpt.get("mode", "full"),
            "timestamp": ckpt.get("timestamp", ""),
        })

    items.sort(key=lambda x: x["timestamp"], reverse=True)
    return {"checkpoints": items}


@app.get("/pipeline-status", response_model=PipelineStatus)
async def get_pipeline_status():
    """Get current pipeline execution status."""
    phase_names = {
        0: "Initializing",
        1: "Reconnaissance",
        2: "Profiling",
        3: "Attack Generation",
        4: "Validation",
        5: "Defensive Analysis"
    }

    snap = pipeline_state.get_snapshot()
    return PipelineStatus(
        is_running=snap["is_running"],
        current_phase=snap["current_phase"],
        total_phases=snap["total_phases"],
        phase_name=phase_names.get(snap["current_phase"], "Unknown"),
        logs=snap["logs"],
        results_available=bool(snap["results"]) and len(snap["results"]) > 0,
        token_usage=snap.get("token_usage"),
    )


@app.get("/pipeline-results")
async def get_pipeline_results():
    """Get the results from the last pipeline execution."""
    snap = pipeline_state.get_snapshot()
    if snap["is_running"]:
        return {"status": "running", "results": None}

    if snap["error"]:
        return {"status": "error", "error": snap["error"], "results": None}

    return {"status": "completed", "results": snap["results"], "report_filename": snap.get("report_filename")}


@app.get("/history")
async def get_history():
    """List all saved pipeline result files."""
    try:
        if not os.path.exists(config.results_dir):
            return {"history": []}

        files = glob.glob(os.path.join(config.results_dir, "*.json"))
        history = []
        for f in files:
            # Parse filename to get target and timestamp
            # Format: results/result_{target}_{timestamp}.json
            basename = os.path.basename(f)
            parts = basename.replace("result_", "").replace(".json", "").split("_")

            # Timestamp is last 2 parts (date_time)
            if len(parts) >= 2:
                timestamp_str = f"{parts[-2]}_{parts[-1]}"
                target = "_".join(parts[:-2])
            else:
                timestamp_str = "unknown"
                target = "unknown"

            stats = os.stat(f)

            history.append({
                "filename": basename,
                "target": target.replace("_", " "),
                "date": datetime.fromtimestamp(stats.st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
                "size": stats.st_size
            })

        # Sort by date descending
        history.sort(key=lambda x: x["date"], reverse=True)
        return {"history": history}

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list history: {str(e)}")


@app.get("/history/{filename}")
async def get_history_item(filename: str):
    """Get specific result file content."""
    try:
        # Prevent directory traversal (including encoded variants)
        results_dir = pathlib.Path(config.results_dir).resolve()
        filepath = (results_dir / filename).resolve()
        if not filepath.is_relative_to(results_dir):
            raise HTTPException(status_code=400, detail="Invalid filename")
        if not os.path.exists(filepath):
            raise HTTPException(status_code=404, detail="File not found")

        with open(filepath, "r", encoding="utf-8") as f:
            data = json.load(f)

        return {"results": data}

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to read file: {str(e)}")


@app.delete("/history/{filename}")
async def delete_history_item(filename: str):
    """Delete a specific result file."""
    try:
        results_dir = pathlib.Path(config.results_dir).resolve()
        filepath = (results_dir / filename).resolve()
        if not filepath.is_relative_to(results_dir):
            raise HTTPException(status_code=400, detail="Invalid filename")
        if not filepath.exists():
            raise HTTPException(status_code=404, detail="File not found")
        filepath.unlink()
        return {"status": "success", "message": f"Deleted {filename}"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete file: {str(e)}")


@app.get("/export-graph")
async def export_graph(format: str = "csv"):
    """Export the full knowledge graph as a CSV zip (nodes + edges) or GEXF file for Gephi."""
    try:
        db = get_db()
        nodes_result = db.run_query(
            "MATCH (n) RETURN elementId(n) as id, labels(n) as labels, properties(n) as props"
        )
        rels_result = db.run_query(
            "MATCH (a)-[r]->(b) RETURN elementId(a) as src, elementId(b) as tgt, type(r) as rtype"
        )

        nodes = [
            (r["id"], r["labels"][0] if r["labels"] else "Unknown", dict(r["props"]))
            for r in nodes_result
        ]
        edges = [(r["src"], r["tgt"], r["rtype"]) for r in rels_result]
        date_str = datetime.now().strftime("%Y-%m-%d")

        if format == "gexf":
            gexf_el = ET.Element("gexf", {"xmlns": "http://gexf.net/1.3", "version": "1.3"})
            meta_el = ET.SubElement(gexf_el, "meta", {"lastmodifieddate": date_str})
            ET.SubElement(meta_el, "creator").text = "SPEARHEAD"
            ET.SubElement(meta_el, "description").text = "Knowledge Graph Export"

            graph_el = ET.SubElement(gexf_el, "graph", {"defaultedgetype": "directed"})

            node_attrs = ET.SubElement(graph_el, "attributes", {"class": "node"})
            ET.SubElement(node_attrs, "attribute", {"id": "0", "title": "type", "type": "string"})
            ET.SubElement(node_attrs, "attribute", {"id": "1", "title": "profile", "type": "string"})
            ET.SubElement(node_attrs, "attribute", {"id": "2", "title": "language", "type": "string"})

            # Neo4j elementIds contain colons — replace for XML ID safety
            id_map = {nid: nid.replace(":", "_") for nid, _, _ in nodes}

            nodes_el = ET.SubElement(graph_el, "nodes")
            for nid, label, props in nodes:
                node_el = ET.SubElement(nodes_el, "node", {
                    "id": id_map[nid],
                    "label": props.get("name", "Unknown"),
                })
                avs = ET.SubElement(node_el, "attvalues")
                ET.SubElement(avs, "attvalue", {"for": "0", "value": label})
                if props.get("psychological_profile"):
                    ET.SubElement(avs, "attvalue", {"for": "1", "value": str(props["psychological_profile"])[:300]})
                if props.get("language"):
                    ET.SubElement(avs, "attvalue", {"for": "2", "value": str(props["language"])})

            edges_el = ET.SubElement(graph_el, "edges")
            for i, (src, tgt, rtype) in enumerate(edges):
                if src in id_map and tgt in id_map:
                    ET.SubElement(edges_el, "edge", {
                        "id": str(i),
                        "source": id_map[src],
                        "target": id_map[tgt],
                        "label": rtype,
                    })

            xml_bytes = b'<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(gexf_el, encoding="utf-8")
            return Response(
                content=xml_bytes,
                media_type="application/xml",
                headers={"Content-Disposition": f'attachment; filename="spear-graph-{date_str}.gexf"'},
            )

        else:  # csv (default)
            nodes_buf = io.StringIO()
            w = csv.writer(nodes_buf)
            w.writerow(["id", "label", "name", "language", "psychological_profile", "vulnerabilities", "date"])
            for nid, label, props in nodes:
                vulns = props.get("vulnerabilities", "")
                if isinstance(vulns, list):
                    vulns = "; ".join(vulns)
                w.writerow([nid, label,
                             props.get("name", ""),
                             props.get("language", ""),
                             props.get("psychological_profile", ""),
                             vulns,
                             props.get("date", "")])

            edges_buf = io.StringIO()
            w2 = csv.writer(edges_buf)
            w2.writerow(["source", "target", "type"])
            for src, tgt, rtype in edges:
                w2.writerow([src, tgt, rtype])

            zip_buf = io.BytesIO()
            with zipfile.ZipFile(zip_buf, "w", zipfile.ZIP_DEFLATED) as zf:
                zf.writestr(f"nodes-{date_str}.csv", nodes_buf.getvalue())
                zf.writestr(f"edges-{date_str}.csv", edges_buf.getvalue())

            return Response(
                content=zip_buf.getvalue(),
                media_type="application/zip",
                headers={"Content-Disposition": f'attachment; filename="spear-graph-{date_str}.zip"'},
            )
    except GraphDBConnectionError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Export failed: {str(e)}")


@app.get("/graph-data", response_model=GraphData)
async def get_graph_data():
    """
    Fetch all nodes and relationships from Neo4j for visualization.

    Returns data in a format compatible with react-force-graph.
    """
    try:
        db = get_db()
        if True:
            # Fetch all nodes
            nodes_query = """
            MATCH (n)
            RETURN elementId(n) as id, labels(n) as labels, properties(n) as props
            """
            nodes_result = db.run_query(nodes_query)

            nodes = []
            for record in nodes_result:
                node_id = record["id"]
                labels = record["labels"]
                props = dict(record["props"])

                # Determine node color based on label
                label = labels[0] if labels else "Unknown"

                nodes.append({
                    "id": node_id,
                    "label": label,
                    "name": props.get("name", props.get("email", props.get("url", "Unknown"))),
                    "color": NODE_COLOR_MAP.get(label, "#aaaaaa"),
                    "properties": props
                })

            # Fetch all relationships
            rels_query = """
            MATCH (a)-[r]->(b)
            RETURN elementId(a) as source, elementId(b) as target, type(r) as type
            """
            rels_result = db.run_query(rels_query)

            links = []
            for record in rels_result:
                links.append({
                    "source": record["source"],
                    "target": record["target"],
                    "type": record["type"]
                })

            return GraphData(nodes=nodes, links=links)

    except GraphDBConnectionError as e:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {e}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch graph data: {str(e)}")


@app.post("/run-query", response_model=GraphData)
async def run_cypher_query(request: QueryRequest):
    """Execute a raw Cypher query and return graph data."""
    if not _query_limiter.is_allowed():
        raise HTTPException(status_code=429, detail="Too many queries. Limit: 20/minute.")
    try:
        db = get_db()
        if True:
            results = db.run_query(request.query)

            nodes_map = {}
            links_map = {}

            for record in results:
                for val in record.values():
                    # Handle Node
                    if hasattr(val, "labels") and hasattr(val, "items"):
                        nid = getattr(val, "element_id", getattr(val, "id", None))
                        if nid is not None:
                            nid = str(nid)
                            if nid not in nodes_map:
                                label = list(val.labels)[0] if val.labels else "Unknown"
                                props = dict(val.items())
                                nodes_map[nid] = {
                                    "id": nid,
                                    "label": label,
                                    "name": props.get("name", props.get("email", props.get("url", "Unknown"))),
                                    "color": NODE_COLOR_MAP.get(label, "#aaaaaa"),
                                    "properties": props
                                }

                    # Handle Relationship
                    elif hasattr(val, "type") and hasattr(val, "start_node") and hasattr(val, "end_node"):
                        rid = getattr(val, "element_id", getattr(val, "id", None))
                        if rid is not None:
                            rid = str(rid)
                            if rid not in links_map:
                                start = getattr(val.start_node, "element_id", getattr(val.start_node, "id", None))
                                end = getattr(val.end_node, "element_id", getattr(val.end_node, "id", None))
                                if start and end:
                                    links_map[rid] = {
                                        "source": str(start),
                                        "target": str(end),
                                        "type": val.type
                                    }

                    # Handle Path
                    elif hasattr(val, "nodes") and hasattr(val, "relationships"):
                        for n in val.nodes:
                            nid = getattr(n, "element_id", getattr(n, "id", None))
                            if nid is not None:
                                nid = str(nid)
                                if nid not in nodes_map:
                                    label = list(n.labels)[0] if n.labels else "Unknown"
                                    props = dict(n.items())
                                    nodes_map[nid] = {
                                        "id": nid,
                                        "label": label,
                                        "name": props.get("name", props.get("email", props.get("url", "Unknown"))),
                                        "color": NODE_COLOR_MAP.get(label, "#aaaaaa"),
                                        "properties": props
                                    }
                        for r in val.relationships:
                            rid = getattr(r, "element_id", getattr(r, "id", None))
                            if rid is not None:
                                rid = str(rid)
                                if rid not in links_map:
                                    start = getattr(r.start_node, "element_id", getattr(r.start_node, "id", None))
                                    end = getattr(r.end_node, "element_id", getattr(r.end_node, "id", None))
                                    if start and end:
                                        links_map[rid] = {
                                            "source": str(start),
                                            "target": str(end),
                                            "type": r.type
                                        }

            return GraphData(nodes=list(nodes_map.values()), links=list(links_map.values()))

    except GraphDBQueryError as e:
        raise HTTPException(status_code=400, detail=f"Query execution failed: {e}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Query execution failed: {str(e)}")

@app.post("/search-nodes")
async def search_nodes(request: SearchRequest):
    """
    Search for nodes in the graph by name or property.
    """
    try:
        db = get_db()
        if True:
            search_query = """
            MATCH (n)
            WHERE toLower(n.name) CONTAINS toLower($query)
            OR toLower(n.email) CONTAINS toLower($query)
            OR toLower(n.url) CONTAINS toLower($query)
            OR toLower(n.domain) CONTAINS toLower($query)
            RETURN elementId(n) as id, labels(n) as labels, properties(n) as props
            LIMIT 50
            """

            results = db.run_query(search_query, {"query": request.query})

            nodes = []
            for record in results:
                label = record["labels"][0] if record["labels"] else "Unknown"
                props = dict(record["props"])
                nodes.append({
                    "id": record["id"],
                    "label": label,
                    "name": props.get("name", props.get("email", "Unknown")),
                    "properties": props
                })

            return {"results": nodes, "count": len(nodes)}

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Search failed: {str(e)}")


@app.post("/clear-db")
async def clear_database():
    """
    Clear all data from the Neo4j database.

    WARNING: This is destructive and cannot be undone.
    """
    if not _destructive_limiter.is_allowed():
        raise HTTPException(status_code=429, detail="Too many destructive operations. Please wait.")

    try:
        db = get_db()
        db.clear_database()
        return {"status": "success", "message": "Database cleared successfully"}
    except Exception as e:
        log.error("clear_database failed: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=_safe_error(e))


@app.post("/nodes")
async def create_node(request: NodeCreateRequest):
    """Create (or merge) a new node in the graph with the given label and name."""
    try:
        db = get_db()
        props = {"name": request.name.strip()}
        if request.properties:
            props.update(request.properties)
        node_id = db.create_node(request.label, props)
        color = NODE_COLOR_MAP.get(request.label, NODE_COLOR_MAP["Unknown"])
        return {"status": "success", "id": node_id, "label": request.label, "name": request.name, "color": color}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create node: {str(e)}")

@app.delete("/nodes/{node_id}")
async def delete_node(node_id: str):
    """
    Delete a specific node and its relationships.
    """
    try:
        db = get_db()
        query = "MATCH (n) WHERE elementId(n) = $id DETACH DELETE n"
        db.run_query(query, {"id": node_id})
        return {"status": "success", "message": f"Node {node_id} deleted"}
    except Exception as e:
        log.error("delete_node %s failed: %s", node_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail=_safe_error(e))

@app.put("/nodes/{node_id}")
async def update_node(node_id: str, request: NodeUpdateRequest):
    """
    Update a specific node's properties.
    """
    try:
        db = get_db()
        if True:
            updates = {}
            if request.name:
                updates["name"] = request.name
            if request.properties:
                updates.update(request.properties)

            if not updates:
                return {"status": "ignored", "message": "No changes provided"}

            success = db.update_node(node_id, updates)
            if success:
                return {"status": "success", "message": f"Node {node_id} updated"}
            else:
                raise HTTPException(status_code=404, detail="Node not found or update failed")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update node: {str(e)}")

@app.post("/nodes/{node_id}/annotate")
async def annotate_node(node_id: str, request: AnnotationRequest):
    """Add or update annotation on a graph node (status, notes, tags).

    Annotations are stored as node properties in Neo4j and returned
    as part of the normal graph data payloads.
    """
    try:
        db = get_db()
        updates: dict = {"annotation_updated_at": datetime.now().isoformat()}
        if request.status is not None:
            updates["annotation_status"] = request.status
        if request.notes is not None:
            updates["annotation_notes"] = request.notes
        if request.tags is not None:
            updates["annotation_tags"] = request.tags
        success = db.update_node(node_id, updates)
        if not success:
            raise HTTPException(status_code=404, detail="Node not found or annotation failed")
        return {"status": "success", "message": f"Node {node_id} annotated"}
    except HTTPException:
        raise
    except GraphDBConnectionError as e:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {e}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to annotate node: {str(e)}")


@app.post("/generate-email/{node_id}")
async def generate_email_for_node(node_id: str, variation: int = Query(default=1, ge=1, le=3)):
    """Generate a targeted spear-phishing email for a graph node.

    Fetches the node and its 1-hop neighbors from Neo4j, builds a synthetic
    AttackAgent profile from the graph data, then runs AttackAgent + ReviewerAgent
    in a thread executor. Returns the reviewed email ready to display.
    """
    try:
        db = get_db()
    except GraphDBConnectionError as e:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {e}")

    # ── 1. Fetch node ──────────────────────────────────────────────────────────
    try:
        node_records = db.run_query(
            "MATCH (n) WHERE elementId(n) = $id RETURN labels(n) AS labels, properties(n) AS props",
            {"id": node_id},
        )
    except (GraphDBQueryError, GraphDBConnectionError) as e:
        raise HTTPException(status_code=503, detail=str(e))

    if not node_records:
        raise HTTPException(status_code=404, detail="Node not found")

    props = dict(node_records[0]["props"])
    target_name = props.get("name", "Unknown")

    # ── 2. Fetch 1-hop neighbors with source_context ──────────────────────────
    # We fetch properties so we can include source_context (WHERE each entity was
    # found / inferred). This prevents the LLM from mixing entities from different
    # professional contexts (e.g. a colleague from a past employer vs. current one).
    try:
        neighbor_records = db.run_query(
            """
            MATCH (n)-[r]->(m)
            WHERE elementId(n) = $id
              AND coalesce(m.annotation_status, '') <> 'false_positive'
            OPTIONAL MATCH (m)-[:ON_PLATFORM]->(pl)
            RETURN type(r) AS rel, labels(m)[0] AS label, m.name AS name,
                   properties(m) AS mprops, head(collect(pl.name)) AS platform
            UNION
            MATCH (n)<-[r]-(m)
            WHERE elementId(n) = $id
              AND coalesce(m.annotation_status, '') <> 'false_positive'
            OPTIONAL MATCH (m)-[:ON_PLATFORM]->(pl)
            RETURN type(r) AS rel, labels(m)[0] AS label, m.name AS name,
                   properties(m) AS mprops, head(collect(pl.name)) AS platform
            """,
            {"id": node_id},
        )
    except (GraphDBQueryError, GraphDBConnectionError):
        neighbor_records = []

    # ── 3. Build profile from graph data ──────────────────────────────────────
    # Group entities by relationship type so the LLM understands the structure.
    # Include source_context to anchor each entity to a specific company / platform
    # and avoid cross-context hallucinations (e.g. former colleague at company A
    # being placed in a pretext about company B).
    from collections import defaultdict as _defaultdict
    entities_by_rel: dict = _defaultdict(list)
    all_entities = []

    _NEIGHBOR_INTERNAL = {
        'name', 'annotation_status', 'annotation_notes', 'annotation_tags',
        'annotation_updated_at', 'confidence', 'sources', 'date',
        'inferred_pattern', 'profile_pic_url', 'source_context',
        'psychological_profile', 'vulnerabilities', 'language',
    }

    for rec in neighbor_records or []:
        name = (rec.get("name") or "").strip()
        if not name:
            continue
        rel = rec.get("rel") or "RELATED_TO"
        label = rec.get("label") or "Unknown"
        mprops = dict(rec.get("mprops") or {})
        source_ctx = source_context_for(mprops, target_name)
        annotation = mprops.get("annotation_status", "")
        # Custom properties added via Edit Node (anything not internal/system)
        custom_node_props = {
            k: v for k, v in mprops.items()
            if k not in _NEIGHBOR_INTERNAL and v not in (None, '', [])
        }
        entry = {
            "name": name,
            "type": label,
            "relationship": rel,
            "source_context": source_ctx,
            "confirmed": annotation == "confirmed",
            "custom_props": custom_node_props,
            "platform": rec.get("platform") or "",
        }
        all_entities.append(entry)
        entities_by_rel[rel].append(entry)

    psych_profile = props.get("psychological_profile", "")
    if not psych_profile:
        parts = []
        orgs = [e["name"] for e in all_entities if e["relationship"] in ("WORKS_AT", "EDUCATED_AT")]
        if orgs:
            parts.append(f"Currently or previously associated with: {', '.join(orgs[:3])}")
        topics = [e["name"] for e in all_entities if e["relationship"] == "INTERESTED_IN"]
        if topics:
            parts.append(f"Known interests: {', '.join(topics[:3])}")
        psych_profile = ". ".join(parts) or f"Public profile of {target_name}"

    raw_vulns = props.get("vulnerabilities", [])
    if isinstance(raw_vulns, str):
        try:
            import json as _json
            raw_vulns = _json.loads(raw_vulns)
        except Exception:
            raw_vulns = [raw_vulns]
    vulns = raw_vulns if isinstance(raw_vulns, list) else []

    # ── 3b. Extract structured facts from entity groups ───────────────────────
    from datetime import datetime as _dt
    current_year = _dt.now().year
    language = props.get("language", "Spanish")

    # Current employer(s) — WORKS_AT outgoing edges
    current_orgs = [
        (e["name"], e["source_context"])
        for e in all_entities if e["relationship"] == "WORKS_AT"
    ]
    # Colleagues — only people whose source_context overlaps with the primary org
    # to avoid mixing contacts from completely different professional contexts.
    _primary_org_name = current_orgs[0][0].lower() if current_orgs else ""
    def _shares_context(ctx: str) -> bool:
        if not _primary_org_name:
            return True  # no org known → include all
        return _primary_org_name in (ctx or "").lower()

    colleagues = [
        (e["name"], e["source_context"])
        for e in all_entities
        if e["type"] == "Person"
        and e["name"] != target_name
        and _shares_context(e["source_context"])
    ]
    # Non-org contacts: persons whose source_context does NOT match the primary org
    # (e.g. blog co-authors, community contacts, former colleagues at other companies).
    # These are kept separate so the LLM never places them inside the org pretext.
    outside_contacts = [
        (e["name"], e["source_context"], e["relationship"])
        for e in all_entities
        if e["type"] == "Person"
        and e["name"] != target_name
        and not _shares_context(e["source_context"])
    ]
    # Technical interests / topics
    interests = [e["name"] for e in all_entities if e["relationship"] == "INTERESTED_IN"]
    # Education institutions
    education = [e["name"] for e in all_entities if e["relationship"] == "EDUCATED_AT"]
    # Certifications / credentials
    certifications = [
        e["name"] for e in all_entities
        if e["relationship"] in ("CERTIFIED_IN", "RELATED_TO") and e["type"] in ("Certification", "Topic")
        and e["name"] not in interests  # avoid duplicates
    ]
    # Known email addresses (non-inferred only)
    known_emails = [
        e["name"] for e in all_entities
        if e["type"] == "Email" and "inferred" not in e.get("source_context", "").lower()
    ]
    # Websites / platforms the target is registered on
    # Accounts are modelled Person->Username-[ON_PLATFORM]->Website, so the
    # platform of each Username counts too (deduplicated, order preserved).
    platforms = list(dict.fromkeys(
        [e["name"] for e in all_entities if e["type"] == "Website"]
        + [e["platform"] for e in all_entities if e["type"] == "Username" and e["platform"]]
    ))

    # Role hint: look for leadership keywords in source_context of WORKS_AT nodes
    _leadership_kw = {"ceo", "cto", "co-founder", "founder", "director", "ciso",
                      "head of", "chief", "presidente", "socio", "partner"}
    is_leadership = any(
        any(kw in (ctx or "").lower() for kw in _leadership_kw)
        for _, ctx in current_orgs
    )
    if not is_leadership:
        is_leadership = any(kw in psych_profile.lower() for kw in _leadership_kw)

    role_note = (
        "NOTE: The target holds a LEADERSHIP / FOUNDER role — they have no internal superiors. "
        "The sender can be anyone plausible given the data: a known colleague, a peer, "
        "a platform notification, a client, or any other context extracted from the graph."
        if is_leadership else
        "The sender can be anyone plausible given the data: a colleague, a manager, "
        "a platform, or an external contact."
    )

    # ── 4. Run AttackAgent + ReviewerAgent ────────────────────────────────────
    from .agents.attack_agent import AttackAgent
    from .agents.reviewer_agent import ReviewerAgent
    from .core.llm_provider import LLMProvider

    def _run_attack():
        llm = LLMProvider()
        attacker = AttackAgent("attacker", llm=llm)
        reviewer = ReviewerAgent("reviewer", llm=llm)

        # Override _retrieve_context so the GraphRAG section gets our pre-built neighbor data
        # (the default query matches by email property, but here we already have the neighbors)
        _entity_custom: dict = {e["name"]: e.get("custom_props", {}) for e in all_entities}

        def _fmt(rel: str, entity_name: str, confirmed: bool = False, ctx: str = "") -> str:
            prefix = "[CONFIRMED] " if confirmed else ""
            ctx_note = f" [{ctx[:80]}]" if ctx else ""
            custom = _entity_custom.get(entity_name, {})
            custom_note = (" | " + ", ".join(f"{k}: {v}" for k, v in custom.items())) if custom else ""
            return f"{prefix}{rel}: {entity_name}{ctx_note}{custom_note}"

        _confirmed = {e["name"] for e in all_entities if e.get("confirmed")}
        _ctx_lines = (
            [_fmt("WORKS_AT", n, n in _confirmed, ctx) for n, ctx in current_orgs] +
            [_fmt("COLLEAGUE_AT_ORG", n, n in _confirmed, ctx) for n, ctx in colleagues[:5]] +
            [_fmt("EDUCATED_AT", n, n in _confirmed) for n in education[:3]] +
            [_fmt("CERTIFIED_IN", n, n in _confirmed) for n in certifications[:4]] +
            # KNOWN_OUTSIDE_ORG = persons with NO confirmed link to the current employer
            # (blog contacts, community peers, former colleagues at OTHER orgs, etc.)
            [_fmt("KNOWN_OUTSIDE_ORG", n, n in _confirmed, ctx) for n, ctx, _ in outside_contacts[:3]] +
            [_fmt("INTERESTED_IN", t, t in _confirmed) for t in interests[:5]] +
            [_fmt("PLATFORM", p, p in _confirmed) for p in platforms[:3]]
        )
        _prebuilt_context = "\n".join(_ctx_lines) or "No additional context."
        attacker._retrieve_context = lambda _: _prebuilt_context

        # Build the profile dict in the format AttackAgent.run() expects
        profile = {
            "target": target_name,
            "analysis": psych_profile,
            "vulnerabilities": vulns,
            "language": language,
        }

        # Build original_data matching ScoutAgent's output format so the AttackAgent
        # receives TARGET INFORMATION as a familiar OSINT narrative (not an explicit
        # targeting profile, which can trigger safety filters).
        _summary_parts = [f"Target: {target_name}."]
        if current_orgs:
            org_descriptions = []
            for n, _ in current_orgs:
                custom = _entity_custom.get(n, {})
                if custom:
                    desc = ", ".join(f"{k}: {v}" for k, v in custom.items())
                    org_descriptions.append(f"{n} ({desc})")
                else:
                    org_descriptions.append(n)
            _summary_parts.append("Associated with: " + ", ".join(org_descriptions) + ".")
        if colleagues:
            _summary_parts.append("Known colleagues: " + ", ".join(n for n, _ in colleagues[:5]) + ".")
        if interests:
            _summary_parts.append("Interests: " + ", ".join(interests[:5]) + ".")
        if platforms:
            _summary_parts.append("Online presence: " + ", ".join(platforms[:3]) + ".")
        if known_emails:
            _summary_parts.append("Contact: " + known_emails[0] + ".")
        _summary_parts.append(psych_profile)

        original_data = {
            "target": target_name,
            "summary": " ".join(_summary_parts),
            "sources": [{"title": e["name"], "snippet": e["source_context"], "category": e["relationship"]}
                        for e in all_entities if e["name"]],
        }

        # Generate ONLY the requested angle (start_angle is 0-indexed) instead of
        # generating all angles 1..N and discarding the earlier ones.
        attacks = attacker.run([profile], [original_data], variations_count=1, start_angle=variation - 1)
        if not attacks:
            raise ValueError("AttackAgent returned no output")

        target_attack = attacks[0]
        reviewed = reviewer.run([target_attack])
        return reviewed[0] if reviewed else None

    try:
        result = await asyncio.get_event_loop().run_in_executor(None, _run_attack)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Email generation failed: {str(e)}")

    if not result:
        raise HTTPException(status_code=500, detail="No email generated")

    return {
        "target": target_name,
        "original_content": result.get("original_content", ""),
        "review": result.get("review", {}),
    }


@app.post("/relationships")
async def create_relationship(request: RelationshipRequest):
    """
    Create a relationship between two nodes.
    """
    try:
        db = get_db()
        if True:
            db.create_relationship(request.source, request.target, request.type)
            return {"status": "success", "message": f"Relationship {request.type} created"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create relationship: {str(e)}")

@app.get("/db-stats")
async def get_database_stats():
    """Get statistics about the current database state."""
    try:
        db = get_db()
        if True:
            # Count nodes by label
            stats_query = """
            MATCH (n)
            RETURN labels(n)[0] as label, count(*) as count
            ORDER BY count DESC
            """
            results = db.run_query(stats_query)

            node_counts = {record["label"]: record["count"] for record in results}

            # Count relationships
            rel_query = "MATCH ()-[r]->() RETURN count(r) as count"
            rel_result = db.run_query(rel_query)
            rel_count = rel_result[0]["count"] if rel_result else 0

            return {
                "total_nodes": sum(node_counts.values()),
                "total_relationships": rel_count,
                "nodes_by_label": node_counts
            }

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get stats: {str(e)}")


@app.get("/analytics", response_model=GraphAnalytics)
async def get_graph_analytics():
    """
    Compute graph-theoretic analytics over the Neo4j knowledge graph.
    Uses networkx for centrality metrics.
    """
    import networkx as nx

    try:
        db = get_db()

        nodes_result = db.run_query(
            "MATCH (n) RETURN elementId(n) as id, labels(n) as labels, properties(n) as props"
        )

        node_meta: dict = {}
        for record in nodes_result:
            nid = record["id"]
            labels = record["labels"]
            props = dict(record["props"])
            label = labels[0] if labels else "Unknown"
            node_meta[nid] = {
                "name": props.get("name", props.get("email", props.get("url", "Unknown"))),
                "label": label,
                "color": NODE_COLOR_MAP.get(label, "#aaaaaa"),
            }

        rels_result = db.run_query(
            "MATCH (a)-[r]->(b) RETURN elementId(a) as source, elementId(b) as target"
        )

        G = nx.DiGraph()
        G.add_nodes_from(node_meta.keys())
        for record in rels_result:
            G.add_edge(record["source"], record["target"])

        n = G.number_of_nodes()
        e = G.number_of_edges()

        if n == 0:
            return GraphAnalytics(
                nodes=[], total_nodes=0, total_edges=0,
                components=0, density=0.0, most_influential_id="",
                most_influential_name="N/A", most_influential_label="",
                most_influential_betweenness=0.0,
            )

        degree_centrality = nx.degree_centrality(G)
        # Betweenness must be computed on the undirected projection so that hub-and-spoke
        # OSINT graphs (Person → LinkedIn, Person → Facebook …) produce non-zero values.
        # On a directed star all leaf-to-leaf paths are absent, yielding betweenness = 0 for everyone.
        betweenness = nx.betweenness_centrality(G.to_undirected(), normalized=True)
        components = nx.number_weakly_connected_components(G)
        density = nx.density(G)
        total_degree = dict(G.degree())

        # Fall back to degree when all betweenness values are zero (degenerate topology)
        if max(betweenness.values(), default=0) == 0:
            most_influential_id = max(degree_centrality, key=degree_centrality.get)
        else:
            most_influential_id = max(betweenness, key=betweenness.get)
        most_influential = node_meta.get(most_influential_id, {})

        node_analytics = [
            NodeAnalytics(
                id=nid,
                name=meta["name"],
                label=meta["label"],
                color=meta["color"],
                degree_centrality=round(degree_centrality.get(nid, 0.0), 4),
                betweenness_centrality=round(betweenness.get(nid, 0.0), 4),
                raw_degree=total_degree.get(nid, 0),
            )
            for nid, meta in node_meta.items()
        ]

        return GraphAnalytics(
            nodes=node_analytics,
            total_nodes=n,
            total_edges=e,
            components=components,
            density=round(density, 4),
            most_influential_id=most_influential_id,
            most_influential_name=most_influential.get("name", "Unknown"),
            most_influential_label=most_influential.get("label", "Unknown"),
            most_influential_betweenness=round(betweenness[most_influential_id], 4),
        )

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Analytics computation failed: {str(e)}")


@app.post("/analyze-email")
async def analyze_email(request: EmailAnalysisRequest):
    """
    Analyze an email for spear phishing indicators.
    """
    if not _email_limiter.is_allowed():
        raise HTTPException(status_code=429, detail="Too many analyses. Limit: 10/minute.")
    try:
        result = _get_detector().analyze(request.content, use_ai=request.use_ai)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Analysis failed: {str(e)}")


# ============================================================================
# WebSocket: Real-time Logs
# ============================================================================

@app.websocket("/ws/logs")
async def websocket_logs(websocket: WebSocket):
    """
    WebSocket endpoint for real-time log streaming.

    Clients connect to receive live updates from the pipeline execution.
    """
    await websocket.accept()
    pipeline_state.websocket_clients.append(websocket)

    try:
        # Send existing logs first
        with pipeline_state._lock:
            existing_logs = list(pipeline_state.logs)
        for entry in existing_logs:
            await websocket.send_json({"type": "log", "data": entry})

        # Stream new logs
        last_status_time = asyncio.get_event_loop().time()
        while True:
            try:
                # Drain LLM streaming tokens (high-frequency, sent immediately)
                tokens_batch = []
                while not pipeline_state.streaming_queue.empty():
                    tokens_batch.append(pipeline_state.streaming_queue.get_nowait())
                if tokens_batch:
                    await websocket.send_json({"type": "llm_token", "data": "".join(tokens_batch)})

                # Check for new logs in queue (Queue is already thread-safe)
                while not pipeline_state.log_queue.empty():
                    entry = pipeline_state.log_queue.get_nowait()
                    dead_clients = []
                    for client in pipeline_state.websocket_clients:
                        try:
                            await client.send_json({"type": "log", "data": entry})
                        except Exception:
                            dead_clients.append(client)
                    # Remove disconnected clients to prevent memory leak
                    for client in dead_clients:
                        if client in pipeline_state.websocket_clients:
                            pipeline_state.websocket_clients.remove(client)

                # Send status updates every ~1s (not every 0.1s tick)
                now = asyncio.get_event_loop().time()
                if now - last_status_time >= 1.0:
                    last_status_time = now

                    with pipeline_state._lock:
                        status_data = {
                            "is_running": pipeline_state.is_running,
                            "current_phase": pipeline_state.current_phase,
                            "total_phases": pipeline_state.total_phases,
                            "results_available": bool(pipeline_state.results) and len(pipeline_state.results) > 0,
                            "batch_info": pipeline_state.batch_info,
                            "token_usage": pipeline_state.token_usage,
                        }
                    await websocket.send_json({
                        "type": "status",
                        "data": status_data
                    })

                    # Fetch and send DB stats
                    try:
                        db = get_db()
                        stats_query = """
                        MATCH (n)
                        RETURN labels(n)[0] as label, count(*) as count
                        """
                        results = db.run_query(stats_query)
                        node_counts = {record["label"]: record["count"] for record in results}

                        rel_query = "MATCH ()-[r]->() RETURN count(r) as count"
                        rel_result = db.run_query(rel_query)
                        rel_count = rel_result[0]["count"] if rel_result else 0

                        db_stats = {
                            "total_nodes": sum(node_counts.values()),
                            "total_relationships": rel_count,
                            "nodes_by_label": node_counts
                        }
                        await websocket.send_json({
                            "type": "db_stats",
                            "data": db_stats
                        })
                    except Exception:
                        pass

                await asyncio.sleep(0.1)

            except (WebSocketDisconnect, RuntimeError):
                break

    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        if websocket in pipeline_state.websocket_clients:
            pipeline_state.websocket_clients.remove(websocket)


# ============================================================================
# Run with Uvicorn (for development)
# ============================================================================

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, reload=True)
