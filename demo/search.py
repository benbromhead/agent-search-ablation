"""Real local native code search baseline (lexical grep + Python AST symbol search).

Runs directly against the pinned read-only synthetic repository snapshot.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass

from .models import EvidenceReceipt, SourceFile, TaskSpec
from .receipt import build_verified_receipt


@dataclass(frozen=True)
class NativeSearchHit:
    """A single lexical or AST symbol hit anchored to exact code-point offsets."""

    source_id: str
    start: int
    end: int
    quoted_text: str
    match_count: int
    exact_case_matches: int
    origin: str  # "grep" | "ast_symbol"


@dataclass(frozen=True)
class NativeSearchOutput:
    """Result of executing native search (grep + AST + selective reads) for a task."""

    candidate_files: list[SourceFile]
    files_read_chars: int
    tool_calls: int
    best_receipt: EvidenceReceipt | None


def _line_span_at(text: str, index: int) -> tuple[int, int]:
    """Return half-open code-point bounds [start, end) of the line containing index."""
    line_start = text.rfind("\n", 0, index)
    start = 0 if line_start == -1 else line_start + 1
    line_end = text.find("\n", index)
    end = len(text) if line_end == -1 else line_end
    return start, end


def grep_sources(
    sources: dict[str, SourceFile],
    terms: list[str],
    include_tests: bool = False,
) -> list[NativeSearchHit]:
    """Perform case-insensitive substring grep across pinned repo files."""
    hits: list[NativeSearchHit] = []
    lowered_terms = [t.lower() for t in terms if t]
    if not lowered_terms:
        return hits

    for source_id in sorted(sources):
        if not include_tests and source_id.startswith("tests/"):
            continue
        src = sources[source_id]
        lower_text = src.text.lower()
        matched_terms = [term for term in lowered_terms if term in lower_text]
        if not matched_terms:
            continue
        exact_case_matches = sum(1 for term in terms if term and term in src.text)

        # Anchor to the first exact-case match if present, else first case-insensitive match.
        exact_first = next((term for term in terms if term and term in src.text), None)
        if exact_first is not None:
            pos = src.text.index(exact_first)
        else:
            anchor_term = lowered_terms[0] if lowered_terms[0] in lower_text else matched_terms[0]
            pos = lower_text.index(anchor_term)
        start, end = _line_span_at(src.text, pos)
        hits.append(
            NativeSearchHit(
                source_id=source_id,
                start=start,
                end=end,
                quoted_text=src.text[start:end],
                match_count=len(matched_terms),
                exact_case_matches=exact_case_matches,
                origin="grep",
            )
        )

    # Rank by matched term count, exact-case match bonus, then path alphabetically.
    hits.sort(key=lambda h: (-h.match_count, -h.exact_case_matches, h.source_id))
    return hits


def ast_symbol_search(
    sources: dict[str, SourceFile],
    symbol_queries: list[str],
    include_tests: bool = False,
) -> list[NativeSearchHit]:
    """Find exact Python function/class/constant definitions using stdlib ast."""
    if not symbol_queries:
        return []
    targets = set(symbol_queries)
    hits: list[NativeSearchHit] = []

    for source_id in sorted(sources):
        if not source_id.endswith(".py"):
            continue
        if not include_tests and source_id.startswith("tests/"):
            continue
        src = sources[source_id]
        try:
            tree = ast.parse(src.text, filename=source_id)
        except SyntaxError:
            continue

        lines = src.text.splitlines(keepends=True)
        line_offsets: list[int] = [0]
        for line in lines:
            line_offsets.append(line_offsets[-1] + len(line))

        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                if node.name in targets and node.lineno >= 1:
                    start = line_offsets[node.lineno - 1]
                    end_lineno = getattr(node, "end_lineno", None) or node.lineno
                    end = line_offsets[min(len(lines), end_lineno)]
                    if end > start and src.text[end - 1] == "\n":
                        end -= 1
                    hits.append(
                        NativeSearchHit(
                            source_id=source_id,
                            start=start,
                            end=end,
                            quoted_text=src.text[start:end],
                            match_count=2,
                            exact_case_matches=2,
                            origin="ast_symbol",
                        )
                    )
    hits.sort(key=lambda h: h.source_id)
    return hits


def run_native_search(
    task: TaskSpec,
    sources: dict[str, SourceFile],
    max_files_read: int = 6,
) -> NativeSearchOutput:
    """Execute real lexical grep + AST symbol lookup + selective file reads."""
    tool_calls = 0
    grep_hits = grep_sources(sources, task.search_terms)
    tool_calls += 1

    ast_hits: list[NativeSearchHit] = []
    if task.symbol_queries:
        ast_hits = ast_symbol_search(sources, task.symbol_queries)
        tool_calls += 1

    # Gather ordered unique candidate files (up to max_files_read) for selective reads.
    ordered_ids: list[str] = []
    for hit in grep_hits + ast_hits:
        if hit.source_id not in ordered_ids:
            ordered_ids.append(hit.source_id)
    selected_ids = ordered_ids[:max_files_read]
    candidate_files = [sources[sid] for sid in selected_ids]

    # Each selectively read file accounts for one read_file tool call.
    tool_calls += len(candidate_files)
    files_read_chars = sum(len(src.text) for src in candidate_files)

    # Pick native search's best evidence hit:
    # Prefer top-ranked grep hit when it matches multiple terms or is a direct constant/doc line;
    # fall back to AST definition hit for function-level tasks.
    best_hit: NativeSearchHit | None = None
    if grep_hits and ast_hits:
        top_grep = grep_hits[0]
        top_ast = ast_hits[0]
        if top_grep.source_id == top_ast.source_id:
            # Prefer exact symbol signature if grep only matched a comment or single term inside it,
            # otherwise keep the direct grep line (e.g., constant definition).
            if any(term.isupper() for term in task.search_terms):
                best_hit = top_grep
            else:
                best_hit = top_ast
        elif top_grep.match_count >= 2:
            best_hit = top_grep
        else:
            best_hit = top_ast
    elif grep_hits:
        best_hit = grep_hits[0]
    elif ast_hits:
        best_hit = ast_hits[0]

    best_receipt: EvidenceReceipt | None = None
    if best_hit is not None:
        src = sources[best_hit.source_id]
        best_receipt = build_verified_receipt(
            source=src,
            start=best_hit.start,
            end=best_hit.end,
            quoted_text=best_hit.quoted_text,
        )

    return NativeSearchOutput(
        candidate_files=candidate_files,
        files_read_chars=files_read_chars,
        tool_calls=tool_calls,
        best_receipt=best_receipt,
    )
