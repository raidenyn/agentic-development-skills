## Context

The approach, its evidence and the owner's decisions are in `brainstorm.md`. Every full run ends in `attempt` (`lib/gate.mts`, one command) or in `complete` (`lib/tiers.mts`, two levels), both under the gate lock and both shared by the hooks and the CLI. `contentKey` (`lib/tree.mts`) refreshes a private index before and after a run. The single-command form records one pass in `pass.json`; the tiered form records successes per command in `tiers.json` through `finish` (`lib/baselines.mts`), also when a sibling failed.

## Goals / Non-Goals

**Goals:**
- A pass reached by changing what the run is judged by does not count until a non-editing agent or the owner accepts it.
- One guard for both forms, for hooks and the manual run, on both hosts, however the file was written.
- No extra git call on a run that neither fails nor has an open baseline.

**Non-Goals:**
- Prevent the edit, judge whether a test change is right, or prove who accepted it.
- Follow a verify command through wrappers, nested packages or task runners other than those below.
- Protect the gate's own state folder or code; `harness-read-only` and `check` cover the code.
- Enable or tune anything in this repository's config.

## Decisions

1. **One new module, `lib/guard.mts`.** It owns the guarded set, the baseline file, the comparison, the acceptance and the texts. `gate.mts` and `tiers.mts` call it at their one ending; they do not know what is guarded. Alternative: put it into the content key or `tiers.json`; the two forms would then each need their own copy.

2. **The guarded set is a map from item to value.**
   - `file:<path>` → `<mode> <object id>`, for each path of the private index that matches a glob or is named in a command. A command names a path when an argv element, without a leading `./` or the repo root, equals an indexed path.
   - `scripts:package.json` → a digest of the `scripts` object of the root `package.json`, or of the whole text when it does not parse, when a command's first element is `npm`, `pnpm`, `yarn` or `bun`. The whole file would flag every added dependency.
   - `file:` items for `GNUmakefile`, `makefile` and `Makefile` in the root when a command's first element is `make`.
   - `section:verify-gate` → a digest of what decides the verdict: the commands (tiered: with ids, levels and dependencies), `base` and the effective globs. `timeoutSeconds`, `maxBlocks` and `taskFiles` stay out, because the gate itself advises to raise a limit after a timeout.

   The commands of both levels count, whichever level runs.

   Mode and object id come from `contentKey`: its `ls-files -z` becomes `ls-files -s -z`, and `ContentKey` gains `blobs`. No git call is added, and stat data stays out, so a file that was put back equals its old value. The two derived values are read before the command starts, so they belong to the same content as the ids; the globs are matched only when a baseline is opened. They are compiled once per evaluation, with the semantics of `matchesPathGlob`, which today rebuilds its expressions on every call: 25 globs over 20,000 paths took 5.6 s.

3. **Effective globs.** `testFiles` unset means the built-in list; a list replaces it, and `[]` empties the guarded set completely, so no baseline is taken. The built-in list:

   ```text
   **/test/**  **/tests/**  **/__tests__/**  **/__snapshots__/**
   **/*.test.*  **/*.spec.*  **/*_test.*  **/*_spec.*  **/test_*.py  **/conftest.py
   **/*Test.java  **/*Tests.java  **/*Test.kt  **/*Tests.cs  **/*Tests.swift
   **/jest.config.*  **/vitest.config.*  **/vitest.workspace.*  **/playwright.config.*
   **/cypress.config.*  **/karma.conf.*  **/.mocharc.*  **/pytest.ini  **/tox.ini  **/phpunit.xml*
   ```

   `testFiles` joins the config hash and the policy hash only when it is set, like `editFiles`, so an update alone invalidates no recorded pass.

4. **The baseline file.** `guard.json` in the gate's state folder of the worktree, written with `writeJsonAtomic` under the gate lock:

   ```json
   { "version": 1, "branch": "refs/heads/x", "head": "<sha>", "ref": "origin/main", "level": "turn-end",
     "items": { "file:a.test.js": { "value": "100644 <oid>", "base": "<merge base or empty>" } },
     "accepted": { "file:a.test.js": "100644 <oid>" } }
   ```

   `level` is `task-end` only for a tiered `task-end` run. In `accepted` the value of a deleted item is `""`. An unreadable file counts as no baseline.

5. **It applies** when its branch is the current one, or when its `head` is an ancestor of the current HEAD (`merge-base --is-ancestor`). A new branch made from the failing state therefore keeps it. A rebase on the same branch keeps it through the branch name. When `guard.json` exists, this is decided before the commands start, while git calls still have time. Only exit code 1 of the ancestor check means that it does not apply; on any other error it applies, so a git problem cannot replace a baseline with rewritten content.

6. **Opening.** A failed full run takes the values the run started with. With an applicable baseline it takes the current branch, keeps every recorded item, adds the guarded items that are not recorded yet and raises `level`; otherwise it writes a new one. A recorded item that differs but is not flagged (accepted, or an update from the base branch, both by decision 7) is recorded anew with this run's content, and its acceptance goes: the run just failed with that version, so going back to the older one is a change. Each item keeps the merge base of the failure that recorded it. After a deadline no git call can run, so nothing is found exempt and such an item keeps its old record. Without the additions, a test written after the first failure could be weakened after the second one unseen. Failed means: the single command failed in any way but an abort, a stable tiered run has a failed command, or a tiered run hit its deadline after its inputs were read. A baseline that cannot be written or read back never hides the failure: the failed result is reported as before.

