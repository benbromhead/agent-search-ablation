"""Disposable-clone edit application and isolated unit-test verification.

Never modifies `fixtures/synthetic_repo/`. Every edit evaluation copies the
pinned repository into a fresh `tempfile.TemporaryDirectory()`, applies the
candidate replacement, runs both the baseline `unittest` suite and the
separated task acceptance test from `fixtures/gold_labels.json`, and deletes
the temporary clone automatically on exit.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

from .models import CloneTestResult, EvidenceReceipt, GoldLabel


def select_candidate_edit(
    case_id: str,
    arm: str,
    receipts: list[EvidenceReceipt],
    candidate_edits: dict[str, Any],
) -> dict[str, str] | None:
    """Resolve the candidate file edit driven by the arm's retrieved evidence."""
    spec = candidate_edits.get(case_id)
    if not spec:
        return None

    valid_receipts = [r for r in receipts if r.valid_span]
    if not valid_receipts:
        return None
    primary = valid_receipts[0]

    if "by_evidence" in spec:
        for rule in spec["by_evidence"]:
            if rule["match_substring"] in primary.quoted_text:
                return {
                    "path": rule["path"],
                    "target": rule["target"],
                    "replacement": rule["replacement"],
                }

    if "by_arm" in spec and arm in spec["by_arm"]:
        entry = spec["by_arm"][arm]
        return {
            "path": entry["path"],
            "target": entry["target"],
            "replacement": entry["replacement"],
        }

    if "by_path" in spec and primary.path in spec["by_path"]:
        entry = spec["by_path"][primary.path]
        return {
            "path": primary.path,
            "target": entry["target"],
            "replacement": entry["replacement"],
        }

    return None


def run_disposable_clone_tests(
    synthetic_repo_dir: Path,
    edit: dict[str, str] | None,
    gold: GoldLabel,
    timeout_seconds: float = 10.0,
) -> CloneTestResult:
    """Copy synthetic repo to a disposable temp dir, apply edit, and run tests."""
    if not gold.acceptance_test_code:
        return CloneTestResult(
            executed=False,
            passed=True,
            edited_path=None,
            baseline_tests_passed=None,
            acceptance_test_passed=None,
            summary="read-only task (no clone edit required)",
            exec_ms=0.0,
        )

    started = time.perf_counter()
    if edit is None:
        return CloneTestResult(
            executed=False,
            passed=False,
            edited_path=None,
            baseline_tests_passed=None,
            acceptance_test_passed=False,
            summary="no applicable edit produced from retrieved evidence",
            exec_ms=(time.perf_counter() - started) * 1000.0,
        )

    with tempfile.TemporaryDirectory(prefix="beacon-clone-") as tmp_dir:
        clone_root = Path(tmp_dir) / "repo"
        shutil.copytree(
            synthetic_repo_dir,
            clone_root,
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc"),
        )

        target_file = clone_root / edit["path"]
        if not target_file.is_file():
            return CloneTestResult(
                executed=False,
                passed=False,
                edited_path=edit["path"],
                baseline_tests_passed=None,
                acceptance_test_passed=False,
                summary=f"target file not found in clone: {edit['path']}",
                exec_ms=(time.perf_counter() - started) * 1000.0,
            )

        original = target_file.read_text(encoding="utf-8")
        if edit["target"] not in original:
            return CloneTestResult(
                executed=False,
                passed=False,
                edited_path=edit["path"],
                baseline_tests_passed=None,
                acceptance_test_passed=False,
                summary=f"edit target snippet not found in {edit['path']}",
                exec_ms=(time.perf_counter() - started) * 1000.0,
            )

        updated = original.replace(edit["target"], edit["replacement"], 1)
        target_file.write_text(updated, encoding="utf-8")

        env = os.environ.copy()
        env["PYTHONPATH"] = str(clone_root / "src")
        env["PYTHONDONTWRITEBYTECODE"] = "1"

        # 1. Run baseline unit test suite inside the disposable clone.
        base_proc = subprocess.run(
            [sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests", "-q"],
            cwd=str(clone_root),
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
        baseline_ok = base_proc.returncode == 0

        # 2. Run the separated task acceptance check inside the disposable clone.
        acc_proc = subprocess.run(
            [sys.executable, "-B", "-c", gold.acceptance_test_code],
            cwd=str(clone_root),
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
        acceptance_ok = acc_proc.returncode == 0

        elapsed_ms = (time.perf_counter() - started) * 1000.0
        passed = baseline_ok and acceptance_ok
        if passed:
            summary = f"baseline + {gold.acceptance_test_name} passed in disposable clone"
        elif not baseline_ok:
            summary = f"baseline unit tests failed after editing {edit['path']}"
        else:
            err_line = (acc_proc.stderr or acc_proc.stdout).strip().splitlines()
            reason = err_line[-1] if err_line else "assertion failed"
            summary = f"{gold.acceptance_test_name} failed: {reason}"

        return CloneTestResult(
            executed=True,
            passed=passed,
            edited_path=edit["path"],
            baseline_tests_passed=baseline_ok,
            acceptance_test_passed=acceptance_ok,
            summary=summary,
            exec_ms=round(elapsed_ms, 2),
        )
