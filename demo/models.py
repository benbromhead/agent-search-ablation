"""Core data models and fixture path resolution for agent-search-ablation."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class SourceFile:
    """An immutable UTF-8 source file from the pinned synthetic repository."""

    source_id: str
    path: str
    repo_id: str
    commit: str
    text: str
    sha256: str
    line_endings: str = "LF"


@dataclass(frozen=True)
class EvidenceReceipt:
    """Verified or failed span citation anchored to exact submitted text."""

    source_id: str
    repo_id: str
    commit: str
    path: str
    submitted_text_sha256: str
    start: int
    end: int
    start_line: int | None
    end_line: int | None
    quoted_text: str
    status: str  # "valid", "invalid_span", "abstained", "error"
    valid_span: bool
    validation_error: str | None = None
    score: float | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class TaskSpec:
    """Input-only task specification (contains zero gold labels)."""

    case_id: str
    kind: str  # read_only_config | read_only_abstention | config_edit | feature_edit
    title: str
    question: str
    search_terms: list[str]
    symbol_queries: list[str]


@dataclass(frozen=True)
class GoldLabel:
    """Separated hand-labelled evaluation truth for a single task."""

    case_id: str
    expect_abstention: bool
    expected_path: str | None
    expected_start: int | None
    expected_end: int | None
    expected_text: str | None
    decoy_paths: list[str] = field(default_factory=list)
    decoy_substrings: list[str] = field(default_factory=list)
    acceptance_test_name: str | None = None
    acceptance_test_code: str | None = None


@dataclass(frozen=True)
class CloneTestResult:
    """Outcome of applying an edit and running unit tests in a disposable clone."""

    executed: bool
    passed: bool
    edited_path: str | None
    baseline_tests_passed: bool | None
    acceptance_test_passed: bool | None
    summary: str
    exec_ms: float | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class CaseMetricRow:
    """Per-case record matching the shared ablation trace schema."""

    case_id: str
    task_kind: str
    arm: str
    mode: str
    condition: str
    model: str
    version: str
    status: str  # "answered" | "abstained" | "timeout" | "error"
    outcome: str  # correct_evidence | correct_abstention | wrong_evidence_valid_span | invalid_span | false_abstention | missed_evidence | failed_run | timeout | error
    valid_span: bool | None
    right_evidence: bool
    abstained: bool
    task_passed: bool
    timed_out: bool
    end_to_end_ms: float
    local_exec_ms: float
    network_roundtrip_ms: float | None
    provider_latency_ms: float | None
    tool_calls: int
    files_read: list[str]
    files_read_chars: int
    selector_input_chars: int | None
    input_uncached_tokens: int | None
    input_cached_tokens: int | None
    output_tokens: int | None
    selector_tokens: int | None
    measured_cost: float | None
    receipts: list[dict[str, Any]]
    clone_test_result: dict[str, Any] | None = None
    error_detail: str | None = None
    request_id: str | None = None
    evidence_spans: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def resolve_fixtures_dir(explicit: str | Path | None = None) -> Path:
    """Locate the fixtures/ directory for both editable and wheel installs.

    Search order:
    1. Explicit path provided via CLI/API.
    2. Adjacent to the installed package root (works for editable `-e` installs).
    3. `Path.cwd() / "fixtures"` (works for wheel installs run from repo root).
    """
    if explicit is not None:
        candidate = Path(explicit).expanduser().resolve()
        if not candidate.is_dir():
            raise FileNotFoundError(f"Fixtures directory does not exist: {candidate}")
        return candidate

    pkg_adjacent = Path(__file__).resolve().parent.parent / "fixtures"
    if (pkg_adjacent / "tasks.json").is_file():
        return pkg_adjacent

    cwd_candidate = Path.cwd() / "fixtures"
    if (cwd_candidate / "tasks.json").is_file():
        return cwd_candidate

    raise FileNotFoundError(
        "Could not locate fixtures/tasks.json next to the package or under the current "
        f"working directory ({Path.cwd()}). Run from the repository root or pass --fixtures-dir."
    )
