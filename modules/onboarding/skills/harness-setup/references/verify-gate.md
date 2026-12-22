# Verify gate setup

Installs, updates and removes the `verify-gate` tool: the harness handler that runs the repository's
verify command on an agent's edits, on a ticked task and at every turn end. The `agent-harness-verify-gate`
skill describes that command's variables, the triggers, the limits, the config keys and the blocks an
agent meets; read it to choose or speed up the command.

## Onboard

1. **Install the hook runtime first**, by [hook-runtime](hook-runtime.md). The gate's `install` refuses
   without it.
2. **Install the gate.** From this skill's folder, run
   `node <skill>/assets/verify-gate/cli.mjs install --repo <repo>`. It copies the tool to
   `.agents/harness/verify-gate/`, writes its lock entry and adds `"verify-gate": {"command": []}`. It does
   not touch the host configs.
3. **Set the config.** These values need judgement; the `agent-harness-verify-gate` skill has each key's
   meaning:
   - **`command`.** Find what the repo already uses to say the work is done: its CI steps, `AGENTS.md`,
     the `Makefile` or the `package.json` scripts. Prefer a repo-owned script that branches on
     `VERIFY_TRIGGER` and keeps a passing edit quiet.
   - **`base`.** The default branch's remote ref.
   - **`taskFiles`.** Where the repo keeps its checkbox task lists.
   - **`editFiles`.** Optional speed-up: the globs of the files the edit command checks, so other edits
     start no verify process.
   - **`timeoutSeconds`.** Above the slowest honest full run.
4. **Ignore build output.** Make sure everything the command and the build write is in `.gitignore`.
5. **Run it once by hand.** Run `node .agents/harness/verify-gate/cli.mjs run`. It must pass on a clean
   tree, and its pass seeds the no-change shortcut.
6. **CI.** Add `node .agents/harness/verify-gate/cli.mjs check` to CI, next to the runtime's `check`. It
   fails until `command` is set, and on lock or config errors. Name the verify command and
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

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/verify-gate/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and
     rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. There is no override flag.
   - `install` refuses when a different version is installed, so use `update` for that.
2. **Review** the diff of `.agents/`. Since 0.2.2, output of a passing edit run reaches the model, so a
   command that printed a progress line now sends it there. Check that it prints nothing on a passing
   edit, unless it means to hand the model a note.
3. **Check.** Run `node .agents/harness/verify-gate/cli.mjs check`.
4. **Restart OpenCode sessions**, which load handlers once per process.

## Remove

1. Delete `.agents/harness/verify-gate/`, the `verify-gate` entry in `.agents/harness/lock.json` and the
   `verify-gate` key in `.agents/harness.json`.
2. Delete its `check` step from CI and its line in `AGENTS.md`.
3. Optionally, delete `<git dir>/agent-harness/verify-gate/`.

The host configs belong to the hook runtime. Remove them with [hook-runtime](hook-runtime.md) if no
handler is left.
