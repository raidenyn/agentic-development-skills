## ADDED Requirements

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

## MODIFIED Requirements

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

### Requirement: Stale text of a failing turn end
Every failing turn-end result of the gate (a block, a limit notice or a busy-ledger notice) SHALL carry `stale` set to `verify: the check at the end of the previous turn failed and was not counted; the next turn end checks again. <command> failed: <body>`. That text SHALL contain no attempt count and no instruction to fix anything. The background notice, given while subagents still run, the "edited no files" notice, and a passing, skipped or contended turn end SHALL carry no `stale`.

#### Scenario: A failing turn end carries stale text
- **WHEN** a turn end fails and is blocked
- **THEN** the result's `stale` is exactly the fixed text with the command and the failure body

#### Scenario: A passing turn end carries none
- **WHEN** a turn end passes
- **THEN** the result has no `stale`

#### Scenario: The background notice carries none
- **WHEN** a root turn end fails while a subagent still runs
- **THEN** the background notice has no `stale`

#### Scenario: The edited-no-files notice carries none
- **WHEN** a turn end fails for an agent that does not edit
- **THEN** the "edited no files" notice has no `stale`

### Requirement: Block ledger shared across worktrees
The session's `blocks.json` ledger SHALL be kept in `<git common dir>/agent-harness/verify-gate/sessions/<host>-<session>/`, so every worktree of one repository charges the same ledger for a session. All other gate state, the `edited` markers included, SHALL stay under the checkout's own git dir.

#### Scenario: Limit follows a move between worktrees
- **WHEN** a session was blocked twice by one failure in one worktree, then edits in another linked worktree of the same repository and hits the same failure there, with `maxBlocks` 2
- **THEN** the turn end in the second worktree passes with the limit notice instead of a block

#### Scenario: Main checkout path unchanged
- **WHEN** the gate runs in a main checkout
- **THEN** the ledger is at the same path as before, `<git dir>/agent-harness/verify-gate/sessions/<host>-<session>/blocks.json`
