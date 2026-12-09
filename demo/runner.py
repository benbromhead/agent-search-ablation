"""Paired single-variable search ablation reference runner."""

from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import RUNNER_VERSION, TRACE_SCHEMA_VERSION
from .clone_eval import run_disposable_clone_tests, select_candidate_edit
from .lanius_client import (
    DEFAULT_MAX_CALLS,
    DEFAULT_MODEL,
    LaniusExtractClient,
    LiveAPIError,
)
from .models import (
    CaseMetricRow,
    EvidenceReceipt,
    GoldLabel,
    SourceFile,
    TaskSpec,
    resolve_fixtures_dir,
)
from .receipt import build_verified_receipt, load_pinned_repo, sha256_text
from .search import run_native_search

ARM_NATIVE = "native_search"
ARM_SELECTOR = "native_search_plus_selector"
ARMS = (ARM_NATIVE, ARM_SELECTOR)


def load_fixture_bundle(fixtures_dir: Path) -> dict[str, Any]:
    """Load and verify the pinned synthetic repo, task manifest, gold labels, and replay."""
    tasks_raw = json.loads((fixtures_dir / "tasks.json").read_text(encoding="utf-8"))
    gold_raw = json.loads((fixtures_dir / "gold_labels.json").read_text(encoding="utf-8"))
    replay_raw = json.loads((fixtures_dir / "selector_replay.json").read_text(encoding="utf-8"))

    repo_meta = tasks_raw["repo"]
    repo_dir = fixtures_dir / "synthetic_repo"
    sources, manifest_sha256 = load_pinned_repo(
        repo_root=repo_dir,
        repo_id=repo_meta["repo_id"],
        commit=repo_meta["commit"],
        expected_manifest_sha256=repo_meta.get("manifest_sha256"),
    )

    prompt_path = fixtures_dir / tasks_raw["ablation_contract"]["prompt_template_path"]
    prompt_text = prompt_path.read_text(encoding="utf-8")
    prompt_sha256 = sha256_text(prompt_text)

    tasks = [
        TaskSpec(
            case_id=t["case_id"],
            kind=t["kind"],
            title=t["title"],
            question=t["question"],
            search_terms=list(t.get("search_terms", [])),
            symbol_queries=list(t.get("symbol_queries", [])),
        )
        for t in tasks_raw["tasks"]
    ]

    gold_labels: dict[str, GoldLabel] = {}
    for cid, g in gold_raw["cases"].items():
        gold_labels[cid] = GoldLabel(
            case_id=cid,
            expect_abstention=bool(g["expect_abstention"]),
            expected_path=g.get("expected_path"),
            expected_start=g.get("expected_start"),
            expected_end=g.get("expected_end"),
            expected_text=g.get("expected_text"),
            decoy_paths=list(g.get("decoy_paths", [])),
            decoy_substrings=list(g.get("decoy_substrings", [])),
            acceptance_test_name=g.get("acceptance_test_name"),
            acceptance_test_code=g.get("acceptance_test_code"),
        )

    return {
        "fixtures_dir": fixtures_dir,
        "repo_dir": repo_dir,
        "repo_meta": repo_meta,
        "manifest_sha256": manifest_sha256,
        "ablation_contract": tasks_raw["ablation_contract"],
        "prompt_sha256": prompt_sha256,
        "sources": sources,
        "tasks": tasks,
        "gold_labels": gold_labels,
        "replay": replay_raw,
    }


