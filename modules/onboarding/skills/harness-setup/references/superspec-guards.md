# Superspec guards setup

Installs, updates and removes the `superspec-guards` tool: the reminder that blocks a turn end before finalize, the reminder that a
test changed without its OpenSpec scenario, the writable-child guard and the rules `superspec-finalize` and
`superspec-scenario`. It is a plug-in of the rule engine: it has no
settings section and writes no host config. The `agent-harness-superspec-guards` skill describes what it does; read it when one
of its rules, stops or denials meets you.

## Onboard

1. **Install the rule engine first**, by [rule-engine](rule-engine.md). The tool's `install`, `update` and
   `check` refuse without it.
2. **Install.** From this skill's folder, run `node <skill>/assets/superspec-guards/cli.mjs install --repo <repo>`.
   It copies the tool to `.agents/harness/superspec-guards/` and writes its lock entry.
3. **Enable** what the repository wants in the `rule-engine` section of `.agents/harness.json`:

   ```json
   "rule-engine": {"rules": ["superspec-finalize", "superspec-scenario"], "stops": ["superspec-finalize-pending", "superspec-scenario-unchanged"]}
   ```

4. **Write the pointer block** with `node .agents/harness/rule-engine/cli.mjs pointers`, and commit it.
5. **CI.** Add `node .agents/harness/superspec-guards/cli.mjs check` next to the engine's checks.
6. **Verify live** after a restart of the host.

Switch `superspec-finalize-pending` on only in a Superspec repository; elsewhere it would block turns with
no finalize artifact to run. `superspec-scenario-unchanged` needs `openspec/specs/` and tests that name its
scenarios; without such tests it says nothing. The writable-child guard is on once the tool is installed.

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/superspec-guards/cli.mjs update --repo <repo>`.
   It replaces a copy whose files all match its lock, and refuses on an edited, missing or extra file,
   naming it. `install` refuses when a different version is installed, so use `update` for that.
2. **Check.** Run `node .agents/harness/superspec-guards/cli.mjs check` and
   `node .agents/harness/rule-engine/cli.mjs check`.
3. **Restart the host**: OpenCode loads the handler and its plug-ins once per process.

## Remove

1. Delete `.agents/harness/superspec-guards/` and the `superspec-guards` entry in `.agents/harness/lock.json`.
2. Take its rules, `superspec-finalize-pending` and `superspec-scenario-unchanged` out of the `rule-engine` section, and run
   `node .agents/harness/rule-engine/cli.mjs pointers`.
3. Delete its `check` step from CI and any local call of its CLI.
