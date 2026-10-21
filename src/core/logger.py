"""
SPEARHEAD Logging Configuration
==============================
Centralised logger that:
  1. Writes to stderr (always visible during development).
  2. Forwards messages to a pluggable callback so the API layer can
     feed them into PipelineState / WebSocket without relying on
     sys.stdout monkey-patching.
"""

import logging
import sys
from typing import Callable, Optional

_LOG_FORMAT = "[%(asctime)s] %(levelname)-7s [%(name)s] %(message)s"
_DATE_FORMAT = "%H:%M:%S"

# Global callback that the API layer can set to receive every log line.
# Signature:  callback(formatted_message: str) -> None
_log_sink: Optional[Callable[[str], None]] = None


class _SinkHandler(logging.Handler):
    """Handler that forwards formatted records to the registered sink."""

    def emit(self, record: logging.LogRecord) -> None:
        if _log_sink is not None:
            try:
                _log_sink(self.format(record))
            except Exception:
                pass  # never let logging errors crash the app


class _SinkFormatter(logging.Formatter):
    """Plain message for the dashboard; WARNING+ lines get a ``[LEVEL]`` prefix
    so the console can colour them without guessing from the text."""

    def format(self, record: logging.LogRecord) -> str:
        message = super().format(record)
        if record.levelno >= logging.WARNING:
            return f"[{record.levelname}] {message}"
        return message


def set_log_sink(callback: Optional[Callable[[str], None]]) -> None:
    """Register (or clear) the function that receives every log message."""
    global _log_sink
    _log_sink = callback


def get_logger(name: str) -> logging.Logger:
    """Return a child logger under the ``spearhead`` namespace."""
    return logging.getLogger(f"spearhead.{name}")


def setup_logging(level: int = logging.INFO) -> None:
    """Initialise the root ``spearhead`` logger (call once at startup)."""
    root = logging.getLogger("spearhead")
    if root.handlers:
        return  # already configured

    root.setLevel(level)

    formatter = logging.Formatter(_LOG_FORMAT, datefmt=_DATE_FORMAT)

    # Console handler (stderr so it doesn't mix with stdout captures)
    console = logging.StreamHandler(sys.stderr)
    console.setFormatter(formatter)
    root.addHandler(console)

    # Sink handler for dashboard / WebSocket forwarding
    sink = _SinkHandler()
    sink.setFormatter(_SinkFormatter("%(message)s"))  # plain for WS, level-tagged if WARNING+
    root.addHandler(sink)