def evaluate_evidence(receipts: list[EvidenceReceipt], gold: GoldLabel) -> tuple[bool | None, bool, bool]:
    """Separate valid_span, right_evidence, and abstained independently.

    Returns (valid_span, right_evidence, abstained).
    - A syntactically valid verbatim quote from a wrong/decoy location returns
      `(True, False, False)`.
    - An empty span list with no invalid span represents abstention (`abstained=True`).
    """
    if not receipts:
        if gold.expect_abstention:
            return None, True, True
        return None, False, True

    any_valid = any(r.valid_span for r in receipts)
    all_valid = all(r.valid_span for r in receipts)
    if not any_valid:
        return False, False, False

    if gold.expect_abstention:
        # Cited text on an unanswerable task -> valid slice, wrong evidence, not abstained.
        return all_valid, False, False

    matched = False
    for r in receipts:
        if not r.valid_span:
            continue
        if gold.expected_path and r.path != gold.expected_path:
            continue
        if any(decoy in r.quoted_text for decoy in gold.decoy_substrings):
            continue
        # Check span overlap with expected code-point bounds or exact expected text containment.
        if (
            gold.expected_start is not None
            and gold.expected_end is not None
            and r.start < gold.expected_end
            and r.end > gold.expected_start
        ):
            matched = True
            break
        if gold.expected_text and (
            gold.expected_text in r.quoted_text or r.quoted_text in gold.expected_text
        ):
            matched = True
            break

    return all_valid, matched, False


def classify_outcome(
    *,
    status: str,
    timed_out: bool,
    valid_span: bool | None,
    right_evidence: bool,
    abstained: bool,
    expect_abstention: bool,
    task_kind: str,
    clone_passed: bool | None,
) -> tuple[str, bool]:
    """Classify per-case outcome and task_passed separately from evidence retrieval."""
    if status == "error":
        return "error", False
    if timed_out or status == "timeout":
        return "timeout", False

    if expect_abstention:
        if abstained and right_evidence:
            return "correct_abstention", True
        if valid_span:
            return "wrong_evidence_valid_span", False
        return "invalid_span", False

    # Answerable tasks:
    if abstained:
        return "false_abstention", False
    if valid_span is False:
        return "invalid_span", False
    if not right_evidence:
        if task_kind in {"config_edit", "feature_edit"} and clone_passed is False:
            return "wrong_evidence_valid_span", False
        return "wrong_evidence_valid_span", False

    # Evidence is valid and right; now evaluate completion separately for edit tasks.
    if task_kind in {"config_edit", "feature_edit"}:
        if clone_passed:
            return "correct_evidence", True
        return "failed_run", False

    return "correct_evidence", True


