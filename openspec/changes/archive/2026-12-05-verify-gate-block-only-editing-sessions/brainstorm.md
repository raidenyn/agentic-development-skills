## Design Summary

Issue #149: the verify gate blocks every turn end whose full run fails, including the turn end of an
agent that changed nothing. A read-only re-reviewer subagent in #108's run was blocked four times on
Biome errors in files another task was still writing, and a root session with no edits (a `claude -p`
reviewer) gets the same block. The fix: the turn-end block applies only to an agent that edited files
in this worktree. An agent with no edits still runs the check. When the check fails, the agent gets
a notice instead of a block, the way the root gets one while its subagents still run.

What counts as an edit, per agent (the `(session, agent)` state folder the hook runtime already
gives the handler, `<git dir>/agent-harness/verify-gate/sessions/<host>-<session>/<agent>/`):

- an edit-kind `tool.after` that reports at least one repo file (`event.files` non-empty), whether or
  not the file is in `editFiles`;
- a shell `tool.after` whose call changed the worktree: the gate records a cheap worktree fingerprint
  at the shell call's `tool.before` and compares it at `tool.after`. The fingerprint is a hash of
  HEAD (`git rev-parse -q --verify HEAD`), `git status --porcelain=v1 -z --untracked-files=all` (from the real index, `GIT_OPTIONAL_LOCKS=0`)
  plus the `lstat` size, mtime and ctime of every path it lists. A failed or timed-out fingerprint
  counts as an edit, so an error never takes a block away.

The first edit writes a marker file `edited` in the agent's state folder. From then on that agent
records no fingerprints, so after its first edit a shell call costs nothing extra.

Who the turn end checks:

- **A subagent**: its own marker.
- **The root agent**: any marker in the session folder, its own or any subagent's. The root
  orchestrates the subagents and answers for their edits. That is today's behaviour for a root whose
  implementer subagents edited.

Without a marker, a failed turn-end run returns a notice and charges no block:
`verify: <command> fails, but this agent edited no files, so this turn end is not blocked. <body>`.
Like the background notice, the read-only notice carries no `stale` text and adds no `block_n` or
`block_limit` to the `harness.verify_run` record. The run itself does not change: it still writes or
deletes the pass record.

## Alternatives Considered

### Alternative A: Count only edit-kind tool calls
- **Approach**: Mark an agent as editing only on edit-kind `tool.after` with files. Shell calls never
  count.
- **Pros**: No extra git call. Simple.
- **Cons**: An agent that writes only through the shell (`sed -i`, `cat > file`, code generators,
  `pnpm run build`) would never be blocked, which reopens exactly what the gate exists to catch.
- **Why not chosen**: Under bypass-permissions, shell writes are common, and missing them would weaken
  the gate for real editing sessions.

### Alternative B: Treat every shell call as an edit
- **Approach**: Mark on any edit tool call and on any shell call.
- **Pros**: No extra git call. Never misses a write.
- **Cons**: Reviewers run shell commands (`git diff`, `cat`, `node --test`), so the read-only
  reviewer of #149 would still be blocked.
- **Why not chosen**: It does not fix the reported case.

### Alternative C: Classify shell commands by their text
- **Approach**: Keep an allowlist of read-only commands (`git diff`, `cat`, `rg` and so on) and count
  every other shell call as an edit.
- **Pros**: No git call.
- **Cons**: The allowlist is fragile: pipes, redirections, `node -e`, and test runners that write
  caches. It needs constant upkeep and is wrong in both directions.
- **Why not chosen**: A measured change of the worktree is more reliable than a guess from the
  command text.

## Agreed Approach

Mark edits from edit-kind calls, and from shell calls through a fingerprint taken before and after
the call. Block at turn end only for a marked agent; for the root, for a marked session. This is the
only option that fixes the reported case without letting shell-only writers through. Its cost, two
`git status` calls per shell call, is paid only until the agent's first edit, and it fails closed: an
error counts as an edit.

Known limit, kept and documented: when another agent writes the worktree during a read-only agent's
shell call, the fingerprint changes and the read-only agent is marked as editing. It is then blocked,
as it is today. This errs toward today's behaviour, never toward a missed block.

## Key Decisions

- "Edit" is tracked per agent, in the agent's state folder of this worktree. The root's check covers
  the whole session; a subagent's covers only itself.
- An edit outside `editFiles` still counts as an edit: `editFiles` decides which edit runs happen, not
  who answers for the tree.
- The read-only notice has the same weight as the background notice: no charge, no `stale` text, no
  block fields in the run record.
- The background notice keeps priority over the read-only one: a root with running subagents gets the
  background notice whatever its marker says.
