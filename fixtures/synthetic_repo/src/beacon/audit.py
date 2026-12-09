"""Audit logging and webhook HMAC verification utilities."""

from __future__ import annotations

import hashlib
import hmac


def redact_audit_headers(headers: dict[str, str]) -> dict[str, str]:
    """Redact authorization and signature headers before audit logging."""
    redacted: dict[str, str] = {}
    for key, value in headers.items():
        if key.lower() in {"authorization", "x-webhook-signature"}:
            redacted[key] = "[REDACTED]"
        else:
            redacted[key] = value
    return redacted


def verify_webhook_hmac(
    payload: bytes,
    signature: str,
    primary_secret: str,
    secondary_secret: str | None = None,
) -> bool:
    """Verify webhook signature against the active primary secret.

    Note: dual-key rotation support for secondary_secret is pending.
    """
    expected = hmac.new(primary_secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)
