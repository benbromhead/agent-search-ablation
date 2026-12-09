"""Metric aggregation, external trace validation, and terminal report formatting."""

from __future__ import annotations

from typing import Any

from .models import CaseMetricRow, GoldLabel

REQUIRED_ROW_FIELDS = frozenset(
    {
        "case_id",
        "arm",
        "mode",
        "model",
        "version",
        "status",
        "outcome",
        "valid_span",
        "right_evidence",
        "abstained",
        "task_passed",
        "timed_out",
        "end_to_end_ms",
        "tool_calls",
        "input_uncached_tokens",
        "input_cached_tokens",
        "output_tokens",
        "selector_tokens",
        "measured_cost",
    }
)


def summarize_arms(
    rows: list[CaseMetricRow],
    gold_labels: dict[str, GoldLabel],
) -> list[dict[str, Any]]:
    """Aggregate per-arm metrics separating evidence retrieval from task completion."""
    by_arm: dict[str, list[CaseMetricRow]] = {}
    for row in rows:
        by_arm.setdefault(row.arm, []).append(row)

    summaries: list[dict[str, Any]] = []
    for arm, arm_rows in by_arm.items():
        n_total = len(arm_rows)
        tasks_passed = sum(1 for r in arm_rows if r.task_passed)
        timeouts = sum(1 for r in arm_rows if r.timed_out or r.outcome == "timeout")
        errors = sum(1 for r in arm_rows if r.status == "error" or r.outcome == "error")
        failed_runs = sum(1 for r in arm_rows if r.outcome == "failed_run")
        wrong_valid = sum(1 for r in arm_rows if r.outcome == "wrong_evidence_valid_span")
        invalid_spans = sum(1 for r in arm_rows if r.outcome == "invalid_span")

        # Separate evidence retrieval on answerable vs unanswerable tasks.
        answerable = [r for r in arm_rows if not gold_labels[r.case_id].expect_abstention]
        unanswerable = [r for r in arm_rows if gold_labels[r.case_id].expect_abstention]

        ans_right = sum(1 for r in answerable if r.right_evidence and not r.timed_out and r.status != "error")
        ans_attempted = sum(
            1 for r in answerable if not r.abstained and not r.timed_out and r.status != "error"
        )
        evidence_recall = round(ans_right / len(answerable), 3) if answerable else None
        evidence_coverage = round(ans_attempted / len(answerable), 3) if answerable else None

        unans_correct = sum(1 for r in unanswerable if r.abstained and r.right_evidence)
        abstention_accuracy = round(unans_correct / len(unanswerable), 3) if unanswerable else None

        # Separate ordinary edit-task completion from read-only retrieval tasks.
        edit_rows = [r for r in arm_rows if r.task_kind in {"config_edit", "feature_edit"}]
        edit_passed = sum(1 for r in edit_rows if r.task_passed)

        total_tool_calls = sum(r.tool_calls for r in arm_rows)
        total_files_read_chars = sum(r.files_read_chars for r in arm_rows)

        sel_chars_values = [r.selector_input_chars for r in arm_rows if r.selector_input_chars is not None]
        total_selector_input_chars = sum(sel_chars_values) if sel_chars_values else None

        # Sum measured tokens across all calls (never double-counting; null if unmeasured).
        measured_token_sum = 0
        any_measured_tokens = False
        for r in arm_rows:
            for tok_field in (
                r.input_uncached_tokens,
                r.input_cached_tokens,
                r.output_tokens,
                r.selector_tokens,
            ):
                if tok_field is not None:
                    measured_token_sum += tok_field
                    any_measured_tokens = True

        total_measured_tokens: int | None = measured_token_sum if any_measured_tokens else None
        tokens_per_success: float | None = (
            round(total_measured_tokens / tasks_passed, 2)
            if total_measured_tokens is not None and tasks_passed > 0
            else None
        )

        cost_values = [r.measured_cost for r in arm_rows if r.measured_cost is not None]
        total_measured_cost: float | None = round(sum(cost_values), 9) if cost_values else None

        total_local_ms = round(sum(r.local_exec_ms for r in arm_rows), 2)
        net_values = [r.network_roundtrip_ms for r in arm_rows if r.network_roundtrip_ms is not None]
        total_network_ms = round(sum(net_values), 2) if net_values else None
        prov_values = [r.provider_latency_ms for r in arm_rows if r.provider_latency_ms is not None]
        total_provider_ms = round(sum(prov_values), 2) if prov_values else None

        summaries.append(
            {
                "arm": arm,
                "n_cases": n_total,
                "tasks_passed": tasks_passed,
                "task_pass_rate": round(tasks_passed / n_total, 3) if n_total else None,
                "edit_tasks_total": len(edit_rows),
                "edit_tasks_passed": edit_passed,
                "evidence_recall": evidence_recall,
                "evidence_coverage": evidence_coverage,
                "abstention_accuracy": abstention_accuracy,
                "valid_span_wrong_evidence": wrong_valid,
                "invalid_spans": invalid_spans,
                "failed_runs": failed_runs,
                "timeouts": timeouts,
                "errors": errors,
                "total_tool_calls": total_tool_calls,
                "total_files_read_chars": total_files_read_chars,
                "total_selector_input_chars": total_selector_input_chars,
                "total_measured_tokens": total_measured_tokens,
                "tokens_per_success": tokens_per_success,
                "total_measured_cost_usd": total_measured_cost,
                "total_local_exec_ms": total_local_ms,
                "total_network_roundtrip_ms": total_network_ms,
                "total_provider_latency_ms": total_provider_ms,
            }
        )

    return summaries


