# Data License and Fixture Provenance

All synthetic fixture files under `fixtures/` and captured offline replay artifacts under `examples/` are original works created specifically for this demonstration repository and are dedicated to the public domain under **CC0 1.0 Universal (CC0 1.0)**.

## Provenance

- `fixtures/synthetic_repo/` (`beacon-config-service` @ `811bac808d00`): Original synthetic toy Python application and TOML/Markdown configuration files containing zero customer data, zero proprietary code, and zero third-party source excerpts.
- `fixtures/prompt_template.txt`: Original locked ablation prompt template shared identically across arms.
- `fixtures/tasks.json`: Original hand-authored input manifest (8 benign configuration, documentation, and ordinary feature tasks; contains no ground-truth labels).
- `fixtures/gold_labels.json`: Original hand-labelled ground truth spans, decoy paths, and disposable-clone unit test assertions kept separate from task inputs.
- `fixtures/selector_replay.json`: Original deterministic synthetic replay payloads used exclusively in `--mode fixture` (**live API not run**).
- `examples/fixture-replay.txt` and `examples/fixture-replay.json`: Captured outputs produced by running `python -m demo search-ablation --mode fixture` (**SYNTHETIC FIXTURE REPLAY — live API not run**).

## CC0 1.0 Universal Summary

To the extent possible under law, the author has waived all copyright and related or neighboring rights to the original fixture and example data in this repository.

Full legal text: <https://creativecommons.org/publicdomain/zero/1.0/legalcode>
