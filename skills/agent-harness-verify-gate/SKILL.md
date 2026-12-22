---
name: agent-harness-verify-gate
description: "Use when a repo's verify command should run automatically on agent edits, on ticked tasks and at every turn end, blocking the agent while it fails; when onboarding, configuring, updating or removing the agent harness verify gate; when choosing or speeding up the verify command (VERIFY_TRIGGER, VERIFY_FILE, VERIFY_CHANGED_FILES); or when a verify block, notice or the verify-pass proof needs explaining."
---

# Agent harness verify gate

A handler for the agent harness hook runtime (skill `agent-harness-hook-runtime`). It runs one command, the repo's verify command, when an agent edits a file, when it ticks a task, and at every turn end. A failing turn end blocks the agent until the command passes, at most three times for the same failure. When nothing changed since the last full pass, nothing runs.

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `opencode.json`, `.agents/harness.json` and `.agents/harness/`, and the scripts the `verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, and that command runs on the first edit in scope and at every turn end.

## When to use

- A repo has, or should get, a single command that says whether the work is done, and agents should not end a turn while it fails.
- You are onboarding the gate, choosing its command or making that command fast.
- An agent got a `verify: ...` block or notice and you need to know why, or the gate should be updated or removed.

The hook runtime must be installed first. The gate's `install` refuses without it.

## The one command

`verify-gate.command` in `.agents/harness.json` is an argv list, not a shell string, for example `["node", "scripts/verify.js"]` or `["make", "verify"]`. It runs from the repo root, in its own process group, with these variables:

| Variable               | Value                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------- |
| `VERIFY_TRIGGER`       | `edit`, `task` or `turn-end`                                                        |
| `VERIFY_FILE`          | the edited file, repo-relative; set only for `edit`                                 |
| `VERIFY_BASE`          | `git merge-base HEAD <base>`, else `HEAD`, else empty                               |
| `VERIFY_CHANGED_FILES` | path of a file listing one changed path per line                                    |
| `VERIFY_PHASES_FILE`   | path of an empty file the command may append phase lines to; unset by `cli.mjs run` |

The changed list is the union of three sets: files that differ from `VERIFY_BASE` in the working tree, untracked files that are not ignored, and files whose bytes or stat data changed since the last full pass.

- **Phase lines.** A run started from a hook sets `VERIFY_PHASES_FILE` to a file in the gate's state folder that is empty when the command starts, and reads it back after the command ends, while it still holds the gate lock. Append one JSON object per line: `{"phase": "build" | "test" | "lint" | "typecheck" | "other", "ms": <number>, "ok": <boolean>, "cached"?: <boolean>}`. `ms` must be a finite number of at least 0 and `ok`/`cached` booleans; a line that is not is ignored, an unknown phase counts as `other`, `ms` is rounded and capped at 86,400,000, and at most 32 valid lines are kept in file order. The file changes neither the command's exit code and output nor the gate's result, messages, blocks, pass record or proof; when it cannot be created, the run goes on without the variable. `node .agents/harness/verify-gate/cli.mjs run` does not set it, and unsets an inherited value.

- **Pass and fail.** Exit 0 is a pass; anything else is a failure. A signal, a timeout (`timeoutSeconds`) and a command that cannot start count as failures too.
- **Output.** Output is capped at 1 MiB, and the last 60 lines of a failing run go to the model. On an edit pass the same tail goes to the model as `verify: <command> passed after the edit of <file>: ...`, which is how a command hands it a note. A command that prints nothing on a pass stays silent.
- **Timeout.** On timeout the process group gets SIGTERM, then SIGKILL after 5 s.
- **Leftovers.** Processes the command leaves behind in its group are killed too, so do not start daemons from it.

Run the same command by hand with `node .agents/harness/verify-gate/cli.mjs run`. It is a full run with `VERIFY_TRIGGER=turn-end`. It exits 0 on a pass or when nothing changed since the last full pass, and 1 otherwise, and a pass is recorded like any other full pass.

## Triggers

Every trigger that reaches the gate first compares the working-tree content key (a git tree id from a private index plus a stat digest, both under `<git dir>/agent-harness/verify-gate/`) and the config with the last full pass. If both are unchanged, nothing runs.

- **Edit.** After an edit-kind tool call, the gate runs once per edited file with `VERIFY_TRIGGER=edit` and `VERIFY_FILE`. A failure is added to the tool result as `verify: <command> failed after the edit of <file>: ...`. An edit run never records or clears a pass. When `editFiles` is set, only edited files matching it run; an edit of any other file starts no verify process, returns before the content-key check and is traced as `edit-skipped`. A pass whose output is not blank is added the same way, as `verify: <command> passed after the edit of <file>: ...` with the last 60 lines. Task and turn-end passes add nothing, whatever they print.
- **Ticked task.** A tick is a checkbox in a file matching `taskFiles` changing from unticked to ticked: `- [ ]` to `- [x]`, with `*` or `+` as the bullet and `x` or `X` in the box. The gate catches ticks made by edits and by shell commands alike. The search for task files skips `.git` and `node_modules`.
  - At each shell or edit `tool.before`, it counts the boxes per item text.
  - At the matching `tool.after`, it compares the counts, so moved and reordered items do not matter.
  - Adding an item that is already ticked is not a tick.
  - A tick starts a full run with `VERIFY_TRIGGER=task`. A failure is added to the tool result as `verify: a task was ticked while verification fails. Ticked: ...`.
  - A tick seen by two overlapping calls, such as a subagent's edit during a long root shell call, is reported once.
- **Turn end.** Every turn end runs a full run with `VERIFY_TRIGGER=turn-end`: the root agent's and each subagent's.
  - **Failure.** A failure returns a block: `verify: <command> failed (attempt n of m). Fix the failure before ending the turn: ...`. The agent continues and fixes it.
  - **The background notice.** When the root agent's turn ends while its subagents still run, a failure is only a notice: `verify: <command> fails while <n> subagent(s) still run; verification runs again at the next turn end.` A subagent may still be changing the tree, so it does not block and is not counted. Both hosts start a new root turn when a subagent finishes, and that turn's end verifies again.
  - **OpenCode one-shot.** `opencode run --standalone` does not get turn-end checks or blocks: the process exits when the session goes idle and kills the detached check. Use the long-lived server (`opencode serve` or the TUI), or run `node .agents/harness/verify-gate/cli.mjs run` afterwards.
  - **The read-only notice.** An agent that edited no files is never blocked; a failure is only the notice `verify: <command> fails, but this agent edited no files, so this turn end is not blocked. <output>`.
    - An agent edited when it made an edit tool call on a repo file, or a shell call that changed `git status` or the size or times of the listed files. A subagent counts its own edits; the root agent counts its whole session, including its subagents.
    - The notice is not counted against `maxBlocks` and carries no stale text.
    - For a root agent whose subagents still run, the background notice takes precedence over this one.
    - On Claude Code, a root agent's notice is a `systemMessage`, which the user sees and the model does not, as for the background notice.
    - A shell call that never reached `tool.after` (interrupted or denied) is settled at the agent's turn end. It counts as an edit only when the worktree changed since it started.
  - **The limit.** At most `maxBlocks` blocks (3 at most) are given per failure and per session. The count is shared by the root agent and its subagents. A failure is identified by the exact argv, the exit status and the output tail, with paths, times, durations and hex ids normalized. A different failure gets its own count. The count is kept per session in `<git common dir>/agent-harness/verify-gate/`, so it carries over when the agent moves into another worktree of the same repository.
  - **The backstop.** No session gets more than 10 turn-end blocks in total.
  - **After a limit.** Each later turn end passes with `verify: still failing after <n> blocks; continuing. Run node .agents/harness/verify-gate/cli.mjs run by hand.` and the tail. `<n>` is the limit that was reached: `maxBlocks` for one failure, or 10 at the backstop.
  - **Where notices go.** On Claude Code, a notice at the root `Stop` is a `systemMessage`, which the user sees and the model does not. On OpenCode it is a message that does not resume the agent.
  - **The stale notice.** On OpenCode, a superseded failing turn-end result is shown with the fixed `stale` text (`verify: the check at the end of the previous turn failed and was not counted; the next turn end checks again. ...`) as a message that does not resume the agent, and it is not counted. It is shown only when no later turn end is queued; that turn end reports instead.
- **Full-run pass.** A pass of a task or turn-end run records `pass.json`, but only if the content key is the same before and after the run. A failed full run deletes it.
- **Contention.** A run that finds another run holding the gate lock waits for it until its own deadline, and then usually finds nothing changed. Only if the deadline passes does it report `verify: verification already running; nothing was checked.`.
- **Gate failures.** If the gate itself fails, for example with no command set or at a hook deadline, the host call goes ahead and the model is told `hook verify-gate failed on <event>: <reason>. Run node .agents/harness/verify-gate/cli.mjs run by hand.`.

## Limits

- **A→B→A during a run.** Equal keys before and after a run cannot show that the content changed and changed back while the command ran. The guarantee is that the content at the start of the run equals the content at its end.
- **The stat digest is conservative.** It covers size, mode, inode, mtime and ctime of every file, so an edit that a clean filter hides (LF to CRLF) or that restores the mtime is still seen. The cost: a `touch`, `chmod`, checkout or rebase that rewrites identical bytes forces a rerun. It never causes a wrong pass.
- **Ignore build output.** Untracked files that are not ignored are part of the content key. Build output, caches and logs that the command writes make every run look like a change and slow down each key. Put them in `.gitignore`.
- **Synchronous handlers.** Every handler runs in a worker, so one that loops synchronously cannot freeze the host. At the deadline the worker is terminated, and the process groups the runtime started for it are killed: the verify command and its git calls. A process a handler starts on its own is not tracked.
- **Subagents on OpenCode.** A blocked subagent's pre-fix result can reach the parent before the fix, because OpenCode hands the parent every round of a subagent's work. The parent may act once on the failing result. It is then handed the fixed result, and its own turn end verifies the final tree. On Claude Code, the parent gets the result after the fix.
- **Identical labels.** Swapping which of two items with the same text is ticked leaves the counts unchanged, and is not detected as a tick.
- **Loose objects.** The private index writes loose git objects for untracked files. `git gc` prunes them.
- **Failure identity.** A changed tail is a new failure. The count is per session and is not reset by a pass, and the 10-block backstop bounds it. This differs from the old turn-end hook this gate replaced, whose limit was "node and step, 3 in a row"; a follow-up proposes parallel commands keyed on the failing command.
- **Manual runs.** A killed `verify-gate run` is not reaped, and a manual run that takes over a dead hook's lock does not reap that hook's recorded groups.
- **Signals.** A signal that arrives before a charged result is delivered can drop the result without refunding its charge. The charge counts toward the limit, and the next turn end checks again.
- **Pid reuse.** A dead hook's recorded group could, within 24 h, belong to an unrelated process of the same user.
- **Concurrent writers.** Another agent writing during a read-only agent's shell call marks the read-only agent too.
- **Background writes.** A background process started by a shell call and writing after the call returns is not seen.
- **Other tools.** Writes by a tool that is neither the edit nor the shell kind are not seen.
- **No call id.** A shell event without a call id marks the agent.
- **Ignored files.** Writes to ignored files (`node_modules` after `pnpm install`) are not seen.
- **Same-byte rewrites.** A command that rewrites an already-modified file with the same bytes marks the agent.
- **Failed edits.** A failed edit call that reports a repo path marks the agent.
- **Unfinished calls.** An unfinished call is compared at the turn end, so writes until then mark the agent. One never settled (a subagent that died, or a file pruned after an hour) is not seen.
- **Upgrade.** An agent that edited before this version was installed counts as read-only until its next edit.

## Telemetry

Each hook-started run that ran the verify command can send one `harness.verify_run` record to the receiver in `~/.config/agent-harness/telemetry.json`; see the Telemetry section of the hook runtime skill for the settings file. A machine with no usable `endpoint` sends nothing.
For host wiring, onboarding a repository and what each harness metric means, see the `agent-harness-telemetry` skill.

- **Which runs send.** Each `edit`, `task` and `turn-end` run that started the command sends one record. A run skipped by the no-change shortcut, a contended run, a run started with `cli.mjs run`, the `verify-pass` proof and every run on a machine without a receiver send nothing.
- **The fields.** `trigger` (`edit`, `task`, `turn-end`), `status` (`passed`, `failed`), `exit_kind` (`exit`, `timeout`, `signal`, `aborted`, `spawn-error`; `aborted` is not sent through a host today: a hook-deadline overrun arrives as `timeout`), `duration_ms` (the command's wall time only: the lock wait, the content key and the changed list are excluded), `time_source` (`host`, `receipt` or `receipt-late`, from the runtime's `hostCreatedAt` and `receivedAt`), and `phases` when the command wrote valid phase lines, as `<phase>:<ms>:<ok>[:<cached>]` entries joined by `,`, with `1` or `0` for the flags. No command, file name or output is sent.
- **Block fields.** On a failing turn end, `block_n` is the number of the block charged for this failure. It marks a charged block, not a delivered one: a later refund, such as a newer turn starting first or the block becoming a notice, is invisible in the record. `block_limit` is the per-failure limit or the session cap that stopped a block. Neither is set when the block counter was busy, when the root turn end had running subagents, when the agent edited no files (the read-only notice), on a pass, on an aborted run, or on another trigger.

## Making it fast

The no-change shortcut covers turns that changed nothing. Every other trigger that reaches the gate runs the command, so its speed is the command's job.

1. **Limit edits to what the command checks.** Set `editFiles` to the globs the edit command covers, for example `["**/*.ts"]`. An edit of another file then starts no verify process (the hook itself still starts).
2. **Use the test runner's related-test support first.** Examples: `vitest related --run <files>`, `jest --findRelatedTests <files>`, or the Go packages that contain the changed files.
   - Feed it `VERIFY_FILE` on `edit`. Checking one file (lint, type check, its related tests) is usually enough there, because the next full run covers the rest.
   - Only when the full suite is too slow for every turn end, feed it the paths in `VERIFY_CHANGED_FILES` on `task` and `turn-end` too, and keep the full suite in CI.
3. **Build a mapping by hand only where the stack has no such support.** For example, map source folders to test folders in the verify script, and fall back to the full suite for any path it does not know.
4. **Keep the full checks for `task` and `turn-end`**, and keep `timeoutSeconds` above the slowest honest run.

A small repo-owned script that branches on `VERIFY_TRIGGER` is the usual shape:

```sh
#!/bin/sh
set -e
case "$VERIFY_TRIGGER" in
  edit)
    [ -f "$VERIFY_FILE" ] || exit 0
    before=$(git hash-object "$VERIFY_FILE")
    status=0
    out=$(npx eslint --fix "$VERIFY_FILE" 2>&1 && npx vitest related --run "$VERIFY_FILE" 2>&1) || status=$?
    [ "$status" -eq 0 ] || printf '%s\n' "$out"
    [ "$before" = "$(git hash-object "$VERIFY_FILE")" ] || echo "eslint --fix rewrote $VERIFY_FILE; re-read it before editing it again."
    exit "$status"
    ;;
  *) npx eslint . && npx vitest run ;;
