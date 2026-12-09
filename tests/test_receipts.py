"""Tests for evidence receipt invariants, Unicode offsets, and manifest separation."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from demo.models import resolve_fixtures_dir
from demo.receipt import build_verified_receipt, load_pinned_repo


def test_unicode_code_point_receipt_and_utf8_byte_rejection() -> None:
    fixtures_dir = resolve_fixtures_dir()
    tasks_raw = json.loads((fixtures_dir / "tasks.json").read_text(encoding="utf-8"))
    sources, _ = load_pinned_repo(
        fixtures_dir / "synthetic_repo",
        repo_id=tasks_raw["repo"]["repo_id"],
        commit=tasks_raw["repo"]["commit"],
        expected_manifest_sha256=tasks_raw["repo"]["manifest_sha256"],
    )

    runbook = sources["docs/runbook.md"]
    quote = (
        "- EU-Central (`eu-fra-1`, Café edge PoP): p99 dispatch latency must stay below "
        "`850 μs` — breaches trigger an automatic `€450` monthly SLA credit cap per tenant."
    )
    start = runbook.text.index(quote)
    end = start + len(quote)

    receipt = build_verified_receipt(runbook, start, end, quote)
    assert receipt.valid_span is True
    assert receipt.status == "valid"
    assert receipt.start == 77
    assert receipt.end == 238
    assert receipt.start_line == 5
    assert receipt.end_line == 5
    assert runbook.text[receipt.start : receipt.end] == receipt.quoted_text
    assert receipt.submitted_text_sha256 == runbook.sha256

    # UTF-8 byte offsets differ by +6 bytes on this Unicode line and must be rejected.
    utf8_start = len(runbook.text[:start].encode("utf-8"))
    utf8_end = len(runbook.text[:end].encode("utf-8"))
    assert utf8_end != end
    bad_utf8 = build_verified_receipt(runbook, utf8_start, utf8_end, quote)
    assert bad_utf8.valid_span is False
    assert bad_utf8.status == "invalid_span"
    assert bad_utf8.start_line is None


def test_receipt_rejects_invalid_bounds_and_mismatches() -> None:
    fixtures_dir = resolve_fixtures_dir()
    sources, _ = load_pinned_repo(
        fixtures_dir / "synthetic_repo",
        repo_id="beacon-config-service",
        commit="811bac808d00",
    )
    settings = sources["src/beacon/settings.py"]

    for bad_start, bad_end, text in [
        (-1, 5, settings.text[:5]),
        (10, 10, ""),
        (20, 10, "x"),
        (0, len(settings.text) + 1, settings.text),
        (0, 10, "wrong text"),
    ]:
        r = build_verified_receipt(settings, bad_start, bad_end, text)
        assert r.valid_span is False
        assert r.status == "invalid_span"

    bool_r = build_verified_receipt(settings, True, 5, settings.text[1:5])  # type: ignore[arg-type]
    assert bool_r.valid_span is False


def test_repo_manifest_digest_rejects_tampering_and_crlf(tmp_path: Path) -> None:
    fixtures_dir = resolve_fixtures_dir()
    with pytest.raises(ValueError, match="manifest digest mismatch"):
        load_pinned_repo(
            fixtures_dir / "synthetic_repo",
            repo_id="beacon-config-service",
            commit="811bac808d00",
            expected_manifest_sha256="0" * 64,
        )

    crlf_repo = tmp_path / "crlf_repo"
    crlf_repo.mkdir()
    (crlf_repo / "sample.txt").write_bytes(b"line1\r\nline2\r\n")
    with pytest.raises(ValueError, match="CRLF"):
        load_pinned_repo(crlf_repo, repo_id="toy", commit="deadbeef")


def test_tasks_manifest_has_no_gold_labels() -> None:
    fixtures_dir = resolve_fixtures_dir()
    tasks_raw = json.loads((fixtures_dir / "tasks.json").read_text(encoding="utf-8"))
    forbidden_keys = {
        "expect_abstention",
        "expected_path",
        "expected_start",
        "expected_end",
        "expected_text",
        "decoy_paths",
        "acceptance_test_code",
    }
    for task in tasks_raw["tasks"]:
        assert forbidden_keys.isdisjoint(task.keys())
