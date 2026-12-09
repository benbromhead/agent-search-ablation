"""Evidence receipt construction, Unicode code-point validation, and repo hashing.

Coordinate contract:
- All offsets are half-open Python Unicode code-point indices `[start, end)`.
- Invariants: `0 <= start < end <= len(text)` and `text[start:end] == quoted_text`.
- 1-based line ranges are derived strictly from the exact submitted UTF-8 LF text.
- Offsets are NEVER silently converted from UTF-8 bytes or UTF-16 code units.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

from .models import EvidenceReceipt, SourceFile


def sha256_text(text: str) -> str:
    """Return the hex SHA-256 digest of the UTF-8 encoding of exact submitted text."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def derive_line_range(text: str, start: int, end: int) -> tuple[int, int]:
    """Derive 1-based inclusive line range (start_line, end_line) from code-point offsets."""
    if not (0 <= start < end <= len(text)):
        raise ValueError(f"Invalid span bounds [{start}, {end}) for text length {len(text)}")
    start_line = text.count("\n", 0, start) + 1
    end_line = text.count("\n", 0, end - 1) + 1
    return start_line, end_line


def build_verified_receipt(
    source: SourceFile,
    start: int,
    end: int,
    quoted_text: str,
    score: float | None = None,
) -> EvidenceReceipt:
    """Validate a candidate span against exact submitted text and build an EvidenceReceipt."""
    if isinstance(start, bool) or isinstance(end, bool) or not isinstance(start, int) or not isinstance(end, int):
        return EvidenceReceipt(
            source_id=source.source_id,
            repo_id=source.repo_id,
            commit=source.commit,
            path=source.path,
            submitted_text_sha256=source.sha256,
            start=-1,
            end=-1,
            start_line=None,
            end_line=None,
            quoted_text=str(quoted_text),
            status="invalid_span",
            valid_span=False,
            validation_error="start and end must be integers (Unicode code-point offsets)",
            score=score,
        )

    text = source.text
    if not (0 <= start < end <= len(text)):
        return EvidenceReceipt(
            source_id=source.source_id,
            repo_id=source.repo_id,
            commit=source.commit,
            path=source.path,
            submitted_text_sha256=source.sha256,
            start=start,
            end=end,
            start_line=None,
            end_line=None,
            quoted_text=quoted_text,
            status="invalid_span",
            valid_span=False,
            validation_error=f"out of bounds: [{start}, {end}) for text length {len(text)}",
            score=score,
        )

    actual_slice = text[start:end]
    if actual_slice != quoted_text:
        return EvidenceReceipt(
            source_id=source.source_id,
            repo_id=source.repo_id,
            commit=source.commit,
            path=source.path,
            submitted_text_sha256=source.sha256,
            start=start,
            end=end,
            start_line=None,
            end_line=None,
            quoted_text=quoted_text,
            status="invalid_span",
            valid_span=False,
            validation_error="exact slice mismatch: text[start:end] != quoted_text",
            score=score,
        )

    start_line, end_line = derive_line_range(text, start, end)
    return EvidenceReceipt(
        source_id=source.source_id,
        repo_id=source.repo_id,
        commit=source.commit,
        path=source.path,
        submitted_text_sha256=source.sha256,
        start=start,
        end=end,
        start_line=start_line,
        end_line=end_line,
        quoted_text=actual_slice,
        status="valid",
        valid_span=True,
        validation_error=None,
        score=score,
    )


def load_pinned_repo(
    repo_root: Path,
    repo_id: str,
    commit: str,
    expected_manifest_sha256: str | None = None,
) -> tuple[dict[str, SourceFile], str]:
    """Load all files in the synthetic repo, verifying LF line endings and manifest digest."""
    if not repo_root.is_dir():
        raise FileNotFoundError(f"Synthetic repository directory missing: {repo_root}")

    files = sorted(
        p
        for p in repo_root.rglob("*")
        if p.is_file() and "__pycache__" not in p.parts and not p.name.endswith(".pyc")
    )
    manifest_hasher = hashlib.sha256()
    sources: dict[str, SourceFile] = {}

    for path in files:
        rel = path.relative_to(repo_root).as_posix()
        raw_bytes = path.read_bytes()
        if b"\r\n" in raw_bytes:
            raise ValueError(
                f"Pinned fixture file {rel} contains CRLF line endings; expected LF-normalized UTF-8."
            )
        text = raw_bytes.decode("utf-8")
        digest = sha256_text(text)
        manifest_hasher.update(f"{rel}:{digest}\n".encode("utf-8"))
        sources[rel] = SourceFile(
            source_id=rel,
            path=rel,
            repo_id=repo_id,
            commit=commit,
            text=text,
            sha256=digest,
            line_endings="LF",
        )

    computed_manifest = manifest_hasher.hexdigest()
    if expected_manifest_sha256 and computed_manifest != expected_manifest_sha256:
        raise ValueError(
            f"Pinned repo manifest digest mismatch: expected {expected_manifest_sha256}, "
            f"computed {computed_manifest}."
        )
    return sources, computed_manifest
