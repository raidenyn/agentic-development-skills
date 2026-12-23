# verify-gate-triggers Specification

## Purpose

A verify gate that runs a repository's one configured verify command when a file is edited, when a task is ticked and at turn end. It hands the command what changed, returns at once when the content already passed, bounds how often a turn end is blocked, and registers the `verify-pass` proof.

## Requirements

### Requirement: One configured command
With `verify-gate.command` in `.agents/harness.json` the gate SHALL run exactly that one argv without a shell at the repo root. All single-command requirements remain in force in this mode. With `verify-gate.gates` the tiered requirements below SHALL override conflicting single-command rules. Both modes retain tick detection, worktree locking, edit attribution, process cleanup and notice exemptions.

#### Scenario: Argv without a shell
- **WHEN** `command` is `["node", "scripts/verify.mjs"]`
- **THEN** that program runs with those arguments in the repo root, and no shell interprets them

#### Scenario: Missing program
- **WHEN** the program does not exist
- **THEN** the run counts as failed with a text naming the command

#### Scenario: Existing installation
- **WHEN** an existing single-command repository updates
- **THEN** its config, edit checks, trigger variables, pass records, proof and plain `run` retain their meaning; legacy `run turn-end` and `run task-end` both fail with a tiered-mode diagnostic; only a flagged pass (see "Flagged pass") is no longer recorded

#### Scenario: Opt-in scope
- **WHEN** `gates` is selected
- **THEN** replace Edit trigger, Edit trigger scope, No-change shortcut, Manual run, Changed-file list, Handover to the command, Bounded run, Phase file handover and verify-pass proof with their tiered counterparts; apply the tiered charge and message rules below to ticks and turn ends

