## Why

This repository still runs Superspec v4 from an unstamped copy, and its Superspec rules are spread over a hooked rule,
`AGENTS.md`, `.agents/harness.json` and specs. Milestone M2 needs a migration without loss, and the owner made this
repository its test case on 2026-12-02. Running `superspec-setup` migrate here moves our workflow to the fork and takes
the Single source contract out of "provisional".

## What Changes

**Schema copy**
- From: `openspec/schemas/superspec/` at upstream v4 (`e1c8f41`), no stamp.
- To: the fork's `main` (v6) with `.superspec-source.yaml`, plus `openspec/decision-policy.md` and the reminder rule.
- Reason: M2 outcome (issue #113).
- Impact: this repository's own workflow; one revertible commit.

**Superspec rules outside the copy**
- From: `repo-superspec-finalize.md` restates "after apply, verify then finalize"; `AGENTS.md` and the specs name it.
- To: each rule's text in one file; every other file points to it, as the owner answers in the run.
- Reason: Single source.
- Impact: hooked-rules pointer block, `.agents/harness.json`, the delivery integration test and the
  `hooked-rules-delivery` spec follow the answers.

**Evidence**
- A migration report under `openspec/superspec-updates/`, and the run's evidence in this change's `run/` folder.

**Skill fixes**
- Fixes to `superspec-setup` that the run proves, each with its evidence.

## Capabilities

### New Capabilities
- `superspec-migration-proof`: the recorded migration of this repository: the report's complete shape, rows for lists
  V, F and W, the single-source check, the trace of list B, the validators before and after, and the revertible commit.

### Modified Capabilities
- `hooked-rules-delivery`: "This repository delivers hooked rules" names the rule that blocks at the stop; it follows
  where the migration places `repo-superspec-finalize.md` and adds the Superspec reminder.

## Impact

- `openspec/schemas/superspec/`, `openspec/decision-policy.md`, `openspec/superspec-updates/`.
- `.agents/hooked-rules/`, `AGENTS.md` pointer block, `.agents/harness.json`.
- `tests/integrations/hooked-rules/delivery.test.mts` (pins `repo-superspec-finalize.md`).
- `skills/superspec-setup/` where the run proves a fix.
- In-flight change `publish-skills-releases` (opened on v4) must stay readable.
