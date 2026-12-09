# agent-search-ablation

Does adding an `osp-gen1` code-lookup step on top of standard `grep`/AST search actually help a coding agent ship more **passing code edits**? This controlled ablation harness compares plain native code search against native search + `osp-gen1` lookup across 8 tasks on a pinned 12-file Python repository, grading every code edit by running real unit tests in an isolated clone—and honestly showing when `osp-gen1` helps, when plain search is faster, and when finding the right code still isn't enough to pass tests.

**Live Static Demo:** <https://benbromhead.github.io/agent-search-ablation/> — interactive explorer displaying the archived live `osp-gen1` run (`2026-12-09`) by default, with a one-click toggle to the offline synthetic fixture replay.

## How `osp-gen1` is used

Both arms share the exact same native code search (`grep`, Python AST symbol lookup, and file reads), task prompts, tool-call budgets, and isolated-clone unit tests. Only one step changes:

1. **Input (candidate files from code search):** Native search gathers up to 6 candidate files from the repository. The harness sends the task question and those candidate files to `POST /v1/extract` (`model=osp-gen1`, `return_evidence=true`).
2. **Lookup (`osp-gen1`):** Rather than summarizing or guessing line numbers, `osp-gen1` pinpoints the exact relevant lines in the candidate files—or explicitly abstains when the requested setting isn't configured anywhere in the repo.
3. **Verified edit test:** Each cited passage is confirmed verbatim against the actual source file before handing off to the edit step, which is then scored separately by running the test suite in an isolated repository clone.

## Measured `osp-gen1` performance (2026-12-09)

All figures below come directly from the archived live run in [`examples/live_osp_gen1_report.json`](examples/live_osp_gen1_report.json) and [`examples/live_osp_gen1_output.txt`](examples/live_osp_gen1_output.txt) (no new API calls are required to inspect or replay them):

| Metric | Measured Live `osp-gen1` Result |
| --- | --- |
| Endpoint & calls | `POST /v1/extract` (`model=osp-gen1`, `effort=auto`, `return_evidence=true`) · **8** lookup calls (`43` total arm tool calls vs `35` native) |
| Live task pass rate | **5/8 (62.5%)** vs **3/8 (37.5%)** for `native_search` (`3/6` vs `2/6` clone edits; `1/1` vs `0/1` abstention) |
| Cited-line verification | **7/7 (100%)** answered tasks verified verbatim against source files (`0` invalid citations) + **1/1** abstention (`task_06_unconfigured_saml_issuer`) |
| Found-code recall | **6/7 (85.7%)** on both arms |
| Input tokens | **2,591** `osp-gen1` lookup input tokens (`518.2` tokens / passed task; downstream coding-LLM tokens remain `null`) |
| Measured USD cost | **$0.000078** total across 8 calls |
| Provider compute latency | **91.8 ms** avg (`72.3 ms` median; `53.3–256.6 ms` range; `734.7 ms` total) |
| End-to-end client latency | **1.15 s** avg per task (`1.10 s` avg network round-trip + local clone tests; `9.24 s` total e2e) |

| Arm | Tasks Passed | Clone Edits | Found Code | Abstention | Wrong File | Failed Edits | Calls | Lookup Tokens | Measured Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `native_search` | 3/8 (37.5%) | 2/6 | 0.857 (6/7) | 0.000 (0/1) | 2 | 3 | 35 | null | null |
| `native_search_plus_selector` | 5/8 (62.5%) | 3/6 | 0.857 (6/7) | 1.000 (1/1) | 1 | 2 | 43 | 2,591 | $0.000078 |

**Honest misses & findings:**
- Adding the live `osp-gen1` lookup step lifted task pass rate from `3/8` to `5/8` (`+2` passes: isolating the right branch on `task_05_feature_flag_precedence` and abstaining cleanly on unconfigured `task_06_unconfigured_saml_issuer`).
- Plain native search is leaner on straightforward tasks (`task_01`, `task_03`, `task_04`), matching `osp-gen1` with 1 fewer tool call per task.
- On `task_02_active_retry_cap`, both arms still cited the deprecated legacy config (`config/legacy_v1.toml`) and failed the isolated-clone test.
- On `task_07_cross_module_audit_trace` and `task_08_webhook_hmac_rotation`, both arms found the right code (`0.857` recall) yet still failed the isolated-clone edit tests—showing why finding the right lines must be evaluated separately from shipping a passing patch.

