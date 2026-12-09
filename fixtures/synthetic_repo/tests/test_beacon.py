"""Baseline unit tests for beacon-config-service (synthetic toy fixture)."""

from __future__ import annotations

import hashlib
import hmac
import unittest
from pathlib import Path

from beacon.audit import redact_audit_headers, verify_webhook_hmac
from beacon.flags import evaluate_flag
from beacon.rate_limit import compute_burst_limit
from beacon.router import dispatch_route, resolve_staging_retry_limit
from beacon.settings import get_health_port

REPO_ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = REPO_ROOT / "config"


class BeaconBaselineTests(unittest.TestCase):
    def test_health_port_is_positive_int(self) -> None:
        self.assertGreater(get_health_port(), 1024)

    def test_staging_retry_limit_loads(self) -> None:
        self.assertGreaterEqual(resolve_staging_retry_limit(CONFIG_DIR), 1)

    def test_burst_limit_standard_unchanged(self) -> None:
        self.assertEqual(compute_burst_limit(100, tier="standard"), 100)

    def test_flag_tenant_fallback(self) -> None:
        self.assertTrue(evaluate_flag("beta_ui", {"beta_ui": True}, {}, default=False))
        self.assertFalse(evaluate_flag("beta_ui", {}, {}, default=False))

    def test_audit_redacts_auth(self) -> None:
        cleaned = redact_audit_headers({"Authorization": "Bearer secret", "X-Trace-Id": "t1"})
        self.assertEqual(cleaned["Authorization"], "[REDACTED]")
        self.assertEqual(cleaned["X-Trace-Id"], "t1")

    def test_dispatch_route(self) -> None:
        out = dispatch_route("/v2/check", {"X-Trace-Id": "abc"})
        self.assertEqual(out, {"path": "/v2/check", "trace_id": "abc"})

    def test_primary_webhook_hmac(self) -> None:
        sig = hmac.new(b"k1", b"body", hashlib.sha256).hexdigest()
        self.assertTrue(verify_webhook_hmac(b"body", sig, "k1"))


if __name__ == "__main__":
    unittest.main()
