# Conductor guards setup

Installs, updates and removes the `conductor-guards` tool: the conductor stop, the foreground check, the `head-review` proof and command, and
the rules `conductor-run` and `head-review-ready`. It is a plug-in of the rule engine: it has no
settings section and writes no host config. The `agent-harness-conductor-guards` skill describes what it does; read it when one
of its rules, stops or denials meets you.

## Onboard

1. **Install the rule engine first**, by [rule-engine](rule-engine.md). The tool's `install`, `update` and
   `check` refuse without it.
2. **Install.** From this skill's folder, run `node <skill>/assets/conductor-guards/cli.mjs install --repo <repo>`.
   It copies the tool to `.agents/harness/conductor-guards/` and writes its lock entry.
3. **Enable** what the repository wants in the `rule-engine` section of `.agents/harness.json`:

   ```json
   "rule-engine": {"rules": ["conductor-run", "head-review-ready"], "stops": ["conductor-phase-open"]}
   ```

4. **Write the pointer block** with `node .agents/harness/rule-engine/cli.mjs pointers`, and commit it.
5. **CI.** Add `node .agents/harness/conductor-guards/cli.mjs check` next to the engine's checks.
6. **Verify live** after a restart of the host.

Switch `conductor-phase-open` on only where `task-run` runs: only that skill writes the mark the stop
reads. To check a pull request's head review in CI, add the workflow that the
`agent-harness-conductor-guards` skill documents.

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/conductor-guards/cli.mjs update --repo <repo>`.
   It replaces a copy whose files all match its lock, and refuses on an edited, missing or extra file,
   naming it. `install` refuses when a different version is installed, so use `update` for that.
2. **Check.** Run `node .agents/harness/conductor-guards/cli.mjs check` and
   `node .agents/harness/rule-engine/cli.mjs check`.
3. **Restart the host**: OpenCode loads the handler and its plug-ins once per process.

## Remove

1. Delete `.agents/harness/conductor-guards/` and the `conductor-guards` entry in `.agents/harness/lock.json`.
2. Take its rules and `conductor-phase-open` out of the `rule-engine` section, and run
   `node .agents/harness/rule-engine/cli.mjs pointers`.
3. Delete its `check` step from CI and any local call of its CLI.
4. Delete the head-review workflow, and the `head-review` required status check if the repository has it.