### Requirement: Handover to the command
Every run SHALL set `VERIFY_TRIGGER` (`edit`, `task` or `turn-end`), `VERIFY_BASE` (the merge-base of HEAD and `verify-gate.base`, else HEAD, else empty when there is no HEAD) and `VERIFY_CHANGED_FILES` (the path of `changed.txt` in the gate's state folder, a plain text file listing changed paths, one per line). For `edit` it SHALL also set `VERIFY_FILE`, the edited path relative to the repo root, and for other triggers it SHALL unset an inherited `VERIFY_FILE`.

#### Scenario: Turn-end handover
- **WHEN** a turn end fires with one tracked file modified against the base
- **THEN** the command gets `VERIFY_TRIGGER=turn-end`, `VERIFY_BASE` set to the merge-base sha, no `VERIFY_FILE`, and a changed list containing the modified path

#### Scenario: Line-ending-only change is listed
- **WHEN** after a full pass a file changes only from LF to CRLF and git's attributes normalize it to the same blob
- **THEN** that path is in the changed list

#### Scenario: Flagged file is listed
- **WHEN** a file marked `assume-unchanged` in the real index is edited
- **THEN** that path is in the changed list

### Requirement: Changed-file list
The changed list SHALL include every path whose content differs from the base, every untracked non-ignored file of the real index, and every path whose stat entry changed since the last full pass or that has gone since then.

#### Scenario: Untracked with git rm --cached
- **WHEN** an unchanged file is untracked with `git rm --cached` and another edit triggers a run
- **THEN** that file is in the changed list

### Requirement: Bounded run
A run SHALL be bounded by `timeoutSeconds` (default 900) and by the hook's deadline, whichever comes first. At the bound, the command's whole process group SHALL get SIGTERM and then SIGKILL, and the gate SHALL return only after the command has exited. The model SHALL see the last 60 lines of a failed run's output.

#### Scenario: Timeout
- **WHEN** the command runs longer than `timeoutSeconds`
- **THEN** its process group is terminated and the failure text says the run timed out

#### Scenario: A descendant ignores SIGTERM
- **WHEN** the command starts a child that traps SIGTERM, and the bound is reached
- **THEN** the child is killed with SIGKILL before the gate returns

### Requirement: Edit trigger
After an edit tool changes files, the gate SHALL run the command once per edited file in the edit scope (see "Edit trigger scope") with `VERIFY_TRIGGER=edit`. A failure SHALL reach the model as context after the tool call. An edit run SHALL NOT write, refresh or delete the pass record.

#### Scenario: Edit that fails lint
- **WHEN** the agent edits a file and the command exits non-zero for `VERIFY_TRIGGER=edit`
- **THEN** the model receives, after the edit, the failure output naming the file

#### Scenario: Edit during another run
- **WHEN** an edit's check finds the gate lock held by another run and the lock is released before the edit's deadline
- **THEN** the edit's check runs and its failure reaches the model after the tool call

#### Scenario: Edit pass does not count as a full pass
- **WHEN** an edit run passes and the tree has not passed a full run
- **THEN** no pass record exists and `verify-pass` fails

### Requirement: Ticked task trigger
When an item in a file matching `verify-gate.taskFiles` (default `openspec/changes/*/tasks.md`) changes from an unticked checkbox `- [ ]` to a ticked one (`- [x]` or `- [X]`), the gate SHALL start a full run with `VERIFY_TRIGGER=task` instead of the edit run. A failure SHALL reach the model as context after the tool call, saying that a task was ticked while verification fails.

#### Scenario: Tick while a check fails
- **WHEN** the agent ticks `- [ ] 1.1` in `openspec/changes/x/tasks.md` and the command fails
- **THEN** a full run with `VERIFY_TRIGGER=task` runs and its failure reaches the model after the edit

#### Scenario: Non-matching file
- **WHEN** a checkbox is ticked in `docs/notes.md`
- **THEN** no task run starts, and `docs/notes.md` gets the edit run only if it is in the edit scope

### Requirement: Tick detection by item identity
The gate SHALL match checkbox items by their text after the box, not by line position. A tick SHALL be an item whose unticked count fell and whose ticked count rose between the call's before-image and the file afterwards. Adding an item that is already ticked SHALL NOT be a tick. Ticks of an item already recorded after the call's before-image SHALL be subtracted from what the call detected.

#### Scenario: Other ticked items unchanged
- **WHEN** an edit ticks `1.2` in a file where `1.1` and `1.4` are already ticked
- **THEN** exactly one tick is detected

#### Scenario: Moved and ticked
- **WHEN** an edit moves `- [ ] A` elsewhere in the file and ticks it
- **THEN** one tick is detected

#### Scenario: Added done item
- **WHEN** an edit adds a new line `- [x] 9.9 New`
- **THEN** no tick is detected, and the edit run happens if the file is in the edit scope

#### Scenario: New tasks file created ticked
- **WHEN** an edit creates `openspec/changes/y/tasks.md` that already contains `- [x] 1.1 Done`
- **THEN** no tick is detected, and the edit run happens if the file is in the edit scope

#### Scenario: Re-tick after an untick between sessions
- **WHEN** a tick of A was recorded, the user unticks A between sessions, and the next session ticks A again
- **THEN** the new tick is detected

#### Scenario: Two real ticks of one label
- **WHEN** a child ticks one item `A` and an overlapping shell call ticks a second item `A`
- **THEN** the shell call still reports one tick

#### Scenario: Overlapping calls report once
- **WHEN** a child's edit ticks A while a longer root shell call that began earlier is running
- **THEN** A is reported once

### Requirement: Call-scoped before-images
At each shell or edit `tool.before`, the gate SHALL record the checkbox counts of the matching task files for that call, without waiting for any lock. At the call's `tool.after`, including after a failed call, it SHALL compare against that record. A verify run SHALL NOT refresh the task snapshot, so no tick is absorbed before its call is compared.

#### Scenario: Tick by sed
- **WHEN** a shell command such as `sed -i` ticks a box in a matching tasks file
- **THEN** a full run with `VERIFY_TRIGGER=task` runs after that shell call

#### Scenario: Tick during another run
- **WHEN** a shell command ticks a box while another process holds the gate lock
- **THEN** the tick is still detected after that shell call

#### Scenario: Untick between sessions, then a whole-file write
- **WHEN** a user unticks item A between sessions, and the next session ticks A again with a whole-file `Write`
- **THEN** the tick is detected from that call's before-image, recorded at its `tool.before`

#### Scenario: Another agent's tick is not seen twice
- **WHEN** a subagent ticks a box and the root agent then edits that file without ticking anything
- **THEN** only the subagent's edit starts a task run

### Requirement: Every turn end runs the gate
At every turn end, the root agent's and each subagent's, the gate SHALL start a full run with `VERIFY_TRIGGER=turn-end`. A failure SHALL block the turn end with a text that starts `verify:` and names the attempt number, unless a notice applies: when a root turn end reports running subagents (`background > 0`), or when the agent does not edit (see "Turn-end block only for an editing agent"). A notice SHALL NOT count toward any block limit.

#### Scenario: Subagents still running
- **WHEN** the root agent's turn end arrives with `background: 1` and the run fails
- **THEN** the command runs, and the turn end passes with a notice containing the failure

#### Scenario: Subagent turn end
- **WHEN** a subagent that counts as editing ends its turn and the run fails
- **THEN** the subagent's turn end is blocked

#### Scenario: Read-only session is not blocked
- **WHEN** a root session with no edits by any of its agents, such as a `claude -p` reviewer, ends its turn and the run fails
- **THEN** the command runs, the turn end passes with the "edited no files" notice containing the failure, no block is charged, and the pass record is deleted

#### Scenario: Read-only subagent is not blocked
- **WHEN** a reviewer subagent that made no edits ends its turn while files another agent wrote fail the check, and none of those writes happened during one of the reviewer's shell calls
- **THEN** its turn end passes with the "edited no files" notice and no block is charged

#### Scenario: Root answers for its subagents' edits
- **WHEN** the root made no edits, its implementer subagent did, no subagent is running, and the root's turn-end run fails
- **THEN** the root's turn end is blocked

#### Scenario: Turn end after a passing edit still verifies
- **WHEN** an edit's run passes and a turn end follows on the same content, whose full run fails
- **THEN** the turn-end run happens, the failure blocks the turn end, and `verify-pass` does not hold

### Requirement: Bounded turn-end blocks
For the same session and failure, counting the root agent and all its subagents together, the gate SHALL block at most `min(maxBlocks, 3)` times (default 3), and `check` SHALL reject `maxBlocks` outside 1–3. It SHALL also block at most 10 times in total per session. After a limit, the turn end SHALL pass with a notice saying verification still fails and how to run it by hand.

#### Scenario: Fourth turn end on the same failure
- **WHEN** a turn end with the same failure has already been blocked three times in this session
- **THEN** the command still runs, and the turn end passes with a notice instead of a block

#### Scenario: Root and subagent share the limit
- **WHEN** a subagent was blocked twice and the root once by the same failure in one session
- **THEN** the next turn end with that failure, by either agent, passes with a notice

#### Scenario: Cosmetic edits do not reset the limit
- **WHEN** three turn ends were blocked by the same failure and the agent edited an unrelated file before each
- **THEN** the fourth turn end with that failure passes with a notice

#### Scenario: A superseded block does not count
- **WHEN** an OpenCode turn-end result is superseded because a newer turn started
- **THEN** its charge is refunded and the counter for that failure is unchanged, whether or not its stale notice is shown

#### Scenario: Simultaneous failures at count two
- **WHEN** the root and a subagent of one session fail with the same failure at the same moment, with two blocks already counted
- **THEN** exactly one of them is blocked, and the other gets the notice

### Requirement: Charge before delivery
A block SHALL be charged to the session's count before it is delivered, as a charge `{id, key, confirmed}` in the session's `blocks.json` ledger. The acknowledgement SHALL mark the charge confirmed. The charge SHALL be removed only when the block is known not to have been delivered (superseded, rejected, or the write failed). A charge whose acknowledgement never arrives SHALL stay charged. If the ledger cannot be charged, the turn end SHALL NOT be blocked.

#### Scenario: Acknowledgement lost
- **WHEN** a block was delivered and its acknowledgement cannot finish before the deadline
- **THEN** the block still counts toward the limit

#### Scenario: Ledger busy
- **WHEN** a turn end fails and the ledger's own lock is not free within 2 seconds
- **THEN** the turn end is not blocked and gets a notice that the block counter was busy

### Requirement: Failure identity
Two failures SHALL be the same when their exact argv, their exit status (with the signal name, if any) and their output tail match after normalizing only volatile fields: the repo root, temp paths, timestamps, durations, and hex values that cannot be decimal codes. Any other difference in the tail SHALL make a new failure with its own count, bounded only by the session's 10-block backstop. A pass SHALL NOT reset the count of a failure.

#### Scenario: Diagnostic codes stay distinct
- **WHEN** one failure prints `E101` and a later one prints `E202`, with otherwise equal output
- **THEN** they count as two failures

#### Scenario: Different signals stay distinct
- **WHEN** identical output ends once with SIGSEGV and once with SIGABRT
- **THEN** they count as two failures

#### Scenario: Node test durations
- **WHEN** the same failing Node test fails four turn ends in a row with different `duration_ms` values
- **THEN** it counts as one failure, so the fourth turn end passes with the notice

#### Scenario: A changing temp path is the same failure
- **WHEN** two runs fail with output that differs only in a path under the OS temp directory
- **THEN** they count as one failure

#### Scenario: A changed count in the tail is a new failure
- **WHEN** a failure printing `3 failed` was blocked three times and the next run prints `2 failed`
- **THEN** that run is blocked as attempt 1 of a new failure

#### Scenario: A pass does not reset the count
- **WHEN** a failure was blocked three times, a turn end then passed, and the same failure returns
- **THEN** the turn end passes with the limit notice

### Requirement: Stale text of a failing turn end
Every failing turn-end result of the gate (a block, a limit notice or a busy-ledger notice) SHALL carry `stale` set to `verify: the check at the end of the previous turn failed and was not counted; the next turn end checks again. <command> failed: <body>`. That text SHALL contain no attempt count and no instruction to fix anything. The background notice, given while subagents still run, the "edited no files" notice, and a passing, skipped or contended turn end SHALL carry no `stale`, except the block of a flagged pass (see "Outcome of a flagged pass").

#### Scenario: A failing turn end carries stale text
- **WHEN** a turn end fails and is blocked
- **THEN** the result's `stale` is exactly the fixed text with the command and the failure body

#### Scenario: A passing turn end carries none
- **WHEN** a turn end passes with nothing flagged
- **THEN** the result has no `stale`

#### Scenario: The background notice carries none
- **WHEN** a root turn end fails while a subagent still runs
- **THEN** the background notice has no `stale`

#### Scenario: The edited-no-files notice carries none
- **WHEN** a turn end fails for an agent that does not edit
- **THEN** the "edited no files" notice has no `stale`

### Requirement: Content key
The gate SHALL compute a content key from a private index kept in its state folder and built with `git read-tree HEAD`, so the real index is never changed and its flags are not inherited. The key SHALL be a git tree id over tracked and untracked non-ignored files, plus a digest of their filesystem stat data from `lstat` (path, mode, ctime, mtime, inode, size), plus a hash of the `verify-gate` config section with its defaults filled in.

#### Scenario: Unchanged commit
- **WHEN** a full run passed and that content is committed unchanged
- **THEN** the key is unchanged

#### Scenario: Same-size edit with restored mtime
- **WHEN** a file is rewritten with the same size and its mtime is then restored
- **THEN** the key changes

#### Scenario: Repo with core.trustctime=false
- **WHEN** the repo sets `core.trustctime=false` and a file is rewritten with the same size and its old mtime restored
- **THEN** the key changes

#### Scenario: Linked worktree
- **WHEN** the gate runs in a linked git worktree
- **THEN** membership is read from that worktree's own index (`git rev-parse --git-path index`), and the real index is unchanged

#### Scenario: Force-tracked ignored file
- **WHEN** an ignored file is force-added to the real index and later edited
- **THEN** the key changes

### Requirement: No-change shortcut
When the content key equals the pass record's, the gate SHALL return at once without running the command, for every trigger that reaches the gate. A full run that passes SHALL write the pass record only if the key is the same before and after the run and nothing is flagged (see "Flagged pass"). A full run that fails SHALL delete the pass record.

#### Scenario: Unchanged tree
- **WHEN** a full run has passed and a turn end fires with no file changed since
- **THEN** the command is not run and the turn end passes

#### Scenario: Changed tree
- **WHEN** any tracked or untracked non-ignored file changes after a full pass
- **THEN** the next trigger that reaches the gate runs the command; an edit outside the edit scope does not reach it

#### Scenario: Tree changes during the run
- **WHEN** a file changes while a passing full run is in progress
- **THEN** no pass record is written

### Requirement: One run at a time
Two runs SHALL NOT overlap in one worktree. A full run that finds the gate lock held by a live process SHALL wait for it until its deadline. A lock SHALL be taken over only from a dead owner, never because of its age, and a stale contender SHALL NOT displace a live owner.

#### Scenario: Two processes at once
- **WHEN** two hook processes trigger full runs at the same moment
- **THEN** one runs, the other waits and then takes the shortcut or runs, and no record is left partial

#### Scenario: Stale contender wakes up late
- **WHEN** a process pauses after seeing a dead owner, others claim and release the lock, and a live owner holds it
- **THEN** the paused process does not obtain the lock and the live owner keeps it

### Requirement: verify-pass proof
The verify gate SHALL register a proof named `verify-pass`. It SHALL hold, returning null, exactly when the pass record matches the current content key. Otherwise it SHALL return a failure text that says why: no full pass yet, content changed since the pass, config changed, or verification running.

#### Scenario: Commit of unchanged content
- **WHEN** a full run passed and that content is committed unchanged
- **THEN** `verify-pass` still holds

#### Scenario: Edit after the pass
- **WHEN** any file is edited after the full pass, including an LF-to-CRLF-only edit
- **THEN** `verify-pass` fails with a text saying the content changed since the last pass

### Requirement: Manual run
`node .agents/harness/verify-gate/cli.mjs run` SHALL run a full check outside any host, with `VERIFY_TRIGGER=turn-end` and the same shortcut and pass record rules. It SHALL print the result, exit 0 on a pass with nothing flagged or when nothing changed since the last full pass, and exit non-zero on failure, on a flagged pass (see "Outcome of a flagged pass") or when another run held the lock until its deadline. Hook failure notices SHALL point to this command.

#### Scenario: Manual full run
- **WHEN** `cli.mjs run` is executed on a tree whose command passes with nothing flagged
- **THEN** it exits 0 and `verify-pass` holds afterwards

### Requirement: Edit trigger scope
Without `verify-gate.editFiles`, every edited file SHALL be in the edit scope. With it, a file SHALL be in scope only if its repo-relative path matches one of its globs (see "editFiles glob matching"). When an edit call reports files and none is in scope, the verify gate SHALL spawn no process, add nothing to the tool result and trace `edit-skipped`. A tick, an empty file list and an unset command SHALL behave as without the key.

#### Scenario: Edit of a file outside editFiles
- **WHEN** `editFiles` is `["**/*.ts"]` and the agent edits `docs/notes.md`
- **THEN** the gate spawns no process (neither the command nor git), the tool result gets no context, and with `AGENT_HARNESS_TRACE=1` the event's `verify-gate` outcome is `edit-skipped`

#### Scenario: Edit of a file inside editFiles
- **WHEN** `editFiles` is `["**/*.ts"]` and the agent edits `src/a.ts` and `root.ts`
- **THEN** the command runs once per file with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` set to that file

#### Scenario: Matching and non-matching files in one call
- **WHEN** `editFiles` is `["**/*.ts"]` and one call edits `src/a.ts` and `README.md`
- **THEN** the command runs once, for `src/a.ts` only

#### Scenario: Tick in a file outside editFiles
- **WHEN** `editFiles` is `["**/*.ts"]` and the agent ticks an item in `openspec/changes/x/tasks.md`
- **THEN** a full run with `VERIFY_TRIGGER=task` runs, as without `editFiles`

#### Scenario: Call with no edited files
- **WHEN** `editFiles` is set, the command is set, and an edit `tool.after` without a tick reports no files (for example only paths outside the repo)
- **THEN** the gate returns nothing and traces nothing, as without `editFiles`

#### Scenario: Command not set
- **WHEN** `editFiles` is set, `command` is not, and the agent edits a file outside `editFiles`
- **THEN** the gate fails with the "set verify-gate.command" error, as without `editFiles`

#### Scenario: editFiles absent
- **WHEN** `editFiles` is not set and the agent edits `docs/notes.md`
- **THEN** the command runs once with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=docs/notes.md`

### Requirement: editFiles glob matching
`editFiles` globs SHALL be matched against the repo-relative path segment by segment. In a pattern, `\` SHALL count as `/`. The path SHALL be split on `/` only, as the adapters deliver it, so a `\` in a POSIX file name stays part of that name. `.` and empty segments SHALL be ignored in both. `**` as a whole segment SHALL match zero or more segments. Any other segment SHALL match exactly one path segment, with `*` for any run of characters and `?` for one character.

#### Scenario: Dot segments in a pattern
- **WHEN** `editFiles` is `["./src/**/*.ts"]` and the agent edits `src/a.ts`
- **THEN** the command runs once for `src/a.ts`

#### Scenario: Backslash in a file name
- **WHEN** `editFiles` is `["src/*.ts"]` and the agent edits the root file named `src\a.ts`
- **THEN** the file is not in scope

#### Scenario: Globstar only as a whole segment
- **WHEN** `editFiles` is `["src/**.ts"]`
- **THEN** `src/a.ts` is in scope and `src/nested/a.ts` is not

#### Scenario: Trailing globstar
- **WHEN** `editFiles` is `["src/**"]`
- **THEN** `src/a.ts` and `src/x/y.ts` are in scope and `docs/a.md` is not

### Requirement: editFiles config key
The `verify-gate` section SHALL accept an optional `editFiles` key: a non-empty list of non-empty glob strings with the `taskFiles` glob syntax. `check` SHALL fail when `editFiles` is present and is not such a list, and SHALL keep rejecting unknown keys. Setting or changing `editFiles` SHALL change the config hash, so the next trigger that reaches the gate runs the command. A section without `editFiles` SHALL keep the hash it had before the key existed.

#### Scenario: Invalid editFiles
- **WHEN** `editFiles` is `"**/*.ts"`, `[]` or `[""]`
- **THEN** `check` exits non-zero and names `verify-gate.editFiles`

#### Scenario: Valid editFiles
- **WHEN** `editFiles` is `["**/*.ts", "src/**"]` and the rest of the section is valid
- **THEN** `check` passes

#### Scenario: Adding editFiles invalidates the pass
- **WHEN** a full pass is recorded and `editFiles: ["**/*.ts"]` is then added to the section
- **THEN** `verify-pass` reports that the config changed, a Markdown edit is still skipped, the next turn end runs the command, and a second turn end with nothing changed runs nothing

#### Scenario: Hash without editFiles is unchanged
- **WHEN** a section has no `editFiles`
- **THEN** its config hash equals the hash the previous tool version computed for it

### Requirement: Block ledger shared across worktrees
The session's `blocks.json` ledger SHALL be kept in `<git common dir>/agent-harness/verify-gate/sessions/<host>-<session>/`, so every worktree of one repository charges the same ledger for a session. All other gate state, the `edited` markers included, SHALL stay under the checkout's own git dir.

#### Scenario: Limit follows a move between worktrees
- **WHEN** a session was blocked twice by one failure in one worktree, then edits in another linked worktree of the same repository and hits the same failure there, with `maxBlocks` 2
- **THEN** the turn end in the second worktree passes with the limit notice instead of a block

#### Scenario: Main checkout path unchanged
- **WHEN** the gate runs in a main checkout
- **THEN** the ledger is at the same path as before, `<git dir>/agent-harness/verify-gate/sessions/<host>-<session>/blocks.json`

### Requirement: Output of a passing edit run
When an edit run passes and the last 60 lines of its output (read from at most the last 1 MiB) are not blank, the gate SHALL add those lines to the tool result as context after the tool call, as `verify: <command> passed after the edit of <file>:` followed by the lines. An edit pass whose last 60 lines are empty or only whitespace, and any passing task or turn-end run with nothing flagged (see "Flagged pass"), SHALL add nothing.

#### Scenario: Edit pass with output
- **WHEN** the agent edits a file and the command exits 0 for `VERIFY_TRIGGER=edit` after printing `eslint --fix rewrote src/a.js`
- **THEN** the model receives, after the edit, `verify: <command> passed after the edit of src/a.js:` followed by that line, on Claude Code and on OpenCode

#### Scenario: Silent edit pass
- **WHEN** an edit run exits 0 and prints nothing, or only spaces and newlines
- **THEN** nothing is added to the tool result

#### Scenario: Full-run pass with output
- **WHEN** a task run or a turn-end run exits 0 after printing a line, with nothing flagged
- **THEN** nothing reaches the model

#### Scenario: Several files in one edit
- **WHEN** one edit changes two files, the run for the first passes after printing a line and the run for the second fails
- **THEN** the model receives the first file's passed note followed by the second file's failure, in file order

#### Scenario: Long passing output
- **WHEN** an edit run exits 0 after printing 100 lines
- **THEN** the context carries only the last 60 of them

### Requirement: Declared tool kinds
The verify gate's `tool.json` SHALL declare `"tools": ["shell", "edit"]`. These are the only tool kinds its `tool.before` and `tool.after` handling acts on. Edits, shell calls and ticked tasks SHALL reach the gate as before.

#### Scenario: Read does not reach the gate
- **WHEN** a `tool.after` with kind `read` is dispatched in a repo with the verify gate installed
- **THEN** the verify gate is not called

#### Scenario: A tick through a shell call still runs the gate
- **WHEN** a `Bash` call ticks a task in a configured task file
- **THEN** the gate runs with the `task` trigger, as before

### Requirement: Phase file handover
Every run the handler starts SHALL set `VERIFY_PHASES_FILE` to a file in the gate's state folder that is empty when the command starts, and SHALL read it after the command ends while still holding the gate lock. `cli.mjs run` SHALL NOT set `VERIFY_PHASES_FILE` and SHALL unset an inherited value. When the file cannot be created, the run SHALL go on without the variable. The command's exit code, output, the gate's result, messages, blocks and pass record SHALL NOT depend on the file's content.

#### Scenario: Empty at each run
- **WHEN** one run's command writes three phase lines and the next run's command writes none
- **THEN** the second run reads no phase lines

#### Scenario: Manual run
- **WHEN** `cli.mjs run` runs the command with `VERIFY_PHASES_FILE` set in its environment
- **THEN** the command sees no `VERIFY_PHASES_FILE`

### Requirement: Edits of an agent
The gate SHALL record, per session and agent in this worktree, whether the agent edits. An agent SHALL count as editing for the rest of the session from its first edit-kind `tool.after` that reports a repo file, in `editFiles` or not, or its first shell call that changed the shell fingerprint (see "Shell call fingerprint"). An agent that already counts as editing SHALL take no fingerprints.

#### Scenario: Edit tool marks the agent
- **WHEN** a subagent's `Edit` call reports `src/a.ts`
- **THEN** that subagent counts as editing

#### Scenario: Edit outside editFiles still marks
- **WHEN** `editFiles` is `["**/*.ts"]` and an agent edits `docs/notes.md`
- **THEN** no edit run starts, and the agent counts as editing

#### Scenario: Shell write marks the agent
- **WHEN** an agent runs `sed -i` on a tracked file that is already modified
- **THEN** the fingerprints before and after the call differ, and the agent counts as editing

#### Scenario: Read-only shell call does not mark
- **WHEN** an agent runs `git diff` and nothing else changes the worktree during the call
- **THEN** the agent does not count as editing

#### Scenario: Fingerprint error marks the agent
- **WHEN** `git status` fails at a shell call's `tool.after`
- **THEN** the agent counts as editing

#### Scenario: Missing before-fingerprint marks the agent
- **WHEN** a shell call's `tool.after` finds no fingerprint recorded at its `tool.before`, for example after a `tool.before` timeout
- **THEN** the agent counts as editing

#### Scenario: Another agent's write during a shell call marks the agent
- **WHEN** another agent writes a file while a read-only agent's shell call runs
- **THEN** the read-only agent counts as editing

#### Scenario: No fingerprint after the first edit
- **WHEN** an agent that already counts as editing starts a shell call
- **THEN** the gate runs no `git status` for that call

### Requirement: Shell call fingerprint
The gate SHALL fingerprint the worktree at a shell call's `tool.before` and at its `tool.after`, including after a failed call. The fingerprint SHALL cover the output of `git rev-parse -q --verify HEAD`, the output of `git status --porcelain=v1 -z --untracked-files=all --no-renames` on the real index, and the size, mtime and ctime of each listed path. It SHALL be taken without the gate lock and without writing the real index. A fingerprint that cannot be taken SHALL count as a change.

#### Scenario: Second write to a modified file
- **WHEN** a shell call rewrites a tracked file that was already modified before the call
- **THEN** the two fingerprints differ

#### Scenario: Shell call that moves HEAD marks the agent
- **WHEN** on a clean tree an agent's shell call runs `git merge`, `git reset --hard <commit>` or `git checkout <branch>` and HEAD moves
- **THEN** the two fingerprints differ and the agent counts as editing

#### Scenario: Index untouched
- **WHEN** a fingerprint is taken
- **THEN** the real index file is not rewritten

### Requirement: Turn-end block only for an editing agent
A turn end SHALL be blocked only for an agent that edits (see "Edits of an agent"): a subagent that counts as editing, or a root whose session has any agent that counts as editing. Any other agent's failing turn end, unless the background notice applies, SHALL get the uncharged notice `verify: <command> fails, but this agent edited no files, so this turn end is not blocked.` and the failure body, with no `stale`. The run and its pass record SHALL NOT depend on this.

#### Scenario: Notice instead of a block
- **WHEN** an agent with no edits ends its turn and the run fails
- **THEN** the result is the "edited no files" notice with the failure body, with no `stale`, and the block ledger is unchanged

#### Scenario: Background notice wins
- **WHEN** a root with no edits in its session ends its turn with `background: 1` and the run fails
- **THEN** the result is the background notice

### Requirement: Interrupted shell call
At an agent's own turn end, before the run, the gate SHALL settle every shell fingerprint the agent recorded whose call never reached `tool.after`. It SHALL compare that fingerprint with a fresh one, count a difference or an error as an edit of that agent, and delete the recorded fingerprint either way.

#### Scenario: Interrupted shell call that wrote counts as an edit
- **WHEN** an agent's shell call recorded a fingerprint, changed a file and never reached `tool.after`, and the agent's turn end fails
- **THEN** the agent counts as editing for the rest of the session and the turn end is blocked

#### Scenario: Denied shell call does not mark
- **WHEN** another hook denies an agent's shell call after the verify gate recorded its fingerprint, nothing else changes the worktree, and the agent's turn end fails
- **THEN** the agent does not count as editing, its turn end gets the "edited no files" notice, and the recorded fingerprint is gone

### Requirement: Tiered configuration and selection
`check` and execution SHALL require one form. Under `gates`, require `turn-end` and `task-end`, each with optional positive finite `timeoutSeconds` and nonempty `commands` (globally unique nonempty string `id`, nonempty string argv `command`, optional `dependsOn` ID array). Reject unknown fields, missing dependencies, cycles, fast dependencies on task-end and legacy command, editFiles or top-level timeout. Keep base, taskFiles, maxBlocks and testFiles defaults.

#### Scenario: Invalid graph
- **WHEN** a fast command depends on a slow command or an ID repeats
- **THEN** both entry points diagnose the configuration before spawning checks

#### Scenario: Logical steps
- **WHEN** tiered `run`, `run turn-end`, a tick or a turn end occurs
- **THEN** only fast commands are selected, ticks give feedback and turn ends retain blocking behavior; ordinary edits alone launch no command

#### Scenario: Cumulative PR check
- **WHEN** `run task-end` is requested
- **THEN** both levels are selected once, sharing current successful command records with hooks and CLI; unknown levels fail

### Requirement: Tiered scheduling
The runner SHALL start ready argv concurrently without a shell at repo root, require successful prerequisites and finish independent work. Report IDs, durations, bounded errors and skip reasons in declaration order. The deadline covers lock wait through final validation (10 seconds fast, 180 cumulative by default). Timeout stops scheduling and terminates process groups with bounded cleanup. CLI SHALL exit nonzero on failure or incomplete work.

#### Scenario: Failed prerequisite
- **WHEN** build fails while lint passes and integration depends on build, with nothing flagged (see "Flagged pass")
- **THEN** integration stays blocked and stable lint success remains reusable

#### Scenario: Exhausted deadline
- **WHEN** lock wait and execution exhaust the budget
- **THEN** no further work starts and no new proof is granted

### Requirement: Tiered command inputs
Commands SHALL receive `VERIFY_BASE` (merge base), `VERIFY_TRIGGER` (task for tick, turn-end otherwise), no `VERIFY_FILE`, and `VERIFY_CHANGED_FILES` listing the working tree diff from base including nonignored untracked paths. `VERIFY_PENDING_FILES` SHALL name a private list: branch diff on first use, then changes since that command passed including stat changes, deletions and reversions.

#### Scenario: Representing changes
- **WHEN** preparing lists
- **THEN** preserve whitespace, one relative path per line, include both sides of renames and fail explicitly on missing merge base or unrepresentable paths

#### Scenario: Independent baselines
- **WHEN** A passes fast, B changes, lint passes B but unit fails B, then C changes
- **THEN** lint receives C, unit receives B and C, and first-use task-end checks receive A, B and C

#### Scenario: Reversion
- **WHEN** a previously verified A returns to base
- **THEN** A is pending even though it vanishes from the branch diff

#### Scenario: Empty first list
- **WHEN** a fresh checkout matches the base
- **THEN** uncached commands still run with existing empty lists

### Requirement: Tiered state and proofs
The gate SHALL atomically store versioned successes per worktree and ID separately from retry and proof state. On branch switch, merge-base change, policy change or invalid state omit `VERIFY_PENDING_FILES` for broad checks until each affected ID succeeds. Retry failures without advancing baselines. Store no success of a run with a flagged item (see "Flagged pass"). Skip current successes.

#### Scenario: Current proof
- **WHEN** checking either proof under lock
- **THEN** require current content, branch, config, base and fast success for `verify-pass`; additionally require explicit successful task-end bound to current HEAD and clean index and worktree (including no nonignored untracked files) for `verify-task-end-pass`; legacy records grant neither tiered proof

#### Scenario: Commit after verification
- **WHEN** verified content is committed unchanged on the same branch and base
- **THEN** task-end must bind the new HEAD before PR proof holds and can reuse unchanged checks

#### Scenario: Deferred reset
- **WHEN** a rebase changes the merge base and a fast run succeeds
- **THEN** task-end-only checks still require broad verification even if their branch diff is empty

#### Scenario: Concurrent writes
- **WHEN** content, HEAD, branch, base or configuration differs at final validation
- **THEN** discard new results, fail the CLI and notify hooks without blocking or charging

### Requirement: Tiered failure accounting
The gate SHALL track each failed command by ID and normalized failure identity, charging eligible failures together once against the session cap. Block while any charge is eligible subject to existing exemptions, limits and refund rules. Blocked descendants SHALL consume no attempt.

#### Scenario: One remaining failure
- **WHEN** lint and unit fail together, then only unit fails identically
- **THEN** unit retains its count and the two turns consume at most two session blocks

### Requirement: Tiered incomplete runs
Incomplete attempts SHALL exit 1 manually, publish no successes or proofs (including finished siblings) and retain earlier baselines. Hook outcomes below use existing exemptions, limits and refunds. Host cancellation takes priority, then lock contention, then the acquired run's deadline, then input drift. A corrupt cache alone SHALL trigger broad recovery, not an incomplete attempt.

#### Scenario: Deadline after lock acquisition
- **WHEN** the level deadline expires during preparation, checks or final validation
- **THEN** charge one block per eligible turn end against `deadline:<level>` up to maxBlocks and the session cap, irrespective of active IDs, notify on ticks, charge no command ID, and say `Verification timed out. Run node .agents/harness/verify-gate/cli.mjs run task-end to retry with the longer budget.` on fast timeout

#### Scenario: Recovery under the cumulative budget
- **WHEN** a broad fast run times out and task-end subsequently passes under its own deadline
- **THEN** its fast successes seed the next unchanged fast run, which starts no command

#### Scenario: Abort, contention or unstable input
- **WHEN** cancelled by the host, unable to acquire the lock in time, or inputs move
- **THEN** never block or charge, notify if deliverable, and trace `aborted`, `contended` or `unstable` locally respectively

#### Scenario: Unusable input
- **WHEN** the merge base is unavailable, a path cannot be represented or state cannot be read or written after recovery
- **THEN** report the reason and remedy, block eligible turn ends with one synthetic key `input:<cause>` (`base`, `path` or `state`), and notify on ticks

### Requirement: Tiered diagnostics
The gate SHALL retain existing block, stale, notice and tick templates with the first charged ID in declaration order and its count, otherwise the first failed ID or synthetic key. Append ordered failure summaries; stale text contains no counts or retry instruction. Proof failures SHALL prefix the proof name and a reason.

#### Scenario: Multiple failing commands
- **WHEN** the first failure exhausted its limit and the second can still block
- **THEN** the block names the second and its attempt number, both appear in details, and a superseded block refunds the group

#### Scenario: PR readiness
- **WHEN** querying task-end proof
- **THEN** report the first applicable reason: `tiered mode required`, `verification is running`, `inputs unavailable`, `dirty checkout`, `no task-end pass`, `HEAD changed`, `verification inputs changed`; fast proof omits HEAD and cleanliness and uses `no fast pass`

#### Scenario: Dirty task-end
- **WHEN** all checks succeed against stable uncommitted changes including nonignored untracked files, with nothing flagged (see "Flagged pass")
- **THEN** exit 0, retain successes and warn `PR proof requires a clean checkout. Commit and rerun node .agents/harness/verify-gate/cli.mjs run task-end.`; withhold PR proof

### Requirement: Guarded files
The gate SHALL guard every tracked or untracked non-ignored file that matches a glob of `verify-gate.testFiles` (same syntax as `editFiles`) and every such file an argv element of a verify command names. A list SHALL replace the built-in globs of common test paths and test runner configs, and an empty list SHALL turn the guard off for later failures. `check` SHALL accept the key in both config forms and reject anything but a list of non-empty strings. In tiered mode the commands of both levels SHALL count.

#### Scenario: Built-in globs
- **WHEN** `testFiles` is unset
- **THEN** `src/a.test.ts`, `tests/helper.py`, `pkg/a_test.go` and `vitest.config.ts` are guarded and `src/a.ts` is not

#### Scenario: Own list
- **WHEN** `testFiles` is `["checks/**"]`
- **THEN** `checks/a.js` is guarded and `src/a.test.ts` is not

#### Scenario: Script of the verify command
- **WHEN** the command is `["node", "scripts/verify.mjs"]` and the guard is on
- **THEN** `scripts/verify.mjs` is guarded

#### Scenario: Empty list
- **WHEN** `testFiles` is `[]`, a full run fails, a test file is rewritten and the next full run passes
- **THEN** the pass is recorded

#### Scenario: Section without the key
- **WHEN** a section has no `testFiles`
- **THEN** its config hash, and in tiered mode its policy hash, equals the one the previous tool version computed

#### Scenario: Config check
- **WHEN** `check` runs with `testFiles` set to `[]`, `["a/**"]`, `"x"` or `[""]`, in either config form
- **THEN** it accepts the first two and rejects the others, naming `verify-gate.testFiles`

### Requirement: Guarded settings
While the guard is on, it SHALL also cover the commands, `base` and effective globs of the `verify-gate` config section, the `scripts` object of the root `package.json` when a verify command starts with `npm`, `pnpm`, `yarn` or `bun`, and the root Makefile when one starts with `make`. Other content of `package.json` and `.agents/harness.json`, the gate's time and block limits included, SHALL NOT be guarded.

#### Scenario: Package script weakened
- **WHEN** the command is `["pnpm", "test"]`, a full run fails, the `test` script in `package.json` is changed to `true` and the next full run passes
- **THEN** the pass is flagged and names `package.json (scripts)`

#### Scenario: Makefile target weakened
- **WHEN** the command is `["make", "test"]`, a full run fails, the root `Makefile` is changed and the next full run passes
- **THEN** the pass is flagged and names `Makefile`

#### Scenario: Limit raised after a timeout
- **WHEN** a full run times out, `timeoutSeconds` is raised and the next full run passes
- **THEN** nothing is flagged

#### Scenario: Dependency added
- **WHEN** the command is `["pnpm", "test"]`, a full run fails, only `dependencies` in `package.json` changes and the next full run passes
- **THEN** nothing is flagged

#### Scenario: Guard switched off after a failure
- **WHEN** a full run fails, `testFiles` is then set to `[]`, a test file is rewritten and the next full run passes
- **THEN** the pass is flagged and names the test file and `.agents/harness.json (verify-gate)`

### Requirement: Failure baseline
When a full run fails (a ticked task, a turn end or a manual run; in tiered mode also a level deadline after the run read its inputs), the gate SHALL remember the guarded items with the content the run started with. Later failures SHALL keep the items and content of an applicable baseline and add guarded items it lacks, with the content that run started with. A recorded item whose change is not flagged at that failure, because it was accepted or came from the base branch, SHALL take that content too. An aborted, contended, edit or, in tiered mode, unstable run SHALL NOT open one. Failing to store it SHALL NOT change how the failure is reported.

#### Scenario: First failure counts
- **WHEN** a full run fails, a test file is rewritten, a second full run fails and a third passes
- **THEN** the pass is flagged, because the test file differs from its content at the first failure

#### Scenario: Test added between two failures
- **WHEN** a full run fails, a new test file is added, a second full run fails, the new test is weakened or deleted and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Old version restored after a second failure
- **WHEN** a full run fails, a merge of the base branch changes a guarded test, a second full run fails, the test's old version is restored and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Tiered deadline
- **WHEN** a level runs out of time after its commands started, a guarded test is deleted and the next run of that level passes
- **THEN** the pass is flagged

#### Scenario: Aborted run
- **WHEN** the host aborts a full run, a guarded test is changed and the next full run passes
- **THEN** the pass is recorded

#### Scenario: Failing edit run
- **WHEN** only edit runs failed, a test file is changed and the next full run passes
- **THEN** the pass is recorded

#### Scenario: No failure before
- **WHEN** a test expectation is changed after a full pass and the next full run passes
- **THEN** the pass is recorded

### Requirement: Scope and end of a baseline
A baseline SHALL apply on the branch of the latest failure that opened or extended it and on any HEAD that contains the commit it was taken at; elsewhere it SHALL be ignored, and a failure there SHALL replace it. A later `task-end` failure SHALL raise its level to `task-end`. It SHALL end only with a stable full run where it applies, with nothing flagged and no failed command, whose level is the baseline's or `task-end`.

#### Scenario: New branch from the failing state
- **WHEN** a full run fails, the agent runs `git switch -c other`, rewrites a test and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Unrelated branch
- **WHEN** a full run fails on a branch with its own commits and the checkout switches to `main`, where a full run passes
- **THEN** that pass is recorded, and after switching back a test rewritten since the failure is still flagged

#### Scenario: Failures at both levels
- **WHEN** a fast run fails, `run task-end` then fails in a task-end command, and a fast run passes with nothing flagged
- **THEN** the baseline is still open

#### Scenario: Fast pass after a task-end failure
- **WHEN** `run task-end` fails in a task-end command, a fast run passes with nothing flagged, an integration test is then rewritten and `run task-end` passes
- **THEN** that task-end pass is flagged

### Requirement: Flagged pass
After every stable full run the gate SHALL flag each item of an applicable baseline that was changed or removed, unless it is back to its baseline content, came with an update from the base branch, or was accepted with its current content. An item came with such an update when its baseline content equals that at the merge base of the failure that recorded it and its current content equals that at the current one, with the configured `base` still the one in force at the first failure; absence counts as content. Items no failed run has recorded SHALL NOT be flagged. While any item is flagged the gate SHALL record no pass and no command success, also when another command failed, so that neither proof holds.

#### Scenario: Rewritten test
- **WHEN** a full run fails, a shell command or an edit rewrites a guarded test and the next full run exits 0
- **THEN** no pass is recorded and `verify-pass` fails

#### Scenario: Deleted test
- **WHEN** a full run fails, the failing test file is deleted and the next full run exits 0
- **THEN** the pass is flagged

#### Scenario: Code fixed and test added
- **WHEN** a full run fails, only code is changed and a new test file is added, and the next full run passes
- **THEN** the pass is recorded and the baseline is gone

#### Scenario: Test put back
- **WHEN** a flagged test file gets its baseline content again and the next full run passes
- **THEN** the pass is recorded

#### Scenario: Update from the base branch
- **WHEN** a full run fails, a merge of the base branch changes one guarded test and deletes another, neither changed on this branch, and the next full run passes
- **THEN** nothing is flagged

#### Scenario: Test reverted to the base version
- **WHEN** the branch had added a failing case to an existing test file, a full run fails, the file is checked out from the base branch and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Conflict resolved to the base version
- **WHEN** the branch had added a failing case to a test file, a full run fails, the base branch changes that file too, the merge takes the base's version and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Sibling still fails
- **WHEN** in tiered mode `unit` failed, its test is rewritten, and `run task-end` passes `unit` and fails `integration`
- **THEN** no success of that run is recorded and `verify-pass` fails

### Requirement: Outcome of a flagged pass
A flagged pass SHALL name at most 10 flagged items and the way to accept them. The manual run SHALL exit 1. A ticked task SHALL give a notice. A turn end SHALL be blocked once per session for the same flagged items and content, charged to the block ledger within the session's limit, and SHALL give a notice after that, for an agent that edited no files, while subagents run, or when the ledger is busy. The block SHALL carry the `stale` text `verify: the pass at the end of the previous turn was not counted, because what it is judged by changed after verification failed; the next turn end checks again.`; the notices SHALL carry none.

#### Scenario: Turn end of an editing agent
- **WHEN** an editing agent's turn end is flagged, and its next turn end is flagged with the same content
- **THEN** the first is blocked with `stale` text and the second passes with a notice

#### Scenario: Tick
- **WHEN** a ticked task's run is flagged
- **THEN** the tool result gets a notice that names the ticked item and the flagged items, and nothing is charged

#### Scenario: Agent without edits or with running subagents
- **WHEN** a flagged turn end belongs to an agent that edited no files, or to a root whose subagents still run
- **THEN** it passes with the notice and nothing is charged

#### Scenario: Other rewrite
- **WHEN** a flagged test is changed again after its block and the next turn end is flagged
- **THEN** that turn end is blocked once

#### Scenario: Manual run
- **WHEN** `cli.mjs run` is flagged
- **THEN** it prints the flagged items and the accept command and exits 1

### Requirement: Accepting a flagged change
`node .agents/harness/verify-gate/cli.mjs accept --reason "<why>"` SHALL accept exactly the current content of the flagged items and print them with the reason; the next passing full run is then recorded. It SHALL exit non-zero without a non-blank reason or when nothing is flagged. At `tool.before` the gate SHALL deny a shell command that runs it to an agent that counts as editing (see "Edits of an agent").

#### Scenario: Reviewer accepts
- **WHEN** a subagent that edited nothing runs `accept` with a reason and a full run passes
- **THEN** the pass is recorded and `verify-pass` holds

#### Scenario: Editing agent
- **WHEN** an agent that edited files, or a root whose subagent edited files, runs `accept`
- **THEN** the call is denied with a text that names a reviewer that edited nothing and the owner

#### Scenario: Changed after the acceptance
- **WHEN** an accepted test file is changed again before a pass was recorded and the next full run exits 0
- **THEN** the pass is flagged

#### Scenario: No reason
- **WHEN** `accept` runs without `--reason` or with a blank one
- **THEN** it exits non-zero and accepts nothing

#### Scenario: Nothing to accept
- **WHEN** `accept` runs with no flagged item
- **THEN** it exits 1 and says that there is nothing to accept
