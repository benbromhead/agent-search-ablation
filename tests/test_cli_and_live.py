"""Tests for CLI behavior, wheel/cwd fixture lookup, and live Lanius API guardrails."""

from __future__ import annotations

import io
import json
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

import pytest

from demo.__main__ import main
from demo.lanius_client import (
    LaniusExtractClient,
    LiveAPIError,
    LiveCapExceededError,
    LiveConfigError,
)
from demo.models import resolve_fixtures_dir
from demo.runner import ARM_SELECTOR, run_ablation


def test_cli_fixture_mode_and_trace_validation(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    out_json = tmp_path / "ablation.json"
    rc = main(["search-ablation", "--mode", "fixture", "--json-out", str(out_json)])
    assert rc == 0
    captured = capsys.readouterr()
    assert "SYNTHETIC FIXTURE REPLAY" in captured.out
    assert "live API not run" in captured.out
    assert out_json.is_file()

    rc_val = main(["search-ablation", "--validate-trace", str(out_json)])
    assert rc_val == 0
    val_out = capsys.readouterr().out
    assert "Trace schema valid" in val_out


def test_resolve_fixtures_dir_cwd_fallback_for_wheel_install(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_cwd = tmp_path / "repo_checkout"
    (fake_cwd / "fixtures").mkdir(parents=True)
    (fake_cwd / "fixtures" / "tasks.json").write_text("{}", encoding="utf-8")

    # Simulate wheel install where demo/models.py lives in site-packages without adjacent fixtures/.
    fake_site_pkg_file = tmp_path / "site-packages" / "demo" / "models.py"
    fake_site_pkg_file.parent.mkdir(parents=True)
    fake_site_pkg_file.write_text("", encoding="utf-8")

    import demo.models as models_mod

    monkeypatch.setattr(models_mod, "__file__", str(fake_site_pkg_file))
    monkeypatch.chdir(fake_cwd)

    resolved = resolve_fixtures_dir()
    assert resolved == (fake_cwd / "fixtures").resolve()


def test_live_mode_fails_cleanly_without_api_key_and_never_falls_back(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.delenv("LANIUS_API_KEY", raising=False)
    rc = main(["search-ablation", "--mode", "live"])
    assert rc == 2
    captured = capsys.readouterr()
    assert "LANIUS_API_KEY" in captured.err
    assert "SYNTHETIC FIXTURE REPLAY" not in captured.out


def test_live_mode_enforces_max_calls_before_network(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("LANIUS_API_KEY", "test-secret-key-999")

    def _forbid_network(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("urlopen must not be called when --max-calls is exceeded")

    monkeypatch.setattr(urllib.request, "urlopen", _forbid_network)

    rc = main(["search-ablation", "--mode", "live", "--max-calls", "2"])
    assert rc == 2
    err = capsys.readouterr().err
    assert "--max-calls" in err
    assert "test-secret-key-999" not in err


def test_live_client_redacts_api_key_on_http_and_url_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    secret = "lan_live_super_secret_token_xyz"
    client = LaniusExtractClient(api_key=secret, max_calls=4)
    fixtures_dir = resolve_fixtures_dir()
    from demo.receipt import load_pinned_repo

    sources, _ = load_pinned_repo(fixtures_dir / "synthetic_repo", "beacon-config-service", "811bac808d00")
    sample_src = [sources["docs/runbook.md"]]

    # 1. HTTPError whose body echoes the secret and Bearer token.
    def _raise_http_error(req: Any, timeout: float = 30.0) -> Any:
        err_body = json.dumps(
            {
                "request_id": "req_err_1",
                "error": {
                    "code": "unauthorized",
                    "message": f"Invalid key {secret} in header Bearer {secret}",
                },
            }
        ).encode("utf-8")
        raise urllib.error.HTTPError(
            url=req.full_url,
            code=401,
            msg="Unauthorized",
            hdrs={},  # type: ignore[arg-type]
            fp=io.BytesIO(err_body),
        )

    monkeypatch.setattr(urllib.request, "urlopen", _raise_http_error)
    with pytest.raises(LiveAPIError) as exc_info:
        client.extract("test?", sample_src)
    assert secret not in str(exc_info.value)
    assert "[REDACTED]" in str(exc_info.value)

    # 2. URLError whose reason echoes the secret.
    def _raise_url_error(req: Any, timeout: float = 30.0) -> Any:
        raise urllib.error.URLError(f"proxy rejected Bearer {secret} ({secret})")

    monkeypatch.setattr(urllib.request, "urlopen", _raise_url_error)
    with pytest.raises(LiveAPIError) as exc_info2:
        client.extract("test?", sample_src)
    assert secret not in str(exc_info2.value)
    assert "[REDACTED]" in str(exc_info2.value)


def test_live_mode_mocked_success_and_error_distinct_from_abstention(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    secret = "lan_live_mock_secret_abc"
    seen_requests: list[dict[str, Any]] = []

    class _FakeResp:
        def __init__(self, payload: dict[str, Any]) -> None:
            self._data = json.dumps(payload).encode("utf-8")

        def read(self) -> bytes:
            return self._data

        def __enter__(self) -> _FakeResp:
            return self

        def __exit__(self, *args: Any) -> None:
            return None

    def _fake_urlopen(req: urllib.request.Request, timeout: float = 30.0) -> Any:
        assert req.get_header("Authorization") == f"Bearer {secret}"
        body = json.loads(req.data.decode("utf-8"))  # type: ignore[union-attr]
        seen_requests.append(body)
        if "SAML" in body["question"]:
            # Simulate a 503 API error on one case to verify status="error" != status="abstained".
            raise urllib.error.HTTPError(
                url=req.full_url,
                code=503,
                msg="Service Unavailable",
                hdrs={},  # type: ignore[arg-type]
                fp=io.BytesIO(
                    json.dumps(
                        {
                            "request_id": "req_503",
                            "error": {"code": "service_unavailable", "message": f"retry later {secret}"},
                        }
                    ).encode("utf-8")
                ),
            )
        return _FakeResp(
            {
                "request_id": "req_live_ok_1",
                "model": "osp-gen1",
                "lane": "short",
                "status": "answered",
                "uncertain": False,
                "confidence": 0.99,
                "spans": [
                    {
                        "source_id": "docs/runbook.md",
                        "start": 77,
                        "end": 238,
                        "text": (
                            "- EU-Central (`eu-fra-1`, Café edge PoP): p99 dispatch latency must stay below "
                            "`850 μs` — breaches trigger an automatic `€450` monthly SLA credit cap per tenant."
                        ),
                        "score": 0.99,
                    }
                ],
                "diagnostics": {"latency_ms": 42.5, "windows": 1, "windows_left_out": 0},
                "billing": {
                    "input_tokens": 512,
                    "nano_usd_per_token": 30,
                    "amount_nano_usd": 15360,
                    "price_version": "osp-gen1-v1",
                    "status": "settled",
                },
            }
        )

    monkeypatch.setattr(urllib.request, "urlopen", _fake_urlopen)

    report = run_ablation(
        mode="live",
        case_filter=["task_03_unicode_sla_budget", "task_06_unconfigured_saml_issuer"],
        max_calls=2,
        api_key=secret,
    )
    assert report["live_api_run"] is True
    assert report["synthetic_fixture_replay"] is False
    assert len(seen_requests) == 2
    assert all(req["return_evidence"] is True for req in seen_requests)

    by_key = {(r["case_id"], r["arm"]): r for r in report["rows"]}
    ok_row = by_key[("task_03_unicode_sla_budget", ARM_SELECTOR)]
    assert ok_row["status"] == "answered"
    assert ok_row["outcome"] == "correct_evidence"
    assert ok_row["selector_tokens"] == 512
    assert ok_row["measured_cost"] == pytest.approx(0.00001536)
    assert ok_row["provider_latency_ms"] == 42.5
    assert ok_row["input_uncached_tokens"] is None
    assert ok_row["request_id"] == "req_live_ok_1"

    err_row = by_key[("task_06_unconfigured_saml_issuer", ARM_SELECTOR)]
    assert err_row["status"] == "error"
    assert err_row["outcome"] == "error"
    assert err_row["abstained"] is False
    assert err_row["task_passed"] is False
    assert secret not in (err_row["error_detail"] or "")
    assert "[REDACTED]" in (err_row["error_detail"] or "")


def test_live_client_return_evidence_empty_with_trailing_span_and_error_statuses(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    secret = "lan_live_unit_test_secret"
    fixtures_dir = resolve_fixtures_dir()
    from demo.receipt import load_pinned_repo

    sources, _ = load_pinned_repo(
        fixtures_dir / "synthetic_repo", "beacon-config-service", "811bac808d00"
    )
    runbook = sources["docs/runbook.md"]

    class _FakeResp:
        def __init__(self, payload: dict[str, Any]) -> None:
            self._data = json.dumps(payload).encode("utf-8")

        def read(self) -> bytes:
            return self._data

        def __enter__(self) -> _FakeResp:
            return self

        def __exit__(self, *args: Any) -> None:
            return None

    # 1. return_evidence=True validates both spans and evidence, dropping invalid evidence
    full_line = (
        "- EU-Central (`eu-fra-1`, Café edge PoP): p99 dispatch latency must stay below "
        "`850 μs` — breaches trigger an automatic `€450` monthly SLA credit cap per tenant."
    )
    ev_start = runbook.text.index(full_line)
    ev_end = ev_start + len(full_line)
    ans_start = runbook.text.index("850 μs")
    ans_end = ans_start + len("850 μs")

    responses: list[dict[str, Any]] = [
        {
            "request_id": "req_ev_ok",
            "model": "osp-gen1",
            "lane": "short",
            "status": "answered",
            "spans": [
                {
                    "source_id": "docs/runbook.md",
                    "start": ans_start,
                    "end": ans_end,
                    "text": "850 μs",
                    "score": 0.94,
                }
            ],
            "evidence": [
                {
                    "source_id": "docs/runbook.md",
                    "start": ev_start,
                    "end": ev_end,
                    "text": full_line,
                },
                {
                    "source_id": "docs/runbook.md",
                    "start": 0,
                    "end": 5,
                    "text": "WRONG",
                },
            ],
            "diagnostics": {"latency_ms": 39.0},
            "billing": {"input_tokens": 199, "amount_nano_usd": 5970, "status": "settled"},
        },
        {
            "request_id": "req_empty_trailing",
            "model": "osp-gen1",
            "lane": "short",
            "status": "empty",
            "spans": [
                {
                    "source_id": "docs/runbook.md",
                    "start": ans_start,
                    "end": ans_end,
                    "text": "850 μs",
                    "score": 0.05,
                }
            ],
            "diagnostics": {"latency_ms": 28.0},
            "billing": {"input_tokens": 191, "amount_nano_usd": 5730, "status": "settled"},
        },
        {
            "request_id": "req_insuff_trailing",
            "model": "osp-gen1",
            "lane": "short",
            "status": "insufficient",
            "spans": [
                {
                    "source_id": "docs/runbook.md",
                    "start": ans_start,
                    "end": ans_end,
                    "text": "850 μs",
                    "score": 0.11,
                }
            ],
            "diagnostics": {"latency_ms": 27.0},
            "billing": {"input_tokens": 191, "amount_nano_usd": 5730, "status": "settled"},
        },
        {
            "request_id": "req_status_error",
            "model": "osp-gen1",
            "lane": "short",
            "status": "error",
            "spans": [],
            "diagnostics": {"latency_ms": 15.0},
            "billing": {"input_tokens": 100, "amount_nano_usd": 3000, "status": "settled"},
        },
        {
            "request_id": "req_answered_zero",
            "model": "osp-gen1",
            "lane": "short",
            "status": "answered",
            "spans": [],
            "diagnostics": {"latency_ms": 18.0},
            "billing": {"input_tokens": 120, "amount_nano_usd": 3600, "status": "settled"},
        },
    ]
    call_idx = {"i": 0}

    def _fake_urlopen(req: urllib.request.Request, timeout: float = 30.0) -> Any:
        body = json.loads(req.data.decode("utf-8"))  # type: ignore[union-attr]
        assert body["return_evidence"] is True
        payload = responses[call_idx["i"]]
        call_idx["i"] += 1
        return _FakeResp(payload)

    monkeypatch.setattr(urllib.request, "urlopen", _fake_urlopen)

    client = LaniusExtractClient(api_key=secret, max_calls=10)
    r_ok = client.extract("SLA?", [runbook])
    assert r_ok.status == "answered"
    assert len(r_ok.validated_spans) == 1
    assert r_ok.validated_spans[0].valid_span is True
    assert len(r_ok.validated_evidence_spans) == 1
    assert r_ok.validated_evidence_spans[0].quoted_text == full_line
    assert r_ok.diagnostics_note is not None and "dropped 1 invalid evidence span" in r_ok.diagnostics_note

    r_empty = client.extract("SAML?", [runbook])
    assert r_empty.status == "abstained"
    assert r_empty.api_status == "empty"
    assert r_empty.spans == []
    assert r_empty.validated_spans == []
    assert r_empty.diagnostics_note is not None and "ignored 1 low-confidence span" in r_empty.diagnostics_note

    r_insuff = client.extract("SAML?", [runbook])
    assert r_insuff.status == "abstained"
    assert r_insuff.api_status == "insufficient"
    assert r_insuff.spans == []

    r_err = client.extract("SAML?", [runbook])
    assert r_err.status == "error"
    assert r_err.diagnostics_note == "unexpected_api_status:error"

    r_zero = client.extract("SAML?", [runbook])
    assert r_zero.status == "error"
    assert r_zero.diagnostics_note == "missing_spans_for_status:answered"

    # End-to-end runner check: empty-with-trailing-span abstains cleanly on task_06,
    # while answered-with-0-spans records status="error" (not abstained).
    call_idx["i"] = 1
    report = run_ablation(
        mode="live",
        case_filter=["task_06_unconfigured_saml_issuer"],
        max_calls=1,
        api_key=secret,
    )
    row_abst = next(r for r in report["rows"] if r["arm"] == ARM_SELECTOR)
    assert row_abst["status"] == "abstained"
    assert row_abst["outcome"] == "correct_abstention"
    assert row_abst["abstained"] is True
    assert row_abst["task_passed"] is True

    call_idx["i"] = 4
    report_err = run_ablation(
        mode="live",
        case_filter=["task_06_unconfigured_saml_issuer"],
        max_calls=1,
        api_key=secret,
    )
    row_err = next(r for r in report_err["rows"] if r["arm"] == ARM_SELECTOR)
    assert row_err["status"] == "error"
    assert row_err["outcome"] == "error"
    assert row_err["abstained"] is False
    assert row_err["task_passed"] is False
    assert row_err["selector_tokens"] == 120
