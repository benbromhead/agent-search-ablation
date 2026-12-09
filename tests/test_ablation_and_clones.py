"""Tests for paired single-variable ablation, disposable clones, and metric rules."""

from __future__ import annotations

from demo.metrics import summarize_arms, validate_trace_export
from demo.models import CaseMetricRow, GoldLabel, resolve_fixtures_dir
from demo.receipt import load_pinned_repo
from demo.runner import ARM_NATIVE, ARM_SELECTOR, run_ablation


def test_fixture_ablation_invariants_and_read_only_repo() -> None:
    fixtures_dir = resolve_fixtures_dir()
    repo_dir = fixtures_dir / "synthetic_repo"
    _, digest_before = load_pinned_repo(repo_dir, repo_id="beacon-config-service", commit="811bac808d00")

    report = run_ablation(mode="fixture", fixtures_dir=fixtures_dir)

    _, digest_after = load_pinned_repo(repo_dir, repo_id="beacon-config-service", commit="811bac808d00")
    assert digest_before == digest_after, "Disposable clone execution must never mutate fixtures/synthetic_repo"

    assert report["synthetic_fixture_replay"] is True
    assert report["live_api_run"] is False
    assert validate_trace_export(report) == []

    summaries = {s["arm"]: s for s in report["arm_summaries"]}
    native = summaries[ARM_NATIVE]
    selector = summaries[ARM_SELECTOR]

    assert native["n_cases"] == 8
    assert selector["n_cases"] == 8
    assert native["tasks_passed"] == 3
    assert selector["tasks_passed"] == 5
    assert native["timeouts"] == 1
    assert selector["timeouts"] == 1
    assert native["failed_runs"] == 2
    assert selector["failed_runs"] == 1
    assert native["abstention_accuracy"] == 0.0
    assert selector["abstention_accuracy"] == 1.0

    # Offline fixture replay must keep measured tokens and costs null (never fabricated from chars).
    for summary in (native, selector):
        assert summary["total_measured_tokens"] is None
        assert summary["tokens_per_success"] is None
        assert summary["total_measured_cost_usd"] is None
        assert summary["total_network_roundtrip_ms"] is None
        assert summary["total_provider_latency_ms"] is None

    by_key = {(r["case_id"], r["arm"]): r for r in report["rows"]}

    # Cheaper native baseline wins outright on task_04 (selector replay hits deprecated decoy).
    t4_nat = by_key[("task_04_rate_limit_burst", ARM_NATIVE)]
    t4_sel = by_key[("task_04_rate_limit_burst", ARM_SELECTOR)]
    assert t4_nat["task_passed"] is True
    assert t4_nat["right_evidence"] is True
    assert t4_sel["valid_span"] is True
    assert t4_sel["right_evidence"] is False
    assert t4_sel["outcome"] == "wrong_evidence_valid_span"
    assert t4_sel["task_passed"] is False

    # No-effect ties where cheaper baseline uses fewer tool calls.
    for cid in ("task_01_unique_health_port", "task_03_unicode_sla_budget"):
        assert by_key[(cid, ARM_NATIVE)]["task_passed"] is True
        assert by_key[(cid, ARM_SELECTOR)]["task_passed"] is True
        assert by_key[(cid, ARM_NATIVE)]["tool_calls"] < by_key[(cid, ARM_SELECTOR)]["tool_calls"]

    # Retrieval-vs-completion separation on task_08 (right evidence, failed unit test in clone).
    for arm in (ARM_NATIVE, ARM_SELECTOR):
        t8 = by_key[("task_08_webhook_hmac_rotation", arm)]
        assert t8["valid_span"] is True
        assert t8["right_evidence"] is True
        assert t8["outcome"] == "failed_run"
        assert t8["task_passed"] is False
        assert t8["clone_test_result"]["executed"] is True
        assert t8["clone_test_result"]["passed"] is False

    # Timeout counted explicitly in both arms.
    for arm in (ARM_NATIVE, ARM_SELECTOR):
        t7 = by_key[("task_07_cross_module_audit_trace", arm)]
        assert t7["timed_out"] is True
        assert t7["outcome"] == "timeout"
        assert t7["task_passed"] is False


def test_tokens_per_success_and_trace_validation() -> None:
    gold = {
        "c1": GoldLabel("c1", False, "a.py", 0, 5, "hello"),
        "c2": GoldLabel("c2", False, "a.py", 0, 5, "hello"),
    }
    row_pass = CaseMetricRow(
        case_id="c1",
        task_kind="read_only_config",
        arm=ARM_SELECTOR,
        mode="live",
        condition="test",
        model="osp-gen1",
        version="0.1.0",
        status="answered",
        outcome="correct_evidence",
        valid_span=True,
        right_evidence=True,
        abstained=False,
        task_passed=True,
        timed_out=False,
        end_to_end_ms=100.0,
        local_exec_ms=10.0,
        network_roundtrip_ms=90.0,
        provider_latency_ms=40.0,
        tool_calls=3,
        files_read=["a.py"],
        files_read_chars=50,
        selector_input_chars=50,
        input_uncached_tokens=None,
        input_cached_tokens=None,
        output_tokens=None,
        selector_tokens=200,
        measured_cost=0.000006,
        receipts=[],
    )
    row_fail = CaseMetricRow(
        case_id="c2",
        task_kind="read_only_config",
        arm=ARM_SELECTOR,
        mode="live",
        condition="test",
        model="osp-gen1",
        version="0.1.0",
        status="error",
        outcome="error",
        valid_span=None,
        right_evidence=False,
        abstained=False,
        task_passed=False,
        timed_out=False,
        end_to_end_ms=50.0,
        local_exec_ms=50.0,
        network_roundtrip_ms=None,
        provider_latency_ms=None,
        tool_calls=3,
        files_read=["a.py"],
        files_read_chars=50,
        selector_input_chars=50,
        input_uncached_tokens=None,
        input_cached_tokens=None,
        output_tokens=None,
        selector_tokens=100,
        measured_cost=0.000003,
        receipts=[],
    )
    # 1 success out of 2 cases; total tokens = 200 + 100 = 300 -> tokens_per_success = 300.0
    summary = summarize_arms([row_pass, row_fail], gold)[0]
    assert summary["total_measured_tokens"] == 300
    assert summary["tokens_per_success"] == 300.0
    assert summary["errors"] == 1

    # Zero successes -> tokens_per_success is None (undefined).
    zero_summary = summarize_arms([row_fail], gold)[0]
    assert zero_summary["total_measured_tokens"] == 100
    assert zero_summary["tokens_per_success"] is None

    # Validator catches error/abstention conflation and missing keys.
    bad_trace = {
        "trace_schema_version": "1.0",
        "rows": [{"case_id": "c1", "status": "error", "abstained": True}],
    }
    errs = validate_trace_export(bad_trace)
    assert any("missing required fields" in e for e in errs)
    assert any("conflates status='error'" in e for e in errs)
