# Verify gate setup

Installs, updates and removes the `verify-gate` tool: the harness handler that runs the repository's
checks while an agent works. It has two forms: `gates`, with a fast level for each logical step and a
broader one before a pull request, or one `command` for edits, ticked tasks and turn ends. The `agent-harness-verify-gate`
skill describes the variables, the triggers, the limits, the config keys and the blocks an
agent meets; read it to choose or speed up the command.

## Onboard

1. **Install the hook runtime first**, by [hook-runtime](hook-runtime.md). The gate's `install` refuses
   without it.
2. **Install the gate.** From this skill's folder, run
   `node <skill>/assets/verify-gate/cli.mjs install --repo <repo>`. It copies the tool to
   `.agents/harness/verify-gate/`, writes its lock entry and adds `"verify-gate": {"command": []}`. It does
   not touch the host configs.
3. **Set the config.** For a new setup, prefer [two levels](#two-levels), which replace the `command`
   key. Keep an existing single-command install as it is unless the user asks for two levels: an update
   never converts it. These values of the single-command form need judgement; the
   `agent-harness-verify-gate` skill has each key's meaning:
   - **`command`.** Find what the repo already uses to say the work is done: its CI steps, `AGENTS.md`,
     the `Makefile` or the `package.json` scripts. Prefer a repo-owned script that branches on
     `VERIFY_TRIGGER` and keeps a passing edit quiet.
   - **`base`.** The default branch's remote ref.
   - **`taskFiles`.** Where the repo keeps its checkbox task lists.
   - **`editFiles`.** Optional speed-up: the globs of the files the edit command checks, so other edits
     start no verify process.
   - **`timeoutSeconds`.** Above the slowest honest full run.
   - **`testFiles`.** A pass after the tests were changed while verification failed does not count until it
     is accepted. Compare the built-in globs, which the `agent-harness-verify-gate` skill lists, with where
     the repository keeps its tests and test runner configs, and set `testFiles` when they do not fit: the
     list replaces the built-in one. Add the files behind a wrapper script, a nested `package.json` or
     another task runner. This applies to both forms.
4. **Ignore build output.** Make sure everything the command and the build write is in `.gitignore`.
5. **Run it once by hand.** Run `node .agents/harness/verify-gate/cli.mjs run`. It must pass on a clean
   tree, and its pass seeds the no-change shortcut.
6. **CI.** Add `node .agents/harness/verify-gate/cli.mjs check` to CI, next to the runtime's `check`. It
   fails until `command` or `gates` is set, and on lock or config errors. Name the verify command and
   `.agents/harness/` in one line of `AGENTS.md`.
7. **Commit** `.agents/`.
8. **Verify live.** Start a new session on each host the repo uses, then:
   - make one edit, of a file in `editFiles` when it is set, that breaks the command and check that the
     failure arrives after the tool call;
   - let one turn end and check that it is blocked;
   - fix the edit, and check that the next turn end passes and that a turn end with no change runs
     nothing.
   - For timings, set `AGENT_HARNESS_TRACE=1`: `<git dir>/agent-harness/hook-runtime/trace.jsonl` records
     `no-change`, `ran`, `contended` or `edit-skipped` per event.
   - With two levels an edit starts no check, so break a file, tick a task or end the turn, and look for
     the failure there.

## Two levels

| Level      | When it runs                                             | Aim          | Default limit |
| ---------- | -------------------------------------------------------- | ------------ | ------------- |
| `turn-end` | after each logical step, on a ticked task, at a turn end | 5–10 seconds | 10 seconds    |
| `task-end` | by hand before a pull request, a draft included          | 2–3 minutes  | 180 seconds   |

`task-end` includes the `turn-end` commands and reuses their current passes.

1. **Choose the commands.** Start from the target's CI steps. Put what fits the fast aim in `turn-end`,
   the broader checks in `task-end`, and leave exhaustive ones to CI. Replace the `command` key with:

   ```json
   {
     "verify-gate": {
       "base": "origin/main",
       "gates": {
         "turn-end": {
           "timeoutSeconds": 10,
           "commands": [
             { "id": "lint", "command": ["node", "scripts/lint-pending.mjs"] },
             { "id": "unit", "command": ["node", "scripts/test-related.mjs"] }
           ]
         },
         "task-end": {
           "timeoutSeconds": 180,
           "commands": [
             { "id": "build", "command": ["pnpm", "build"] },
             { "id": "types", "command": ["pnpm", "typecheck"] },
             { "id": "integration", "command": ["pnpm", "test:integration"], "dependsOn": ["build"] }
           ]
         }
       }
     }
   }
   ```

   Commands run at the same time. Name an order with `dependsOn`, also between two commands that write
   the same files.

2. **Keep every command reusable.** The gate skips a command whose last pass still holds, so:
   - it only reads tracked files: a check that rewrites them makes the run unstable;
   - it checks the same scope whatever `VERIFY_TRIGGER` says; give a broader check its own `id`;
   - everything it writes is ignored by git. The gate does not see ignored files, so a consumer of build
     output runs its own incremental build.
3. **Check only what changed.** `VERIFY_PENDING_FILES` names a file that lists, one path per line, what
   changed since that command last passed. `VERIFY_CHANGED_FILES` lists the whole branch. For tests:
   - use the runner's related-test selection first, such as `vitest related --run <paths>` or
     `jest --findRelatedTests <paths>`; otherwise write a small script in the repository that follows a
     reverse dependency graph from the pending paths, changed tests included;
   - run a shared test again for each new input, even if it passed for an earlier one;
   - run the command's full scope when the variable is unset or its file cannot be read, and for a deleted
     file, an unknown dependency, or a changed lockfile, shared setting or test helper;
   - an existing empty list means nothing changed: a related-test command may pass at once.
4. **Add the wrapper.** Write an executable `verify` at the repository root and commit it:

```sh
#!/bin/sh
CDPATH= cd -- "$(dirname -- "$0")" || exit 1
exec node .agents/harness/verify-gate/cli.mjs run "$@"
```

If the repository already has a `verify` path, leave it alone. Use it only when it forwards both
levels and the exit status; otherwise name `node .agents/harness/verify-gate/cli.mjs run` in
`AGENTS.md` instead.

5. **Tell the agent.** In `AGENTS.md`: run `./verify` after each logical step, because a host sees only
   ticks and turn ends, and `./verify task-end` before every pull request. Give the shell call for
   `task-end` a timeout of at least 200 seconds with the default limit, or 20 seconds above your own.
6. **Measure.** Time each level cold, after a one-file change and unchanged, and a broad run: switch to a
   new branch, which leaves `VERIFY_PENDING_FILES` unset. A run that reaches its limit has failed.
   Move a check that is too slow for a broad fast run to `task-end`, and one too slow for `task-end` to
   CI. When a broad fast run still times out, `./verify task-end` recovers: its passes count for
   `turn-end` too.
7. **Require it before a pull request**, by [the pre-PR rule](#pre-pr-rule).

To migrate a single-command install, replace `command`, `editFiles` and `timeoutSeconds` with `gates`,
then follow the steps above. Old passes are not reused. Roll back by restoring the old section and removing
the pre-PR rule, before you downgrade the tool. After either change run
`node .agents/harness/hook-runtime/cli.mjs check`, update the runtime if it reports stale settings, and
restart the hosts.

## Pre-PR rule

`verify-task-end-pass` holds after a `task-end` pass on a clean checkout, until HEAD, the content, the
base or the config changes. Only for a repository with `gates` and the `rule-engine` tool, write this as
`.agents/hooked-rules/repo-pr-verified.md`:

```markdown
---
pointer: "Verify the committed head before creating a PR"
gates: ["^\\s*gh\\s+pr\\s+create(?:\\s|$)"]
requires: ["verify-task-end-pass"]
---

Run node .agents/harness/verify-gate/cli.mjs run task-end on a clean checkout and confirm the remote head and target before opening a PR.
```

Then run `node .agents/harness/rule-engine/cli.mjs pointers` and its `check`. The rule covers a direct
`gh pr create`, drafts included. It does not see aliases, wrapper scripts, options before `pr`, or a pull
request made through an API or another tool, and it knows only the local checkout. So put this in
`AGENTS.md`, for every way to open a pull request, a draft or one from a fork included:

1. Commit, then run `./verify task-end` on the clean checkout.
2. Push that commit explicitly: `git push <remote> HEAD:<branch>`.
3. Check that `git ls-remote <remote> refs/heads/<branch>` prints the commit of `git rev-parse HEAD`; for a
   fork, `<remote>` is the fork.
4. Check that the pull request's target is the configured `base`. If the head or the target differs, check
   out the right commit or correct `base`, and verify again.

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/verify-gate/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and
     rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. There is no override flag.
   - `install` refuses when a different version is installed, so use `update` for that.
2. **Review** the diff of `.agents/`. Since 0.2.2, output of a passing edit run reaches the model, so a
   command that printed a progress line now sends it there. Check that it prints nothing on a passing
   edit, unless it means to hand the model a note.
3. **Guarded tests.** Since 0.10.0 a pass after a rewritten test does not count until it is accepted.
   Check `testFiles` as in step 3 of Onboard; an empty list, `[]`, turns this off. Remove the key before a
   downgrade, because an older `check` rejects it.
4. **Check.** Run `node .agents/harness/verify-gate/cli.mjs check`.
5. **Restart OpenCode sessions**, which load handlers once per process.

## Remove

1. Delete `.agents/harness/verify-gate/`, the `verify-gate` entry in `.agents/harness/lock.json` and the
   `verify-gate` key in `.agents/harness.json`. Delete the `verify` wrapper and the pre-PR rule too, if
   this setup added them, and refresh the rule pointers.
2. Delete its `check` step from CI and its lines in `AGENTS.md`.
3. Optionally, delete `<git dir>/agent-harness/verify-gate/`.

The host configs belong to the hook runtime. Remove them with [hook-runtime](hook-runtime.md) if no
handler is left.
