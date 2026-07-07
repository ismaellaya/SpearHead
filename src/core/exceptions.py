"""
SPEARHEAD Custom Exceptions
============================
Typed exception hierarchy so callers can distinguish failure modes
and handle them appropriately instead of catching bare Exception.
"""


class SpearheadError(Exception):
    """Base exception for all SPEARHEAD errors."""


# ---------------------------------------------------------------------------
# LLM-related errors
# ---------------------------------------------------------------------------

class LLMError(SpearheadError):
    """Base for LLM provider failures."""


class LLMConnectionError(LLMError):
    """Could not reach the LLM backend (Ollama / Gemini)."""


class LLMBlockedError(LLMError):
    """The LLM refused to generate content (safety filter, policy, etc.)."""


class LLMQuotaError(LLMError):
    """The LLM API quota is exhausted — retrying won't help."""


class LLMParsingError(LLMError):
    """The LLM returned content that could not be parsed as expected."""


# ---------------------------------------------------------------------------
# Graph database errors
# ---------------------------------------------------------------------------

class GraphDBError(SpearheadError):
    """Base for Neo4j / graph database failures."""


class GraphDBConnectionError(GraphDBError):
    """Could not connect to or communicate with Neo4j."""


class GraphDBQueryError(GraphDBError):
    """A Cypher query failed to execute."""


# ---------------------------------------------------------------------------
# Pipeline errors
# ---------------------------------------------------------------------------

class PipelineError(SpearheadError):
    """A pipeline phase failed in a way that should be reported upstream."""


class PipelinePhaseError(PipelineError):
    """A specific phase of the pipeline failed."""

    def __init__(self, phase: str, message: str, cause: Exception = None):
        self.phase = phase
        self.cause = cause
        super().__init__(f"[{phase}] {message}")
