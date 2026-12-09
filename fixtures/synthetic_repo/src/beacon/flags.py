"""Feature flag evaluation with tenant and environment precedence."""

from __future__ import annotations


def evaluate_flag(
    name: str,
    tenant_flags: dict[str, bool],
    env_overrides: dict[str, bool],
    default: bool = False,
) -> bool:
    """Evaluate a feature flag.

    Bug: currently checks tenant_flags before env_overrides; intended v2 contract
    is env_overrides > tenant_flags > default.
    """
    if name in tenant_flags:
        return tenant_flags[name]
    if name in env_overrides:
        return env_overrides[name]
    return default
