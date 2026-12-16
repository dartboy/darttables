# API stability evaluation

Require compatibility and independent authoring checks before freezing a contract. This repository includes public examples for automated regression testing. These examples cannot stand in for independent agent submissions.

Use a fresh agent session for each of five new briefs. Supply only the downloaded workflow_guide.md, a brief and synthetic input descriptions. Do not grant repository access. Keep the expected outputs and hidden cases separate. Record the build hash, guide hash, agent version, submission count, diagnostics and pass/fail reason. Avoid including user data in evaluation logs.

| Task | Required hidden checks |
|---|---|
| Indexed lookup | Leading zeros, whitespace, no hits, repeated keys, stable output order |
| Reconciliation | Multiple files, missing matches on both sides, many-to-one keys, null and zero distinction |
| Exceptions | Exact flags, user-visible notes, counts, categories, empty outputs |
| Interactive investigation | Conditional inputs, configuration changes, grouped outputs and related detail |
| Large data | Indexed repeat performance, no full result buffering, completion under the calibrated budget |

Require all columns, rows and reported totals to match an independent reference. Fail runs with loader errors, missing tests, undeclared dependencies, network requests or undocumented interfaces. A repair receives only user-facing diagnostics. All five must pass in at most three correction rounds. Four must pass on the first submission. Rerun after material changes to the contract or guide.