## Quickstart (Offline)

Requires Python 3.11+ (zero third-party runtime dependencies).

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"

# Run the offline synthetic fixture replay
python -m demo search-ablation --mode fixture

# Export and validate a JSON trace
python -m demo search-ablation --mode fixture --json-out ablation-replay.json
python -m demo search-ablation --validate-trace ablation-replay.json

# Run tests
python -m pytest -q
```

### Interactive Web UI

A pre-built static bundle lives in `web/dist/` and can be served locally with any static server, or rebuilt with Node 22+:

```bash
python3 -m http.server 8000 --directory web/dist

# Or rebuild from source
cd web && npm ci && npm run build
```

### Optional Live Mode

`--mode live` is opt-in and runs the `osp-gen1` lookup arm against the [Lanius extraction API](https://api.lanius.ai/docs) (`POST /v1/extract`) over the candidate files gathered by native search:

```bash
export LANIUS_API_KEY="your-key-here"
python -m demo search-ablation --mode live --max-calls 8 --json-out ablation-live.json
```

Missing `LANIUS_API_KEY` or exceeding `--max-calls` exits with code `2` without falling back to fixture mode.

## Sample Output (Offline Synthetic Fixture Replay)

The captured output below is an **offline synthetic fixture replay** (`live API not run`; provider token and cost fields are `null`, and character counts are not equated to billed tokens). Full artifacts are in [`examples/fixture-replay.txt`](examples/fixture-replay.txt) and [`examples/fixture-replay.json`](examples/fixture-replay.json).

```text
=== agent-search-ablation :: search-ablation [SYNTHETIC FIXTURE REPLAY] ===
Pinned repo : beacon-config-service @ 811bac808d00 (files=12, line_endings=LF)
Budgets     : max_tool_calls=12, timeout_ms=5000, max_files_read=6

Arm                          Pass   Edits  Recall  Cov    Abst   WrongV  Fail  TOut  Err  Calls  ReadCh  SelCh   MeasTok  CostUSD
----------------------------------------------------------------------------------------------------------------------------------
native_search                3/8    2/6    0.714   0.857  0.000  2       2     1     0    35     8587    -       null     null
native_search_plus_selector  5/8    3/6    0.714   0.857  1.000  1       1     1     0    43     8587    8587    null     null

Case ID                            Native Outcome             Pass  Calls  | Native+Sel Outcome         Pass  Calls
----------------------------------------------------------------------------------------------------------------------
task_01_unique_health_port         correct_evidence           yes   4      | correct_evidence           yes   5
task_02_active_retry_cap           wrong_evidence_valid_span  no    9      | correct_evidence           yes   10
task_03_unicode_sla_budget         correct_evidence           yes   2      | correct_evidence           yes   3
task_04_rate_limit_burst           correct_evidence           yes   6      | wrong_evidence_valid_span  no    7
task_05_feature_flag_precedence    failed_run                 no    4      | correct_evidence           yes   5
task_06_unconfigured_saml_issuer   wrong_evidence_valid_span  no    2      | correct_abstention         yes   3
task_07_cross_module_audit_trace   timeout                    no    4      | timeout                    no    5
task_08_webhook_hmac_rotation      failed_run                 no    4      | failed_run                 no    5
```

Key behaviors demonstrated on the synthetic fixture set:
- **Plain search wins on simple and burst tasks:** `native_search` passes `task_04_rate_limit_burst` directly (6 calls), whereas the lookup replay cites lines from deprecated `legacy_rate_limit()` and fails the isolated-clone unit test.
- **Finding code is separated from passing edits:** on `task_08_webhook_hmac_rotation`, both arms find the exact right code lines yet fail the isolated-clone unit test. Timeouts (`task_07`) remain in the denominator.
- **Grounded source citations:** every cited passage is confirmed verbatim against its exact file and line range in the pinned repository before scoring.

## License

- **Code:** MIT ([`LICENSE`](LICENSE))
- **Sample fixtures & replay outputs:** CC0 1.0 Universal ([`DATA_LICENSE.md`](DATA_LICENSE.md))
- Inspired by public research on SWE-agent (<https://doi.org/10.48550/arXiv.2405.15793>).