7. **Judging.** After every full run whose content was stable, except a failed single-command run, which records nothing and takes no second content key, the items of an applicable baseline are compared with the values after the run. An item differs when its value changed or it is gone. It is not flagged when its accepted value equals the current one, or when an update from the base branch brought it: its baseline value equals its value at the merge base recorded with it, so the branch had not changed it, and its current value equals its value at the current merge base. An item absent on both sides of a comparison counts as equal, so a deletion that came from the base branch is exempt. The values come from the listing for a file and from `git show <commit>:<file>` for the two derived items. Equality with the merge base alone is not enough: `git checkout origin/main -- a.test.js` would drop a failing expectation the branch had added. The guard asks for the merge base itself in the single-command form, because `changedFiles` falls back to HEAD without one; the tiered form has it in `Inputs.base`. The exemption also needs the configured `base` to be the one recorded in `ref`; otherwise a committed `base` of `HEAD` would make every rewrite its own merge base. Each commit is listed once (`ls-tree -r`), because an update can change thousands of files. Without a recorded or a current merge base nothing is exempt, and neither is an item whose value there cannot be read; such an error never fails the run. Only the recorded items are compared, so narrowing `testFiles` cannot shrink an open baseline, and changing it is itself a change of `section:verify-gate`.

8. **Publishing.** In the single-command form a flagged pass writes no `pass.json` and has the result status `flagged`. In the tiered form `finish` is skipped whenever something is flagged, whatever the run's status; the status is `flagged` when no command failed and stays `failed` otherwise, and a flagged `task-end` prints no clean-checkout warning. Both proofs then fail by their present rules and reasons. A stable run that was judged against an applicable baseline, with nothing flagged and no failed command, removes it before it publishes, when the run's level is `task-end` or the baseline's is `turn-end`. A pass never touches a baseline that does not apply, and neither does a single-command pass whose content moved during the run. In the single-command form the level is always `turn-end`. If a crash falls between the two writes, the next run repeats the checks.

   Alternative: record the pass with a mark and consult it in the proofs. It saves reruns while flagged, but every reader of a pass would need to know the mark, and the turn end after a manual run would take the shortcut and report nothing.

9. **Hook results.** The turn end charges the existing ledger with the key `flagged:<digest of the flagged items and their values>` and a maximum of 1, so the same content blocks once per session and counts toward the session's 10. After that, and for a read-only agent, running subagents or a busy ledger, the same text is a notice. A tick gives a notice. The trace is `flagged`. A flagged block carries `stale`, as failing turn ends do; the flagged notices do not.

10. **Texts.** `<what>` is the command line, or the level in the tiered form. At most 10 items are listed, then `and <n> more`; a derived item reads `package.json (scripts)` and `.agents/harness.json (verify-gate)`.

    ```text
    verify: <what> passes, but this pass does not count: what it is judged by changed after verification failed: <items>. Put it back and fix the code instead. If the change is right, a reviewer that edited nothing or the owner accepts it with: node .agents/harness/verify-gate/cli.mjs accept --reason "<why it is right>"
    ```

    The tick notice puts `a task was ticked. Ticked: <items>. ` after `verify: `. The stale text is `verify: the pass at the end of the previous turn was not counted, because what it is judged by changed after verification failed; the next turn end checks again.` A tiered manual run that failed and has flagged items prints the item list after its failures, because nothing of it was recorded.

11. **Accepting.** `accept --reason <text>` takes the gate lock (waiting up to 10 s), refreshes the content key, judges, and stores the current value of every flagged item in `accepted`. It prints the items and the reason, and says to run the gate again. It exits 1 with `verify: nothing to accept.` when nothing is flagged and refuses an empty reason. A later change of an accepted item is flagged again.

12. **The denial.** At `tool.before` the handler denies a shell command that contains `verify-gate/cli.mjs`, an optional quote, any run of whitespace or backslash-newlines, and `accept` as a whole word, when `countsAsEditing` holds for the agent. A root therefore cannot accept after any agent of its session edited, while a subagent that edited nothing can. The denial says who can accept, and to pass a text that only quotes the command from a file (`--body-file`, `-F`).

13. **Telemetry.** `runRecord` reports a flagged run with `status` = `passed` and `flagged_files`, the number of flagged items, and no block field. The attribute is optional and additive, so `event.version` stays 1.

## Risks / Trade-offs

- [Built-in globs match files that are no tests, or miss tests] → a flag costs one block and an acceptance, never the work; `testFiles` replaces the list, and the setup reference tells how to choose it.
- [Test-driven work changes its own new test after a failed full run] → it is flagged only when a failed full run saw the test; edit runs open no baseline. The reviewer accepts it.
- [A failed `task-end` keeps the baseline open through passing turn ends] → intended: that level still fails. `run task-end` closes it.
- [An agent deletes `guard.json`, starts a read-only child only to accept, or calls the CLI through a wrapper] → the guard is no security boundary; the skill says so, and the review of the pull request still sees the change.
- [Work directly on the base branch: a committed rewrite moves the merge base and is exempt] → listed as a limit in the skill.
- [A test the branch had changed and an update from the base branch changes too is flagged] → its content is new to both sides, so a reviewer looks at it once.
- [An editing agent's shell command that only quotes the accept command is denied] → the denial names the way around: pass the text from a file.
- [A flagged command runs again at each turn end] → only until the change is accepted or put back.

## Migration Plan

An update of the tool turns the guard on; no baseline exists until the next failed full run, and recorded passes stay valid. `"testFiles": []` turns it off. A downgrade leaves an unused `guard.json`, and an older `check` rejects the key `testFiles`, so remove the key first. Because an update changes when a pass counts, the pull request title carries `feat!`.

## Open Questions

None.
