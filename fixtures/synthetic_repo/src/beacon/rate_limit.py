"""Rate-limiting helpers for beacon-config-service."""

from __future__ import annotations

ENTERPRISE_BURST_MULTIPLIER = 2
LEGACY_V1_BURST_MULTIPLIER = 4


def legacy_rate_limit(base_rpm: int) -> int:
    """Deprecated v1 helper kept only for replay compatibility."""
    return base_rpm * LEGACY_V1_BURST_MULTIPLIER


def compute_burst_limit(base_rpm: int, tier: str = "standard") -> int:
    """Compute active v2 burst limit using ENTERPRISE_BURST_MULTIPLIER."""
    if tier == "enterprise":
        return base_rpm * ENTERPRISE_BURST_MULTIPLIER
    return base_rpm
