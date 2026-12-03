## Why

M2 of the unattended-task-runs RFC ends with one task of this repository running from claim to an armed PR with no owner stop except the decision policy (issue #41). The parts it needs are built and released: the `conductor-phase-open` stop (#38), the conductor policy rows (#39) and the fork's review step (#40). This repository does not use them yet. Its Superspec copy is one fork commit behind, its policy has no conductor rows, and the stop check is off. This PR switches them on so the real run can start once it merges.

## What Changes

- **Superspec copy.** `superspec-setup` update mode brings `openspec/schemas/superspec/` from fork commit `1469308` to the fork's `main`, which has the review step. It writes an update report under `openspec/superspec-updates/` and keeps every local addition the report lists.
- **Decision policy.**
  - From: `openspec/decision-policy.md` has no conductor part.
  - To: it also has the conductor preamble and the four "In a conductor run" rows of the `superspec-setup` template. Every earlier row stays, and "No row fits" stays last.
  - Reason: update never touches the policy, and a conductor run decides by these rows.
  - Impact: non-breaking. The rows apply only in a worktree with a run mark.
- **Stop check.**
  - From: `.agents/harness.json` switches on only `superspec-finalize-pending`.
  - To: it switches on `superspec-finalize-pending` and `conductor-phase-open`. The rule `.agents/hooked-rules/repo-conductor-run.md` lists the predicate, and the `AGENTS.md` pointer block has its line.
  - Reason: a conductor run's turn must be held until its phase is handed off.
  - Impact: non-breaking. A session started by hand writes no run mark and is never held.
- **Strict specs.** `openspec validate --all --strict` already fails on `main` (17 of 24 specs). On the owner's answer, the 74 long requirements are split and the 3 placeholder Purposes are filled, with no change of behaviour.
- **Docs.** `skills/agent-harness-hooked-rules/SKILL.md` stops saying this repository does not install the example rule.

## Capabilities

### New Capabilities
- `unattended-run-setup`: this repository's readiness for conductor runs: its Superspec copy at the fork's `main` with the review step, specs that pass strict validation, and its decision policy with the conductor part and every earlier row.

### Modified Capabilities
- `hooked-rules-delivery`: "This repository delivers hooked rules" is removed and split into four requirements: installed rules, the push rule, the stop rules (now with `conductor-phase-open` and `repo-conductor-run.md`) and the conductor rule's text. A turn end without a run mark is not held.

## Impact

- Files: `openspec/specs/**` (wording only), `openspec/schemas/superspec/**`, `openspec/superspec-updates/<date>-<commit>.md`, `openspec/decision-policy.md`, `.agents/harness.json`, `.agents/hooked-rules/repo-conductor-run.md`, `AGENTS.md`, `skills/agent-harness-hooked-rules/SKILL.md`, `tests/integrations/hooked-rules/delivery.test.mts` (two tests read the real stop config).
- No shipped tool changes, so no `tool.json` bump and no `harness:update`. No new dependencies.
- Release: the merge publishes skills. Only the hooked-rules skill's docs change, with no change to behaviour.
- Later steps, after the merge: the owner sets the `main` ruleset (1 approval, required checks) and confirms board 6. Then the real run and its evidence comment on #41 follow.
