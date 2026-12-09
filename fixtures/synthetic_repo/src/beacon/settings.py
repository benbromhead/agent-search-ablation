"""Service settings loader for beacon-config-service."""

from __future__ import annotations

import tomllib
from pathlib import Path

DEFAULT_HEALTH_PORT = 8081


def load_retry_config(config_dir: Path, environment: str = "defaults") -> dict[str, int | bool]:
    """Load active v2 retry configuration for the requested environment."""
    target = config_dir / ("staging.toml" if environment == "staging" else "defaults.toml")
    data = tomllib.loads(target.read_text(encoding="utf-8"))
    return dict(data["retry"])


def get_health_port() -> int:
    """Return the active default health-check port."""
    return DEFAULT_HEALTH_PORT
