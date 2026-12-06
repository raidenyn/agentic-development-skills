# Retrospective

## Wins

- The contract comparison test is a real gate: it reads the checked-in `contract.json` and the skill's own tables, so a field added on either side fails in `pnpm run test:unit`, and the verify planner now selects it on a change under `skills/agent-harness-telemetry/` (`scripts/affected.mts`). The removed-`trigger` proof on a copy exits 1 (`evidence.md`).
- Host wiring, both events, the never-sent cases, the phase report and the seven metrics sit in one skill, with the per-tool detail still in the two tool skills and one pointer line each.
- The task reviews found one real documentation defect (the "not proof of delivery" sentence), and the whole-branch review found a wrong claim about Claude Code repository settings plus a latent parser hazard (fenced blocks); all four were fixed and re-reviewed.

## Misses

- The first `SKILL.md` claimed Claude Code ignores exporter variables in a repository's `.claude/settings.json`; no source backed it and it is not true. The re-review caught it.
- `metrics.md` quotes figures from a moving 7-day window; they had already drifted by the time the evidence was captured (the definitions did not change).
- Several low findings are deferred, not fixed: the duplicate-row and wrong-cell-count holes in the parser, the `edit`-mode planner test, the evidence gaps, and the fence-length edge case.

## Plan deviations

- The plan's markdown shape was implemented as written; the parser gained fenced-code skipping after the whole-branch review, which is new behaviour the plan did not specify (it protects the reference's own JSON example).
- The Task 1 fixture uses the contract's array form of `notSent` (`[{ values: {...} }]`), settled by a controller ruling because the brief's shorthand was ambiguous.
- `tasks.md` ticks were committed separately from the task commits (`docs(openspec): tick tasks 1.1 to 2.5 ...`), and the whole-branch fix wave is one commit.

## Skill/workflow compliance

- Subagent-driven development: one implementer per plan task, a task review each, a fix round for the one high finding, then a whole-branch review, one fix wave and a scoped re-review. Every reviewer ran on `claudeAgent/claude-opus-5-5#medium` by its Claude Code CLI recipe in plan mode, as the run mark records.
- Test-driven development was required and evidenced (RED then GREEN) for the comparison module and the planner rule.
- Conventional Commits with the required trailer on every commit.

## Surprises

- The writable-child guard kept the just-finished implementer open for one review attempt; the retry after the child settled ran normally.
- `pnpm run check` runs about 967 unit tests in this repository, so the fast loop for the skill is `node scripts/unit-tests.mts scripts/skill-tests/agent-harness-telemetry.test.mts`.

## Promote candidates

- Note the `scripts/skill-tests/<name>.test.mts` naming rule in `AGENTS.md` under Node code so later skills use it.
- Align the verify-gate skill's `aborted` wording with `contract.json` (it lists a value the contract says is never sent) as a follow-up.
