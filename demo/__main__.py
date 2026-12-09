"""CLI entry point for agent-search-ablation (`python -m demo ...`)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .lanius_client import (
    DEFAULT_MAX_CALLS,
    DEFAULT_MODEL,
    LiveCapExceededError,
    LiveConfigError,
)
from .metrics import format_terminal_report, validate_trace_export
from .runner import run_ablation

SUPPORTED_VARIANTS = ("search-ablation",)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m demo",
        description="Single-variable coding-agent search ablation benchmark harness.",
    )
    parser.add_argument(
        "variant",
        nargs="?",
        default="search-ablation",
        choices=SUPPORTED_VARIANTS,
        help="Benchmark suite to run (default: search-ablation).",
    )
    parser.add_argument(
        "--mode",
        choices=("fixture", "live"),
        default="fixture",
        help="Execution mode: 'fixture' (offline replay, default) or 'live' (explicit opt-in Lanius API).",
    )
    parser.add_argument(
        "--fixtures-dir",
        type=Path,
        default=None,
        help="Optional explicit path to the fixtures/ directory.",
    )
    parser.add_argument(
        "--cases",
        nargs="+",
        default=None,
        help="Optional subset of case_id values to run.",
    )
    parser.add_argument(
        "--max-calls",
        type=int,
        default=DEFAULT_MAX_CALLS,
        help=f"Maximum allowed live API calls in --mode live (default: {DEFAULT_MAX_CALLS}).",
    )
    parser.add_argument(
        "--model",
        default=DEFAULT_MODEL,
        help=f"Lanius model name in --mode live (default: {DEFAULT_MODEL}).",
    )
    parser.add_argument(
        "--effort",
        choices=("fast", "auto", "max"),
        default="auto",
        help="Lanius extraction effort in --mode live (default: auto).",
    )
    parser.add_argument(
        "--json-out",
        type=Path,
        default=None,
        help="Optional path to write full JSON trace and arm summary output.",
    )
    parser.add_argument(
        "--validate-trace",
        type=Path,
        default=None,
        help="Validate an existing JSON trace file against the shared ablation schema and exit.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.validate_trace is not None:
        try:
            payload = json.loads(args.validate_trace.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            print(f"Error reading trace file: {exc}", file=sys.stderr)
            return 2
        errors = validate_trace_export(payload)
        if errors:
            for err in errors:
                print(f"Schema error: {err}", file=sys.stderr)
            return 1
        print(f"Trace schema valid: {args.validate_trace} (rows={len(payload['rows'])})")
        return 0

    try:
        report = run_ablation(
            mode=args.mode,
            fixtures_dir=args.fixtures_dir,
            case_filter=args.cases,
            max_calls=args.max_calls,
            live_model=args.model,
            live_effort=args.effort,
        )
    except (LiveConfigError, LiveCapExceededError, FileNotFoundError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    print(format_terminal_report(report))

    if args.json_out is not None:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(
            json.dumps(report, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        print(f"\nWrote JSON trace report to: {args.json_out}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