esac
```

The `edit` branch is silent on a clean pass and prints the note after a rewrite. It prints the output on a failure, and both when errors remain after a rewrite. It exits early when the edit deleted the file. Whatever an edit pass prints reaches the model, so keep passing checks quiet there.

## Config keys

The section is `verify-gate` in `.agents/harness.json`. `check` rejects unknown keys.

| Key              | Default                                | Meaning                                                                                                     |
| ---------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `command`        | none, required (`install` writes `[]`) | the verify argv, a non-empty list of strings                                                                |
| `base`           | `"origin/main"`                        | the ref `VERIFY_BASE` is taken from                                                                         |
| `taskFiles`      | `["openspec/changes/*/tasks.md"]`      | globs of the task files; `*` matches within one path segment, `**` across segments, `?` one character       |
| `editFiles`      | unset (every edit runs)                | globs of the files the `edit` run checks, same syntax as `taskFiles`; ticks in other files are still caught |
| `timeoutSeconds` | `900`                                  | the command's timeout                                                                                       |
| `maxBlocks`      | `3`                                    | blocks per failure and session, from 1 to 3                                                                 |

The `tool.after` and `turn.end` deadline is `timeoutSeconds` plus 10 s. That value is read when the handler loads, so restart OpenCode after you change it.

On Claude Code the hook timeout is 1800 s and the runtime keeps 7 s of it, so keep `timeoutSeconds` at or below about 1780.

A change to the section's effective settings counts as a change, so the next trigger that reaches the gate runs the command. The gate compares settings after filling in defaults, so writing out a key with its default value, or removing a key that held its default, changes nothing and reruns nothing.

## `verify-pass`

The gate registers the proof `verify-pass`. Another handler calls `context.proof("verify-pass")`, for example before it allows a commit or a pull request. The proof waits up to 2 s for the gate lock and compares the current content key and config with `pass.json`.

- It returns null when they match.
- Otherwise it returns one of: `verify-pass: no full pass yet`, `verify-pass: the content changed since the last pass`, `verify-pass: the verify-gate config changed since the last pass`, or `verify-pass: verification is running`.

## Onboard

1. **Install the hook runtime first**, by its skill's Onboard.
2. **Install the gate.** From the installed skill folder, run `node <skill>/assets/verify-gate/cli.mjs install --repo <repo>`. It copies the tool to `.agents/harness/verify-gate/`, writes its lock entry and adds `"verify-gate": {"command": []}`. It does not touch the host configs. Install also creates `~/.config/agent-harness/telemetry.json`, without an address, when it is missing; see the Telemetry section of the hook runtime skill.
3. **Set the config.** These values need judgement:
   - **`command`.** Find what the repo already uses to say the work is done: its CI steps, `AGENTS.md`, the `Makefile` or the `package.json` scripts. Prefer a repo-owned script that branches on `VERIFY_TRIGGER`, and make it fast as described above. Check that it prints nothing on a passing edit, unless it means to hand the model a note.
   - **`base`.** The default branch's remote ref.
   - **`taskFiles`.** Where the repo keeps its checkbox task lists.
   - **`editFiles`.** Optional speed-up: the globs of the files the edit command checks, so other edits start no verify process.
   - **`timeoutSeconds`.** Above the slowest honest full run.
4. **Ignore build output.** Make sure everything the command and the build write is in `.gitignore`.
5. **Run it once by hand.** Run `node .agents/harness/verify-gate/cli.mjs run`. It must pass on a clean tree, and its pass seeds the no-change shortcut.
6. **CI.** Add `node .agents/harness/verify-gate/cli.mjs check` to CI, next to the runtime's `check`. It fails until `command` is set, and on lock or config errors. Name the verify command and `.agents/harness/` in one line of `AGENTS.md`.
7. **Commit** `.agents/`.
8. **Verify live.** Start a new session on each host the repo uses, then:
   - make one edit, of a file in `editFiles` when it is set, that breaks the command and check that the failure arrives after the tool call;
   - let one turn end and check that it is blocked;
   - fix the edit, and check that the next turn end passes and that a turn end with no change runs nothing.
   - For timings, set `AGENT_HARNESS_TRACE=1`: `<git dir>/agent-harness/hook-runtime/trace.jsonl` records `no-change`, `ran`, `contended` or `edit-skipped` per event.

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/verify-gate/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. Restore the file with `git checkout -- .agents/harness/<tool>/<file>`, or delete the tool folder and its lock entry and install again. There is no override flag.
   - `install` refuses when a different version is installed, so use `update` for that.
2. **Review** the diff of `.agents/`. Since 0.2.2, output of a passing edit run reaches the model, so a command that printed a progress line now sends it there. Check that it prints nothing on a passing edit, unless it means to hand the model a note.
3. **Check.** Run `node .agents/harness/verify-gate/cli.mjs check`.
4. **Restart OpenCode sessions**, which load handlers once per process.

In the skill's own source repo, `assets/verify-gate/` is generated from TypeScript under `modules/verify-gate/src/verify-gate/`; edit the source, never the assets. When you change it, bump `version` in `modules/verify-gate/src/verify-gate/tool.json` by hand and rebuild. Nothing enforces the bump yet.

## Remove

1. Delete `.agents/harness/verify-gate/`, the `verify-gate` entry in `.agents/harness/lock.json` and the `verify-gate` key in `.agents/harness.json`.
2. Delete its `check` step from CI and its line in `AGENTS.md`.
3. Optionally, delete `<git dir>/agent-harness/verify-gate/`.

The host configs belong to the hook runtime. Remove them with that skill if no handler is left.

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `opencode.json`, `.agents/harness.json` and `.agents/harness/`, and the scripts the `verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, and that command runs on the first edit in scope and at every turn end.
