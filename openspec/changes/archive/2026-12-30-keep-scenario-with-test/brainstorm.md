## Design Summary

A test title can carry the name of the OpenSpec scenario it proves. That link is readable without a model, so the harness can see that such a test changed while its scenario did not, and ask.

- **Link.** The words of a test's name equal a scenario's name: the whole title or its part before `: `, a function name, or a comment `Scenario: <name>`. No language setting: a language matters only through these forms, and a repository whose tests name no scenario hears nothing.
- **Reminder.** `superspec-guards` gets the stop `superspec-scenario-unchanged` and the rule `superspec-scenario`. After an edit of a linked test a notice names the scenario. A turn end is blocked once per scenario whose test changed in this session, shell writes included, while the scenario stayed the same. The agent updates the scenario, asks the owner which one holds, or says why the scenario still holds.
- **List command.** `cli.mjs scenarios [--base REF]` prints the same for the whole branch. `task-run` runs it before the pull request and before a push that changes a test, and lists each scenario that stays, with the reason.
- **Telemetry.** The block is a `harness.rule` record (`superspec-scenario`, `stop`, `blocked`) by the existing contract.
- **Opt-in.** Nothing changes until a repository switches the rule and the stop on.

## Outcome

Outcome: ready
Authority: issue #245, the task of this conductor run, is the design approval for its "Wanted" list (the start instruction: "its task file is the design approval"). It leaves one point "to decide first", the linkage; the measurement below settles it with one viable approach.
Assumptions:
- Scenario names in test titles link well enough — measured over the last 60 commits that touch a test here: a title equal to a scenario name, or to its part before `: `, gives 214 changed linked tests; 186 changed their scenario in the same commit, 28 did not, in 9 commits. The whole title alone gives 53 and 10, in 4 commits.
- Looser matching is too noisy — a scenario name anywhere in the title flags 105 tests in 19 of the 60 commits.
- The change folder cannot be the link — a test file named in an archived `plan.md` or `tasks.md` maps to a median of 304 scenarios.
- A plug-in can do this without an engine change — `guard.close` runs before the stops at a turn end and may use `ctx.spawn`, and a stop reads the slot; shown end to end with the installed hooks in a prototype (edit notice, one block, second stop passes, shell write seen).
- It is fast enough — the prototype took 0.07 s on this repository with no changed test and 0.2 to 0.8 s on eight past commits; the hook has 5 s.
- A stop's block is already reported — `stop` in `modules/rule-engine/src/rule-engine/handler.mts` pushes `{moment: 'stop', outcome: 'blocked'}` for each rule in the block.
Constraints:
- Tool source in `modules/<module>/src/<tool>/`, `tool.json` bumped once, `dist/` and `.agents/harness/` never edited (`AGENTS.md`, `.agents/hooked-rules/repo-harness-tools.md`).
- `superspec-guards` may use only `rule-engine` and `hook-runtime` (`modules/superspec-guards/module.json`); the engine names no stop of a plug-in (`openspec/specs/rule-plugin-contract/spec.md`).
- Functions stay under complexity 15 and 80 lines (`.agents/hooked-rules/repo-function-size.md`).
- Unit tests start no outside program; no test asserts on wall-clock time (`AGENTS.md`).
- Day-to-day skills hold no setup steps and do not name `harness-setup`; `task-run`'s `SKILL.md` has at most 85 lines (`openspec/specs/task-run-thread/spec.md`).
- A plug-in adds no settings section (`openspec/specs/rule-plugin-contract/spec.md`).

## Approach and alternatives

Chosen: link by name, compare with the merge base, ask once.

- **Deny the edit or the commit:** most edits of a linked test do not contradict the scenario, and shell writes would pass. Rejected.
- **A map file from scenarios to tests:** one more file to keep in step, which is the problem itself. Rejected.
- **A model that judges the contradiction:** the issue asks for a way without one. The agent that made the edit is asked instead.
- **An extra count on the `harness.rule` record:** needs an engine and a contract change for a finer figure. The blocks per session answer the question at the grain #225 uses. Not taken.

## Key Decisions

- The comparison is with the merge base, not per commit: pull requests are squashed here, so the branch is the commit that lands. The rule text asks for the same commit.
- What was unmatched when the session began is left out until that test changes again, so a session that only reads is not blocked.
- The paper found no contradictions in Java. The reminder has no list of languages: Java tests link by method name or `@DisplayName`, and cost nothing when none does.

## Work decisions

Design: detailed — the matching rules, the starting point and the stop key are contracts two implementers could settle differently.
Planning: detailed — `openspec/decision-policy.md` has no row that allows tasks-only planning.
Execution: direct — the tasks build on each other's types in one tool.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the linkage, the one decision the rest stands on, was measured and prototyped.
- Reversible: holds — no removed or renamed requirement, no migration, and the reminder is off until switched on.
- No staged review required: holds — no Ask or Stop row covers the planned work: no dependency, no incompatible change.
Re-check: holds
Batched review: 4 rounds, clean

## Decided without you

- Batched review: 4 rounds, clean
- Planning review findings, all fixed: a name in an annotation or comment did not see the test body; the stop key did not say what happens past five scenarios; the string expressions took exponential time on an unclosed title with many escapes; the low findings of each round. Round 2 ran before the fixes of round 1 had reached the files.
- The issue has no Start section and names no RFC task file. Its "to decide first" point was settled by measurement, without a question.
- Review mode: batch, by the criteria.
- Re-check: holds
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Telemetry counts blocked turn ends, not single test edits: one block can name several scenarios. The edit notice sends no record. No contract change.
- This repository does not switch the reminder on in this change: the pinned release does not ship it, and the engine's `check` refuses an unknown name. The pull request that pins a release with it also enables the rule and the stop; `tests/unit/shipped-rules.test.mts` then fails until it does. That test now compares the settings with the installed tools' rules, as `generic-rule-set` says, not with the source.
- `task-run` runs the list command only where the installed tool has it; elsewhere the thread looks the scenarios up itself.
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Apply, whole-branch review: 2 rounds, ended with no critical or high finding. Round 1's two high findings (a title on the line below the call, a test call without parentheses) are fixed.
- Apply, whole-branch review: low findings left open: a non-`spec.md` file under `openspec/specs`, a moved submodule or an oversized fixture under `tests/` stops the whole check; one `git show` per changed test file runs at once; a notice can list a file whose named test did not change; a failing scenario write can drop the child guard's notice; a renamed requirement with new scenario text is still listed; `--base` with an unknown ref exits 0 without `openspec/specs`; a table closing with `}])(` or with two-deep parentheses is not linked when the title is below.
- Head review: one low finding, fixed: the skill did not say which test forms are not read (Bats, `DisplayName =`, GoogleTest, a Java method without a modifier). It also now says "not indented deeper than the test".

## Open Questions

None.
