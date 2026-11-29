## Why

Agents write and change this repository's code, and nobody reads most of it. Nothing stops functions
from growing: 51 functions in 23 files are over a cognitive complexity of 15, the worst at 69. Studies of
repositories that adopted agents report cognitive complexity rising by about 40%, with a later loss of
velocity. A lint limit stops the decay, and a short notice before the agent writes code avoids a
write, fail, rewrite loop in each session. Repositories that use these skills have the same need, in
other languages.

## What Changes

**Function limits in this repository**
- From: Biome's recommended rules only; no limit on function complexity or length.
- To: `noExcessiveCognitiveComplexity` at 15 and `noExcessiveLinesPerFunction` at 80, both as errors.
  Each of the 24 files that is over a limit today gets a per-file override at its current worst score.
- Reason: Hold new code to the limits at once without a bulk refactor.
- Impact: Non-breaking. No existing function changes.

**Verify fix hint**
- From: A failing lint check on an edit prints Biome's output.
- To: When that output names one of the two rules, the verify command adds one line saying how to fix
  it and what not to do.
- Reason: Biome's message does not say that raising an override or suppressing is not allowed.
- Impact: Non-breaking.

**Rule delivered to the agent**
- New `.agents/hooked-rules/repo-function-size.md`, delivered at `openspec-apply-change`, with its
  one-line pointer in `AGENTS.md`.

**`agent-harness-hooked-rules` skill**
- New reference file with the function-size rule template: a generic part and a repo part, in a
  hooked-rule form and a path-scoped form, with guidance on choosing and filling in.

**`harness-audit` skill**
- From: Items name concrete tools per language.
- To: No item names a concrete tool. A Procedure rule tells the auditor to search for the options that
  fit the audited repository, check that each is current, and offer two or three variants.
- New item for the function complexity limit. Its TODO is a three-step implementation task.
- The path-scoped rules item becomes host-neutral.
- Reason: Tool lists go stale, and the right tool depends on the repository.
- Impact: Audit reports change shape for tool recommendations. No API.

## Capabilities

### New Capabilities

- `harness-audit-checklist`: how the harness audit recommends tools, and the checklist items this change
  adds or rewrites.

### Modified Capabilities

- `code-quality-checks`: adds the function complexity and length limits, and the fix hint on an edit
  run.
- `hooked-rules-delivery`: adds this repository's function-size rule and the rule template the skill
  ships.

## Impact

- `biome.json`: two rules and 24 override entries.
- `scripts/verify.mts`, `scripts/verify.test.mts` and `tests/integrations/scripts/verify.test.mts`: the fix
  hint and its unit and integration tests.
- `.agents/hooked-rules/repo-function-size.md` and the generated block in `AGENTS.md`.
- `skills/agent-harness-hooked-rules/`: a new file under `references/` and a link from `SKILL.md`.
- `skills/harness-audit/SKILL.md`: Procedure, every item that names a tool, item A3, one new item.
- No change under `src/`, so no tool version bump and no rebuilt assets.
- No new dependency.
