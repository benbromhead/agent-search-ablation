"""Request routing and retry policy resolution."""

from __future__ import annotations

from pathlib import Path

from .settings import load_retry_config


def resolve_staging_retry_limit(config_dir: Path) -> int:
    """Return the active v2 staging retry limit from config/staging.toml."""
    retry_cfg = load_retry_config(config_dir, environment="staging")
    return int(retry_cfg["max_retries"])


def dispatch_route(path: str, headers: dict[str, str]) -> dict[str, str]:
    """Route a request and attach normalized trace metadata."""
    trace_id = headers.get("X-Trace-Id", "anonymous")
    return {"path": path, "trace_id": trace_id}