def validate_trace_export(payload: dict[str, Any]) -> list[str]:
    """Validate that an exported trace (from this or another runner) satisfies the schema."""
    errors: list[str] = []
    if not isinstance(payload, dict):
        return ["trace payload must be a JSON object"]
    if not payload.get("trace_schema_version"):
        errors.append("missing trace_schema_version")
    rows = payload.get("rows")
    if not isinstance(rows, list) or not rows:
        errors.append("rows must be a non-empty list")
        return errors

    for idx, row in enumerate(rows):
        if not isinstance(row, dict):
            errors.append(f"rows[{idx}] must be an object")
            continue
        missing = sorted(REQUIRED_ROW_FIELDS - set(row.keys()))
        if missing:
            errors.append(f"rows[{idx}] missing required fields: {', '.join(missing)}")
        if row.get("status") == "error" and row.get("abstained") is True:
            errors.append(f"rows[{idx}] conflates status='error' with abstained=True")
    return errors


def format_terminal_report(report: dict[str, Any]) -> str:
    """Render a compact, readable terminal summary with explicit replay/live labelling."""
    mode = report["mode"]
    banner = (
        "SYNTHETIC FIXTURE REPLAY"
        if report["synthetic_fixture_replay"]
        else "LIVE LANIUS API RUN"
    )
    repo = report["repo"]
    contract = report["ablation_contract"]
    lines: list[str] = [
        f"=== agent-search-ablation :: {report['variant']} [{banner}] ===",
        f"Status      : {report['live_api_note']}",
        f"Condition   : {contract['condition']} (runner={contract['runner_version']}, N={contract['task_count']})",
        f"Pinned repo : {repo['repo_id']} @ {repo['commit']} (files={repo['file_count']}, line_endings={repo['line_endings']})",
        f"Prompt hash : sha256={contract['prompt_template_sha256'][:16]}... | Cache: {report['cache_condition']}",
        f"Budgets     : max_tool_calls={contract['budgets']['max_tool_calls']}, "
        f"timeout_ms={contract['budgets']['timeout_ms']}, max_files_read={contract['budgets']['max_files_read']}",
        "",
        "Arm Summary (chars are NOT tokens; null = unmeasured in offline replay; p95 omitted for N=8):",
        (
            f"{'Arm':<28} {'Pass':<6} {'Edits':<6} {'Recall':<7} {'Cov':<6} {'Abst':<6} "
            f"{'WrongV':<7} {'Fail':<5} {'TOut':<5} {'Err':<4} {'Calls':<6} {'ReadCh':<7} "
            f"{'SelCh':<7} {'MeasTok':<8} {'CostUSD'}"
        ),
        "-" * 130,
    ]

    for s in report["arm_summaries"]:
        pass_str = f"{s['tasks_passed']}/{s['n_cases']}"
        edits_str = f"{s['edit_tasks_passed']}/{s['edit_tasks_total']}"
        rec_str = f"{s['evidence_recall']:.3f}" if s["evidence_recall"] is not None else "null"
        cov_str = f"{s['evidence_coverage']:.3f}" if s["evidence_coverage"] is not None else "null"
        abst_str = f"{s['abstention_accuracy']:.3f}" if s["abstention_accuracy"] is not None else "null"
        sel_ch = str(s["total_selector_input_chars"]) if s["total_selector_input_chars"] is not None else "-"
        tok = str(s["total_measured_tokens"]) if s["total_measured_tokens"] is not None else "null"
        cost = (
            f"${s['total_measured_cost_usd']:.6f}"
            if s["total_measured_cost_usd"] is not None
            else "null"
        )
        lines.append(
            f"{s['arm']:<28} {pass_str:<6} {edits_str:<6} {rec_str:<7} {cov_str:<6} {abst_str:<6} "
            f"{s['valid_span_wrong_evidence']:<7} {s['failed_runs']:<5} {s['timeouts']:<5} "
            f"{s['errors']:<4} {s['total_tool_calls']:<6} {s['total_files_read_chars']:<7} "
            f"{sel_ch:<7} {tok:<8} {cost}"
        )

    lines.append("")
    lines.append("Per-Task Paired Comparison (evidence retrieval vs task completion):")
    lines.append(
        f"{'Case ID':<34} {'Native Outcome':<26} {'Pass':<5} {'Calls':<6} | "
        f"{'Native+Sel Outcome':<26} {'Pass':<5} {'Calls':<6}"
    )
    lines.append("-" * 118)

    rows = report["rows"]
    by_case: dict[str, dict[str, dict[str, Any]]] = {}
    case_order: list[str] = []
    for r in rows:
        cid = r["case_id"]
        if cid not in by_case:
            by_case[cid] = {}
            case_order.append(cid)
        by_case[cid][r["arm"]] = r

    for cid in case_order:
        nat = by_case[cid].get("native_search", {})
        sel = by_case[cid].get("native_search_plus_selector", {})
        lines.append(
            f"{cid:<34} {str(nat.get('outcome', '-')):<26} "
            f"{('yes' if nat.get('task_passed') else 'no'):<5} {str(nat.get('tool_calls', '-')):<6} | "
            f"{str(sel.get('outcome', '-')):<26} "
            f"{('yes' if sel.get('task_passed') else 'no'):<5} {str(sel.get('tool_calls', '-')):<6}"
        )

    # Highlight one verified Unicode receipt, one baseline-wins failure receipt, and one retrieval!=completion case.
    sample_unicode = _find_row(rows, "task_03_unicode_sla_budget", "native_search_plus_selector")
    sample_wrong_valid = _find_row(rows, "task_04_rate_limit_burst", "native_search_plus_selector")
    sample_failed_run = _find_row(rows, "task_08_webhook_hmac_rotation", "native_search_plus_selector")

    if sample_unicode and sample_unicode.get("receipts"):
        r = sample_unicode["receipts"][0]
        lines.extend(
            [
                "",
                "Sample Verified Receipt (Unicode code-point offsets — exact slice verified):",
                f"  case={sample_unicode['case_id']} arm={sample_unicode['arm']} "
                f"valid_span={sample_unicode['valid_span']} right_evidence={sample_unicode['right_evidence']} "
                f"task_passed={sample_unicode['task_passed']}",
                f"  path={r['path']} commit={r['commit']} sha256={r['submitted_text_sha256'][:16]}...",
                f"  code_points=[{r['start']}, {r['end']}) lines=L{r['start_line']}-L{r['end_line']}",
                f"  quote={r['quoted_text']!r}",
            ]
        )

    if sample_wrong_valid and sample_wrong_valid.get("receipts"):
        r = sample_wrong_valid["receipts"][0]
        clone_msg = (sample_wrong_valid.get("clone_test_result") or {}).get("summary", "")
        lines.extend(
            [
                "",
                "Sample Failure Receipt (Cheaper baseline wins; valid slice != right evidence):",
                f"  case={sample_wrong_valid['case_id']} arm={sample_wrong_valid['arm']} "
                f"valid_span={sample_wrong_valid['valid_span']} right_evidence={sample_wrong_valid['right_evidence']} "
                f"task_passed={sample_wrong_valid['task_passed']}",
                f"  path={r['path']} commit={r['commit']} code_points=[{r['start']}, {r['end']}) "
                f"lines=L{r['start_line']}-L{r['end_line']}",
                f"  quote={r['quoted_text']!r}",
                f"  clone_test={clone_msg}",
            ]
        )

    if sample_failed_run:
        clone_msg = (sample_failed_run.get("clone_test_result") or {}).get("summary", "")
        lines.extend(
            [
                "",
                "Sample Retrieval-vs-Completion Split (Right evidence, failed unit test in disposable clone):",
                f"  case={sample_failed_run['case_id']} arm={sample_failed_run['arm']} "
                f"valid_span={sample_failed_run['valid_span']} right_evidence={sample_failed_run['right_evidence']} "
                f"outcome={sample_failed_run['outcome']} task_passed={sample_failed_run['task_passed']}",
                f"  clone_test={clone_msg}",
            ]
        )

    return "\n".join(lines)


def _find_row(rows: list[dict[str, Any]], case_id: str, arm: str) -> dict[str, Any] | None:
    for row in rows:
        if row.get("case_id") == case_id and row.get("arm") == arm:
            return row
    return None
