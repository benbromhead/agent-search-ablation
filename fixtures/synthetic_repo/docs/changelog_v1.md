# Beacon v1 Changelog (Archived)

## 1.9.0 — Historical Defaults
- Legacy enterprise burst multiplier was `4` (`legacy_rate_limit` in `src/beacon/rate_limit.py`).
- Legacy staging retry cap was `max_retries = 2` in `config/legacy_v1.toml`.
- Superseded in v2.0.0 by `src/beacon/rate_limit.py::compute_burst_limit` and `config/staging.toml`.
