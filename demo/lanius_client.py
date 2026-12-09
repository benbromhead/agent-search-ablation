"""Optional live client for the Lanius POST /v1/extract API.

Explicitly opt-in via `--mode live`. Requires `LANIUS_API_KEY` from the
environment, enforces a `--max-calls` cap before issuing network calls, never
silently falls back to fixture mode, and redacts the API key from all error
messages and diagnostics.
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any

from .models import SourceFile

DEFAULT_API_BASE = "https://api.lanius.ai"
DEFAULT_MODEL = "osp-gen1"
DEFAULT_MAX_CALLS = 8
DEFAULT_TIMEOUT_SECONDS = 30.0

_BEARER_RE = re.compile(r"(Bearer\s+)([^\s\"',;]+)", re.IGNORECASE)


class LiveConfigError(RuntimeError):
    """Raised when live mode is requested without required configuration."""


class LiveCapExceededError(RuntimeError):
    """Raised when planned live calls exceed the configured --max-calls cap."""


class LiveAPIError(RuntimeError):
    """Raised when the Lanius API returns an HTTP or transport error."""


@dataclass(frozen=True)
class ExtractResponse:
    """Normalized subset of Lanius POST /v1/extract 200 JSON response."""

    request_id: str | None
    model: str | None
    lane: str | None
    status: str
    uncertain: bool
    confidence: float | None
    spans: list[dict[str, Any]]
    provider_latency_ms: float | None
    network_roundtrip_ms: float
    input_tokens: int | None
    measured_cost_usd: float | None
    billing_status: str | None


def redact_secret(text: str, secret: str) -> str:
    """Scrub API keys and Bearer tokens from error strings before surfacing them."""
    cleaned = text
    if secret:
        cleaned = cleaned.replace(secret, "[REDACTED]")
    cleaned = _BEARER_RE.sub(r"\1[REDACTED]", cleaned)
    return cleaned


class LaniusExtractClient:
    """Minimal stdlib HTTP client for Lanius `POST /v1/extract`."""

    def __init__(
        self,
        api_key: str | None = None,
        api_base: str | None = None,
        model: str = DEFAULT_MODEL,
        effort: str = "auto",
        max_calls: int = DEFAULT_MAX_CALLS,
        timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> None:
        raw_key = api_key if api_key is not None else os.environ.get("LANIUS_API_KEY", "")
        self._api_key = raw_key.strip()
        if not self._api_key:
            raise LiveConfigError(
                "LANIUS_API_KEY is not set. Live mode is opt-in and will not fall back "
                "to fixture mode. Set LANIUS_API_KEY in the environment or rerun with "
                "`--mode fixture`."
            )
        if max_calls < 1:
            raise LiveCapExceededError(f"--max-calls must be >= 1, got {max_calls}")

        raw_base = (
            api_base if api_base is not None else os.environ.get("LANIUS_API_BASE", DEFAULT_API_BASE)
        )
        self.api_base = raw_base.rstrip("/")
        self.model = model
        self.effort = effort
        self.max_calls = max_calls
        self.timeout_seconds = timeout_seconds
        self.calls_made = 0

    def __repr__(self) -> str:
        return (
            f"LaniusExtractClient(api_base={self.api_base!r}, model={self.model!r}, "
            f"max_calls={self.max_calls}, calls_made={self.calls_made})"
        )

    def check_budget(self, planned_calls: int) -> None:
        """Fail fast before any network call if planned calls exceed max_calls."""
        if self.calls_made + planned_calls > self.max_calls:
            raise LiveCapExceededError(
                f"Planned live calls ({self.calls_made + planned_calls}) exceed "
                f"--max-calls cap ({self.max_calls}). Pass a higher --max-calls or "
                "select fewer tasks with --cases."
            )

    def extract(
        self,
        question: str,
        sources: list[SourceFile],
        idempotency_key: str | None = None,
    ) -> ExtractResponse:
        """Call POST /v1/extract with exact pinned source texts."""
        self.check_budget(1)
        self.calls_made += 1

        payload = {
            "question": question,
            "sources": [
                {
                    "source_id": src.source_id,
                    "name": src.path,
                    "text": src.text,
                }
                for src in sources
            ],
            "model": self.model,
            "effort": self.effort,
            "return_evidence": True,
        }
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key[:128]

        url = f"{self.api_base}/v1/extract"
        request = urllib.request.Request(url=url, data=body, headers=headers, method="POST")

        started = time.perf_counter()
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as resp:
                raw = resp.read().decode("utf-8")
                elapsed_ms = (time.perf_counter() - started) * 1000.0
                parsed = json.loads(raw)
        except urllib.error.HTTPError as exc:
            detail = redact_secret(_safe_error_detail(exc), self._api_key)
            raise LiveAPIError(f"Lanius API HTTP {exc.code}: {detail}") from None
        except urllib.error.URLError as exc:
            reason = redact_secret(str(exc.reason), self._api_key)
            raise LiveAPIError(f"Lanius API network error: {reason}") from None
        except (TimeoutError, json.JSONDecodeError) as exc:
            detail = redact_secret(str(exc), self._api_key)
            raise LiveAPIError(f"Lanius API response error ({type(exc).__name__}): {detail}") from None

        diagnostics = parsed.get("diagnostics") or {}
        billing = parsed.get("billing") or {}

        input_tokens = billing.get("input_tokens")
        if not isinstance(input_tokens, int) or isinstance(input_tokens, bool):
            input_tokens = None

        amount_nano = billing.get("amount_nano_usd")
        measured_cost_usd: float | None = None
        if isinstance(amount_nano, (int, float)) and not isinstance(amount_nano, bool):
            measured_cost_usd = float(amount_nano) / 1_000_000_000.0

        provider_latency = diagnostics.get("latency_ms")
        if not isinstance(provider_latency, (int, float)) or isinstance(provider_latency, bool):
            provider_latency = None
        else:
            provider_latency = float(provider_latency)

        spans = parsed.get("spans") or []
        if not spans and parsed.get("evidence"):
            spans = parsed["evidence"]

        return ExtractResponse(
            request_id=parsed.get("request_id"),
            model=parsed.get("model", self.model),
            lane=parsed.get("lane"),
            status=str(parsed.get("status", "empty")),
            uncertain=bool(parsed.get("uncertain", False)),
            confidence=parsed.get("confidence"),
            spans=list(spans),
            provider_latency_ms=provider_latency,
            network_roundtrip_ms=elapsed_ms,
            input_tokens=input_tokens,
            measured_cost_usd=measured_cost_usd,
            billing_status=billing.get("status"),
        )


def _safe_error_detail(exc: urllib.error.HTTPError) -> str:
    """Extract Lanius error envelope fields safely."""
    try:
        body = exc.read().decode("utf-8", errors="replace")
        data = json.loads(body)
        err = data.get("error") or {}
        req_id = data.get("request_id", "unknown")
        code = err.get("code", "http_error")
        msg = err.get("message", "request failed")
        return f"code={code} request_id={req_id} message={msg}"
    except Exception:
        return str(exc.reason) if hasattr(exc, "reason") else "request failed"