- A ticked task needs a file change, so the edit detection above already covers it. No separate rule.
- The `edited` marker is never cleared during a session. A resumed session with the same id keeps it.
- The scenario the issue asks for, "Read-only session is not blocked", is added to
  `verify-gate-triggers`. The requirement "Every turn end runs the gate" and its scenario "Subagent
  turn end" are modified to say "an agent that edited".
- `verify-gate`'s `tool.json` version is bumped and `pnpm run harness:update` refreshes the installed
  copy. `skills/agent-harness-verify-gate/SKILL.md` describes the new notice.
- `verify-run-events` is unchanged in behaviour: "carries `block_n` only when a block was charged"
  already covers the read-only case. The scenario is added to its list for clarity.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — verify-gate-triggers is modified; verify-run-events only gets a listed case
- No breaking spec change: holds — no requirement removed or renamed; editing sessions keep today's blocks, and only read-only agents get a notice instead
- No migration: holds — new marker files only; no config key, no data or install migration
- Small work (8 or fewer checkboxes): holds — about 6: fingerprint, marker, turn-end branch, tests, docs, version bump and harness update
- No sensitive area: holds — no security, money or data loss; no policy Ask or Stop row: no new dependency, and the harness event contract gets no change, because the record fields stay as they are
Re-check: holds
Batched review: 2 rounds, clean
Owner-requested review (Fable): 3 rounds, clean

## Decided without you

- Edit detection for shell calls uses a `git status` and `lstat` fingerprint around each call, taken
  until the agent's first edit, and counts a fingerprint error as an edit (open design choice; policy:
  Decide).
- The root's turn end counts its subagents' edits; a subagent counts only its own (open design choice;
  policy: Decide).
- An edit outside `editFiles` counts as an edit (open design choice; policy: Decide).
- Review mode: batch (criteria).
- Re-check: holds
- Batched review: 2 rounds, clean
- Reviewer for batched review: separate child on claude-opus-5-5 (no run mark, no owner instruction; default)
- Batched review round 1 (fixed): H1 parallel-writer case overclaimed → proposal, spec scenario and design now name #148; L1 helper name; L2 non-shell/edit writers as limit; L3 missing before-file scenario; L6 install-time limit in SKILL.md. Accepted as is: L4 tool.before latency (fails closed), L5 two turn-end requirements.
- Batched review round 2 low findings (fixed): named tests for the two new scenarios, harness:update before the Task 3 full run, before-image written before the fingerprint, a shell event without a call id listed as a limit.
- Reviewer: fable (Claude Code alias `--model fable`, session effort low) for all reviews (owner instruction: "Review with Fable. Max 5 times.")
- Owner-requested review (Fable): 3 rounds, clean (cap 5, owner)
- Fable round 1 (fixed): H1 a shell merge/reset/checkout on a clean tree was not seen → HEAD added to the fingerprint, with a scenario and tests. Lows fixed: the stale-text requirement modified; run-events wording; leftover `.fp` handling; version bump and harness:update moved into Task 2 with `.agents/harness` in each commit; limits aligned; delivery wording; installed-hook tests mark directly; ledger-across-worktrees scenario modified; ignored-file writes listed as a limit.
- Fable round 2 (fixed): H1 a call denied by another hook left a `.fp` and blocked a read-only agent → leftovers are settled at the agent's own turn end by comparing with a fresh fingerprint, with the "Denied shell call does not mark" scenario. Lows fixed: tasks/plan alignment, plan drift, Task 3 file list, two fail-closed limits.
- Fable round 3 low findings (fixed): unsettled and late-settled `.fp` listed as limits; `blocks()?.charges` null-safe in the plan test; tasks 1.1/1.2 test placement; proposal lists all requirements.
- Reviewer: opus (Claude Code alias `--model opus`, session effort low) for all reviews (owner instruction: "Use Opus for review")
- Apply: tool.json bump and harness:update moved from Task 2 into Task 1 (the repo verify gate needed the installed edits module); one bump in total (assumption contradicted by the code; policy: Decide).
- Apply task reviews (opus): tasks 1-4 each clean in one round (3, 4, 2 and 2 low findings).
- Apply, whole-branch review (opus): round 1 0 critical, 0 high, 3 low; one fix wave (root skips fingerprints once its session edited, `.fp` version check, docs and test lows); round 2 clean.
- Unrelated failing checks: timing tests `hooked-rules/delivery.test.mts` ("gate pattern has no backtracking blow-up") and `verify-gate/telemetry.test.mts` failed under load and passed alone (policy: unrelated failing check, report in PR).
- Head review (opus, owner instruction): round 1 on 189479f, 0 critical, 0 high, 0 low; clean.

## Open Questions

None blocking. #148, which denies a second writable subagent, removes the usual trigger. This change
still covers root reviewers such as `claude -p`.