def run_ablation(
    *,
    mode: str = "fixture",
    fixtures_dir: str | Path | None = None,
    case_filter: list[str] | None = None,
    max_calls: int = DEFAULT_MAX_CALLS,
    live_model: str = DEFAULT_MODEL,
    live_effort: str = "auto",
    api_key: str | None = None,
    api_base: str | None = None,
    client: LaniusExtractClient | None = None,
) -> dict[str, Any]:
    """Run the paired single-variable search ablation benchmark."""
    if mode not in {"fixture", "live"}:
        raise ValueError(f"Unsupported mode {mode!r}; expected 'fixture' or 'live'.")

    resolved_dir = resolve_fixtures_dir(fixtures_dir)
    bundle = load_fixture_bundle(resolved_dir)
    sources: dict[str, SourceFile] = bundle["sources"]
    all_tasks: list[TaskSpec] = bundle["tasks"]
    gold_labels: dict[str, GoldLabel] = bundle["gold_labels"]
    replay = bundle["replay"]
    contract = bundle["ablation_contract"]
    repo_dir: Path = bundle["repo_dir"]
    budgets = contract["budgets"]
    max_files_read = int(budgets["max_files_read"])
    timeout_budget_ms = float(budgets["timeout_ms"])

    if case_filter:
        wanted = set(case_filter)
        tasks = [t for t in all_tasks if t.case_id in wanted]
        unknown = sorted(wanted - {t.case_id for t in tasks})
        if unknown:
            raise ValueError(f"Unknown case_id(s): {', '.join(unknown)}")
    else:
        tasks = list(all_tasks)

    live_client: LaniusExtractClient | None = None
    if mode == "live":
        live_client = client or LaniusExtractClient(
            api_key=api_key,
            api_base=api_base,
            model=live_model,
            effort=live_effort,
            max_calls=max_calls,
        )
        # Fail fast before any network call if requested tasks exceed --max-calls.
        live_client.check_budget(len(tasks))

    live_run_nonce = uuid.uuid4().hex[:12] if mode == "live" else ""
    rows: list[CaseMetricRow] = []
    candidate_edits = replay.get("candidate_edits", {})
    native_timeouts = set(replay.get("native_timeout_cases", []))
    selector_replays = replay.get("selector_responses", {})

    for task in tasks:
        gold = gold_labels[task.case_id]

        # ---- Arm 1: native_search (grep + AST symbol search + selective reads) ----
        t0 = time.perf_counter()
        native_out = run_native_search(task, sources, max_files_read=max_files_read)

        if mode == "fixture" and task.case_id in native_timeouts:
            local_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            rows.append(
                CaseMetricRow(
                    case_id=task.case_id,
                    task_kind=task.kind,
                    arm=ARM_NATIVE,
                    mode=mode,
                    condition=contract["condition"],
                    model="native-lexical-ast-baseline",
                    version=RUNNER_VERSION,
                    status="timeout",
                    outcome="timeout",
                    valid_span=None,
                    right_evidence=False,
                    abstained=False,
                    task_passed=False,
                    timed_out=True,
                    end_to_end_ms=timeout_budget_ms,
                    local_exec_ms=local_ms,
                    network_roundtrip_ms=None,
                    provider_latency_ms=None,
                    tool_calls=native_out.tool_calls,
                    files_read=[f.path for f in native_out.candidate_files],
                    files_read_chars=native_out.files_read_chars,
                    selector_input_chars=None,
                    input_uncached_tokens=None,
                    input_cached_tokens=None,
                    output_tokens=None,
                    selector_tokens=None,
                    measured_cost=None,
                    receipts=[],
                    clone_test_result=None,
                    error_detail=f"exceeded locked task timeout budget ({int(timeout_budget_ms)} ms)",
                )
            )
        else:
            native_receipts = [native_out.best_receipt] if native_out.best_receipt else []
            valid_span, right_evidence, abstained = evaluate_evidence(native_receipts, gold)

            clone_res = None
            tool_calls = native_out.tool_calls
            if task.kind in {"config_edit", "feature_edit"}:
                edit = select_candidate_edit(task.case_id, ARM_NATIVE, native_receipts, candidate_edits)
                clone_res = run_disposable_clone_tests(repo_dir, edit, gold)
                if clone_res.executed:
                    tool_calls += 1

            status = "abstained" if abstained else "answered"
            outcome, task_passed = classify_outcome(
                status=status,
                timed_out=False,
                valid_span=valid_span,
                right_evidence=right_evidence,
                abstained=abstained,
                expect_abstention=gold.expect_abstention,
                task_kind=task.kind,
                clone_passed=clone_res.passed if clone_res else None,
            )
            local_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            rows.append(
                CaseMetricRow(
                    case_id=task.case_id,
                    task_kind=task.kind,
                    arm=ARM_NATIVE,
                    mode=mode,
                    condition=contract["condition"],
                    model="native-lexical-ast-baseline",
                    version=RUNNER_VERSION,
                    status=status,
                    outcome=outcome,
                    valid_span=valid_span,
                    right_evidence=right_evidence,
                    abstained=abstained,
                    task_passed=task_passed,
                    timed_out=False,
                    end_to_end_ms=local_ms,
                    local_exec_ms=local_ms,
                    network_roundtrip_ms=None,
                    provider_latency_ms=None,
                    tool_calls=tool_calls,
                    files_read=[f.path for f in native_out.candidate_files],
                    files_read_chars=native_out.files_read_chars,
                    selector_input_chars=None,
                    input_uncached_tokens=None,
                    input_cached_tokens=None,
                    output_tokens=None,
                    selector_tokens=None,
                    measured_cost=None,
                    receipts=[r.to_dict() for r in native_receipts],
                    clone_test_result=clone_res.to_dict() if clone_res else None,
                )
            )

        # ---- Arm 2: native_search_plus_selector (same candidate files + evidence selector) ----
        t1 = time.perf_counter()
        sel_native_out = run_native_search(task, sources, max_files_read=max_files_read)
        selector_sources = sel_native_out.candidate_files
        selector_in_chars = sum(len(s.text) for s in selector_sources)
        sel_tool_calls = sel_native_out.tool_calls + 1  # +1 select_evidence call

        if mode == "fixture":
            replay_entry = selector_replays[task.case_id]
            if replay_entry.get("timed_out"):
                local_ms = round((time.perf_counter() - t1) * 1000.0, 2)
                rows.append(
                    CaseMetricRow(
                        case_id=task.case_id,
                        task_kind=task.kind,
                        arm=ARM_SELECTOR,
                        mode=mode,
                        condition=contract["condition"],
                        model="synthetic-fixture-replay",
                        version=RUNNER_VERSION,
                        status="timeout",
                        outcome="timeout",
                        valid_span=None,
                        right_evidence=False,
                        abstained=False,
                        task_passed=False,
                        timed_out=True,
                        end_to_end_ms=float(replay_entry.get("simulated_elapsed_ms", timeout_budget_ms)),
                        local_exec_ms=local_ms,
                        network_roundtrip_ms=None,
                        provider_latency_ms=None,
                        tool_calls=sel_tool_calls,
                        files_read=[f.path for f in selector_sources],
                        files_read_chars=sel_native_out.files_read_chars,
                        selector_input_chars=selector_in_chars,
                        input_uncached_tokens=None,
                        input_cached_tokens=None,
                        output_tokens=None,
                        selector_tokens=None,
                        measured_cost=None,
                        receipts=[],
                        clone_test_result=None,
                        error_detail=f"exceeded locked task timeout budget ({int(timeout_budget_ms)} ms)",
                    )
                )
                continue

            sel_receipts = _validate_spans(replay_entry.get("spans", []), sources)
            valid_span, right_evidence, abstained = evaluate_evidence(sel_receipts, gold)

            clone_res = None
            if task.kind in {"config_edit", "feature_edit"}:
                edit = select_candidate_edit(task.case_id, ARM_SELECTOR, sel_receipts, candidate_edits)
                clone_res = run_disposable_clone_tests(repo_dir, edit, gold)
                if clone_res.executed:
                    sel_tool_calls += 1

            status = "abstained" if abstained else "answered"
            outcome, task_passed = classify_outcome(
                status=status,
                timed_out=False,
                valid_span=valid_span,
                right_evidence=right_evidence,
                abstained=abstained,
                expect_abstention=gold.expect_abstention,
                task_kind=task.kind,
                clone_passed=clone_res.passed if clone_res else None,
            )
            local_ms = round((time.perf_counter() - t1) * 1000.0, 2)
            rows.append(
                CaseMetricRow(
                    case_id=task.case_id,
                    task_kind=task.kind,
                    arm=ARM_SELECTOR,
                    mode=mode,
                    condition=contract["condition"],
                    model="synthetic-fixture-replay",
                    version=RUNNER_VERSION,
                    status=status,
                    outcome=outcome,
                    valid_span=valid_span,
                    right_evidence=right_evidence,
                    abstained=abstained,
                    task_passed=task_passed,
                    timed_out=False,
                    end_to_end_ms=local_ms,
                    local_exec_ms=local_ms,
                    network_roundtrip_ms=None,
                    provider_latency_ms=None,
                    tool_calls=sel_tool_calls,
                    files_read=[f.path for f in selector_sources],
                    files_read_chars=sel_native_out.files_read_chars,
                    selector_input_chars=selector_in_chars,
                    input_uncached_tokens=None,
                    input_cached_tokens=None,
                    output_tokens=None,
                    selector_tokens=None,
                    measured_cost=None,
                    receipts=[r.to_dict() for r in sel_receipts],
                    clone_test_result=clone_res.to_dict() if clone_res else None,
                )
            )
        else:
            # Live mode: call Lanius POST /v1/extract with exact pinned candidate files.
            assert live_client is not None
            try:
                extract_resp = live_client.extract(
                    question=task.question,
                    sources=selector_sources,
                    idempotency_key=f"ablation-{bundle['repo_meta']['commit']}-{task.case_id}-{live_run_nonce}",
                )
            except LiveAPIError as exc:
                # Keep status="error" strictly separate from status="abstained"!
                local_ms = round((time.perf_counter() - t1) * 1000.0, 2)
                rows.append(
                    CaseMetricRow(
                        case_id=task.case_id,
                        task_kind=task.kind,
                        arm=ARM_SELECTOR,
                        mode=mode,
                        condition="live_selector_with_local_clone_eval",
                        model=live_client.model,
                        version=RUNNER_VERSION,
                        status="error",
                        outcome="error",
                        valid_span=None,
                        right_evidence=False,
                        abstained=False,
                        task_passed=False,
                        timed_out=False,
                        end_to_end_ms=local_ms,
                        local_exec_ms=local_ms,
                        network_roundtrip_ms=None,
                        provider_latency_ms=None,
                        tool_calls=sel_tool_calls,
                        files_read=[f.path for f in selector_sources],
                        files_read_chars=sel_native_out.files_read_chars,
                        selector_input_chars=selector_in_chars,
                        input_uncached_tokens=None,
                        input_cached_tokens=None,
                        output_tokens=None,
                        selector_tokens=None,
                        measured_cost=None,
                        receipts=[],
                        clone_test_result=None,
                        error_detail=str(exc),
                    )
                )
                continue

            if extract_resp.status == "error":
                total_ms = round((time.perf_counter() - t1) * 1000.0, 2)
                local_only_ms = round(max(0.0, total_ms - extract_resp.network_roundtrip_ms), 2)
                rows.append(
                    CaseMetricRow(
                        case_id=task.case_id,
                        task_kind=task.kind,
                        arm=ARM_SELECTOR,
                        mode=mode,
                        condition="live_selector_with_local_clone_eval",
                        model=extract_resp.model or live_client.model,
                        version=RUNNER_VERSION,
                        status="error",
                        outcome="error",
                        valid_span=None,
                        right_evidence=False,
                        abstained=False,
                        task_passed=False,
                        timed_out=False,
                        end_to_end_ms=total_ms,
                        local_exec_ms=local_only_ms,
                        network_roundtrip_ms=round(extract_resp.network_roundtrip_ms, 2),
                        provider_latency_ms=extract_resp.provider_latency_ms,
                        tool_calls=sel_tool_calls,
                        files_read=[f.path for f in selector_sources],
                        files_read_chars=sel_native_out.files_read_chars,
                        selector_input_chars=selector_in_chars,
                        input_uncached_tokens=None,
                        input_cached_tokens=None,
                        output_tokens=None,
                        selector_tokens=extract_resp.input_tokens,
                        measured_cost=extract_resp.measured_cost_usd,
                        receipts=[],
                        clone_test_result=None,
                        error_detail=extract_resp.diagnostics_note or f"api_status={extract_resp.api_status}",
                        request_id=extract_resp.request_id,
                    )
                )
                continue

            if extract_resp.status == "abstained":
                sel_receipts = []
            elif extract_resp.validated_spans:
                sel_receipts = list(extract_resp.validated_spans)
            else:
                sel_receipts = _validate_spans(extract_resp.spans, sources)
            valid_span, right_evidence, abstained = evaluate_evidence(sel_receipts, gold)

            clone_res = None
            if task.kind in {"config_edit", "feature_edit"}:
                edit = select_candidate_edit(task.case_id, ARM_SELECTOR, sel_receipts, candidate_edits)
                clone_res = run_disposable_clone_tests(repo_dir, edit, gold)
                if clone_res.executed:
                    sel_tool_calls += 1

            status = "abstained" if abstained else "answered"
            outcome, task_passed = classify_outcome(
                status=status,
                timed_out=False,
                valid_span=valid_span,
                right_evidence=right_evidence,
                abstained=abstained,
                expect_abstention=gold.expect_abstention,
                task_kind=task.kind,
                clone_passed=clone_res.passed if clone_res else None,
            )
            total_ms = round((time.perf_counter() - t1) * 1000.0, 2)
            local_only_ms = round(max(0.0, total_ms - extract_resp.network_roundtrip_ms), 2)
            rows.append(
                CaseMetricRow(
                    case_id=task.case_id,
                    task_kind=task.kind,
                    arm=ARM_SELECTOR,
                    mode=mode,
                    condition="live_selector_with_local_clone_eval",
                    model=extract_resp.model or live_client.model,
                    version=RUNNER_VERSION,
                    status=status,
                    outcome=outcome,
                    valid_span=valid_span,
                    right_evidence=right_evidence,
                    abstained=abstained,
                    task_passed=task_passed,
                    timed_out=False,
                    end_to_end_ms=total_ms,
                    local_exec_ms=local_only_ms,
                    network_roundtrip_ms=round(extract_resp.network_roundtrip_ms, 2),
                    provider_latency_ms=extract_resp.provider_latency_ms,
                    tool_calls=sel_tool_calls,
                    files_read=[f.path for f in selector_sources],
                    files_read_chars=sel_native_out.files_read_chars,
                    selector_input_chars=selector_in_chars,
                    input_uncached_tokens=None,
                    input_cached_tokens=None,
                    output_tokens=None,
                    selector_tokens=extract_resp.input_tokens,
                    measured_cost=extract_resp.measured_cost_usd,
                    receipts=[r.to_dict() for r in sel_receipts],
                    clone_test_result=clone_res.to_dict() if clone_res else None,
                    request_id=extract_resp.request_id,
                    evidence_spans=[r.to_dict() for r in extract_resp.validated_evidence_spans],
                )
            )

    from .metrics import summarize_arms

    arm_summaries = summarize_arms(rows, gold_labels)
    return {
        "trace_schema_version": TRACE_SCHEMA_VERSION,
        "variant": "search-ablation",
        "mode": mode,
        "synthetic_fixture_replay": mode == "fixture",
        "live_api_run": mode == "live",
        "live_api_note": (
            "SYNTHETIC FIXTURE REPLAY — live API not run; provider tokens and costs are null."
            if mode == "fixture"
            else f"Live Lanius API run (model={live_model}); downstream coding-LLM tokens remain null."
        ),
        "run_timestamp_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "cache_condition": "not_applicable_offline_fixture" if mode == "fixture" else "provider_default_uncached",
        "repo": {
            "repo_id": bundle["repo_meta"]["repo_id"],
            "commit": bundle["repo_meta"]["commit"],
            "manifest_sha256": bundle["manifest_sha256"],
            "line_endings": bundle["repo_meta"]["line_endings"],
            "file_count": len(sources),
        },
        "ablation_contract": {
            **contract,
            "prompt_template_sha256": bundle["prompt_sha256"],
            "task_count": len(tasks),
        },
        "arm_summaries": arm_summaries,
        "rows": [r.to_dict() for r in rows],
    }


def _validate_spans(
    raw_spans: list[dict[str, Any]],
    sources: dict[str, SourceFile],
) -> list[EvidenceReceipt]:
    """Re-validate every returned span client-side against exact pinned text."""
    receipts: list[EvidenceReceipt] = []
    for sp in raw_spans:
        sid = str(sp.get("source_id", ""))
        src = sources.get(sid)
        if src is None:
            receipts.append(
                EvidenceReceipt(
                    source_id=sid,
                    repo_id="unknown",
                    commit="unknown",
                    path=sid,
                    submitted_text_sha256="",
                    start=int(sp.get("start", -1)) if isinstance(sp.get("start"), int) else -1,
                    end=int(sp.get("end", -1)) if isinstance(sp.get("end"), int) else -1,
                    start_line=None,
                    end_line=None,
                    quoted_text=str(sp.get("text", "")),
                    status="invalid_span",
                    valid_span=False,
                    validation_error=f"unknown source_id: {sid!r}",
                    score=sp.get("score"),
                )
            )
            continue
        receipts.append(
            build_verified_receipt(
                source=src,
                start=sp.get("start"),
                end=sp.get("end"),
                quoted_text=str(sp.get("text", "")),
                score=sp.get("score"),
            )
        )
    return receipts
