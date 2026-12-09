# agent-search-ablation

A single-variable ablation harness comparing native code search (lexical grep, Python AST symbol search, and selective file reads) against native search paired with an evidence selector on a pinned 12-file Python repository (`N = 8` tasks). It measures evidence retrieval separately from actual edit completion verified in disposable clones.

**Live Static Demo:** <https://benbromhead.github.io/agent-search-ablation/> — interactive explorer displaying the archived live `osp-gen1` run (`2026-12-09`) by default, with a one-click toggle to the offline synthetic fixture replay.

## How `osp-gen1` is used

In this single-variable ablation, both arms share the exact same native code search (`grep`, Python AST symbol search, and file reads), task prompts, budgets, and disposable-clone tests. Only one tool changes:

1. **Input (candidate code from native search):** Native search gathers up to 6 candidate files from the pinned repository. The harness sends the task question and those exact candidate file texts to `POST /v1/extract` (`model=osp-gen1`, `return_evidence=true`).
2. **Extraction (`osp-gen1` selector):** Rather than generating new prose or guessing line numbers, `osp-gen1` returns exact verbatim answer and supporting evidence spans as half-open Unicode code-point offsets (`[start, end)`), or abstains when the requested setting is absent from the codebase.
3. **Verified result:** Each returned span is checked locally for exact character-slice equality (`text[start:end] == quoted_text`) and file SHA-256 identity before handing off to the edit step, which is then scored separately in a disposable repository clone.

## Measured `osp-gen1` performance (2026-12-09)

All figures below come directly from the archived live run in [`examples/live_osp_gen1_report.json`](examples/live_osp_gen1_report.json) and [`examples/live_osp_gen1_output.txt`](examples/live_osp_gen1_output.txt) (no new API calls are required to inspect or replay them):

| Metric | Measured Live `osp-gen1` Result |
| --- | --- |
| Endpoint & calls | `POST /v1/extract` (`model=osp-gen1`, `effort=auto`, `return_evidence=true`) · **8** selector calls (`43` total arm tool calls vs `35` native) |
| Live task pass rate | **5/8 (62.5%)** vs **3/8 (37.5%)** for `native_search` (`3/6` vs `2/6` clone edits; `1/1` vs `0/1` abstention) |
| Valid-span rate | **7/7 (100%)** answered tasks verified verbatim (`0` invalid spans) + **1/1** abstention (`task_06_unconfigured_saml_issuer`) |
| Evidence recall | **6/7 (85.7%)** on both arms |
| Input tokens | **2,591** selector input tokens (`518.2` tokens / passed task; downstream coding-LLM tokens remain `null`) |
| Measured USD cost | **$0.000078** total across 8 calls |
| Provider compute latency | **91.8 ms** avg (`72.3 ms` median; `53.3–256.6 ms` range; `734.7 ms` total) |
| End-to-end client latency | **1.15 s** avg per task (`1.10 s` avg network round-trip + local clone tests; `9.24 s` total e2e) |

| Arm | Tasks Passed | Clone Edits | Evid. Recall | Abstention | Wrong-Valid | Failed Runs | Calls | Selector Tokens | Measured Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `native_search` | 3/8 (37.5%) | 2/6 | 0.857 (6/7) | 0.000 (0/1) | 2 | 3 | 35 | null | null |
| `native_search_plus_selector` | 5/8 (62.5%) | 3/6 | 0.857 (6/7) | 1.000 (1/1) | 1 | 2 | 43 | 2,591 | $0.000078 |

**Honest misses & findings:**
- Adding the live `osp-gen1` selector lifted task pass rate from `3/8` to `5/8` (`+2` passes: clean branch isolation on `task_05_feature_flag_precedence` and `1/1` abstention on unconfigured `task_06_unconfigured_saml_issuer`).
- On `task_02_active_retry_cap`, both arms still cited the legacy decoy (`config/legacy_v1.toml`) and failed the clone test (`wrong_evidence_valid_span`).
- On `task_07_cross_module_audit_trace` and `task_08_webhook_hmac_rotation`, both arms retrieved right evidence (`0.857` recall) yet failed the disposable-clone edit tests (`failed_run`), illustrating why retrieval recall must be measured separately from edit completion.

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

`--mode live` is opt-in and runs the selector arm against the [Lanius extraction API](https://api.lanius.ai/docs) (`POST /v1/extract`) over the candidate files gathered by native search:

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
- **Native search wins on simple and burst tasks:** `native_search` passes `task_04_rate_limit_burst` directly (6 calls), whereas the selector replay cites a valid verbatim quote from deprecated `legacy_rate_limit()` and fails the clone unit test.
- **Evidence retrieval is separated from edit completion:** on `task_08_webhook_hmac_rotation`, both arms retrieve the exact right evidence yet fail the disposable-clone unit test. Timeouts (`task_07`) remain in the denominator.
- **Verified code-point receipts:** every span is checked for exact Unicode code-point slice equality (`text[start:end] == quoted_text`), 1-based line ranges, and per-file SHA-256 digests.

## License

- **Code:** MIT ([`LICENSE`](LICENSE))
- **Sample fixtures & replay outputs:** CC0 1.0 Universal ([`DATA_LICENSE.md`](DATA_LICENSE.md))
- Inspired by public research on SWE-agent (<https://doi.org/10.48550/arXiv.2405.15793>).
