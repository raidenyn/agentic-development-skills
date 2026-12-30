## Context

The approach, the measurements and the alternatives are in `brainstorm.md`. `superspec-guards` is a plug-in of the rule engine. At a turn end the engine first awaits every plug-in's `guard.close`, then asks the stops through the synchronous `peek` (no lock) and `next` (under the session lock). Git can therefore run only in `close` and `after`, and the stop judges what `close` left in the plug-in's session slot.

## Goals / Non-Goals

**Goals:**
- Name the scenario when a test that names it changed and it did not, however the test was written, at most once per scenario as a block.
- The same answer for a whole branch from one command.
- No git call and no state while the stop is off.

**Non-Goals:**
- Judge whether test and scenario contradict each other.
- Link tests that name no scenario, or follow helpers and fixtures a test calls.
- Watch scenarios that are new on the branch: there is no earlier text to contradict.
- Enable the reminder in this repository, which needs a pinned release first.

## Decisions

1. **Files.** `lib/scenario-links.mts` holds the pure text rules, `lib/scenario-check.mts` the comparison over a git runner, `lib/scenario-guard.mts` the session side, `lib/scenario-state.mts` the slot's parser and `lib/scenario-cli.mts` the command. The hook passes a runner over `ctx.spawn`, the command one over `execFile`.

2. **Words.** Two names are equal when their words are: a lower-case letter or digit followed by a capital splits, quotes and backticks go, every other run of characters that are neither letters nor digits is one space, all in lower case. This makes `Cart is cleared`, `test_cart_is_cleared` and `cartIsCleared` one name. A name of one word links nothing; `Subagent` would match by accident.

3. **Where a name is read.** On each line: the first string of a call to `test`, `it`, `describe`, `context`, `specify`, `scenario`, `run` or `DisplayName` (also on the next line after an open parenthesis, after a table as in `it.each(rows)('title')`, and after a table over several lines), else the name after `def`, `func`, `fun`, `fn`, `function`, `void` or `class`, or of a method after `public`, `static`, `async` and the like. The whole name counts, and its part before the first `:` with a space; a leading word `test` is dropped. A comment `Scenario: <name>` links the next line that is no comment. Substring matching was measured and rejected.

4. **A test's text** is its first line and every following blank or deeper-indented line, with the closing line; a line of the same indent that opens the body (`{`, `):`) continues it. Annotations, decorators and comments below the named line lead on to the declaration they belong to, and a title that ends a table takes the table with it. A group such as `describe` that carries the name is one test. Lines are trimmed and blank ones dropped. No parser: a language needs only indented bodies. The expressions that read a string never let two alternatives match a backslash, since a regex that backtracks exponentially cannot be stopped by the event's deadline; a line of more than 1000 characters names no test. The tests of one name are compared as a set over all changed test files, so a move is no change, and only a text that was there and is gone counts, so an added test is none.

5. **The comparison.** The base is `git merge-base HEAD <ref>` for the first of `origin/HEAD`, `origin/main`, `origin/master`, `main`, `master` that gives one, else `HEAD`; `--base` names another. Changed and deleted paths come from `git diff --name-only --no-renames --relative`, untracked ones from `git ls-files`; without a changed test that the base has, the check ends there. Scenario names at the base come from one `git grep` with the user's grep settings overridden, texts from `git show` for the linked capabilities only. The current side is read from disk.

6. **Updated scenario.** The scenario's text in the current spec differs from the base or is gone, or the delta of an open change (`openspec/changes/<name>/specs/<capability>/spec.md`, `archive` left out) lists its requirement under MODIFIED without the same text for it, or under REMOVED. White space does not count. One updated scenario settles a name several capabilities share.

7. **The slot.** `scenarios: { base, pending, told }`, absent until the first root event with the stop on. `base` holds `<key>:<content>` of what was unmatched then; `key` is a digest of the scenario's words, `content` one of the texts that are gone and new, so a further change of the same test is seen and an unchanged test elsewhere is not. `pending` is what the last turn end found beyond `base`. `told` holds the keys a notice named. `pending` and `told` keep at most 200; `base` is not cut, because what is cut would look new. A part that does not parse is dropped alone, since `null` for the whole slot would also drop the child guard's records.

8. **Events.** Session start, prompt and turn end of the main agent set the starting point when there is none. A turn end with no background work writes `pending`. A successful edit call of a test path compares, and names the scenarios of the edited files that are not in `told`. All of it only when `ctx.stopListed('superspec-scenario-unchanged')`. The lock is taken only when the part changes.

9. **The stop.** `peek` answers from `pending`. The record's key is the space-joined keys of all scenarios of the block, those it only counts included, so a wide refactoring blocks once; `next` leaves out every key in an earlier record, so the engine's `release` brings the scenarios back. Five scenarios are listed, then the count and the command.

10. **Limits and errors.** Each git call gets at most 2 s and 8 MiB, and none starts in the last second of the event. A failed, cut or late call ends the check: no notice, and `pending` becomes empty. The command reports the error and exits 1.

11. **The command** prints `<capability>: <scenario> (<test files>)` per line and exits 0 also with findings, because whether a scenario still holds is a judgement and the command is no gate.

12. **`task-run`** gets one paragraph in "Implement", before "One branch, one pull request". The reason why a scenario stays goes under "Decided without you", which finalize copies into the pull request, where the reviewer sees it.

## Risks / Trade-offs

- [A refactored test asks about a scenario that still holds] → one notice and one block per scenario and session; the answer is one sentence.
- [Few tests name a scenario] → the rule asks to name new tests so. Of the 4,487 test titles here, 98 equal a scenario name and 399 more contain one. The skill says what is not seen.
- [An unrelated open change's delta modifies the same requirement] → counts as updated; the pull request review still sees the test.
- [A branch switch in one session shows older unmatched tests] → one block, then silence.
- [A large repository makes git slow] → the limits above; the reminder is lost, the turn is not.

## Migration Plan

None. The update of the tool adds code that is off. To switch it on, add `superspec-scenario` to `rules` and `superspec-scenario-unchanged` to `stops` in the `rule-engine` section and write the pointers. An older `superspec-guards` drops the unknown part of the slot.

## Open Questions

None.
