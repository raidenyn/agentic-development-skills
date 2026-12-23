# Hooked rules setup

Installs, updates and removes the `hooked-rules` tool: the ready-made generic rules `push-verified`, `search-first` and
`harness-read-only`. It is a plug-in of the rule engine: it has no
settings section and writes no host config. The `agent-harness-hooked-rules` skill describes what it does; read it when one
of its rules, stops or denials meets you.

## Onboard

1. **Install the rule engine first**, by [rule-engine](rule-engine.md). The tool's `install`, `update` and
   `check` refuse without it.
2. **Install.** From this skill's folder, run `node <skill>/assets/hooked-rules/cli.mjs install --repo <repo>`.
   It copies the tool to `.agents/harness/hooked-rules/` and writes its lock entry.
3. **Enable** what the repository wants in the `rule-engine` section of `.agents/harness.json`:

   ```json
   "rule-engine": {"rules": ["push-verified", "search-first"]}
   ```

4. **Write the pointer block** with `node .agents/harness/rule-engine/cli.mjs pointers`, and commit it.
5. **CI.** Add `node .agents/harness/hooked-rules/cli.mjs check` next to the engine's checks.
6. **Verify live** after a restart of the host.

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/hooked-rules/cli.mjs update --repo <repo>`.
   It replaces a copy whose files all match its lock, and refuses on an edited, missing or extra file,
   naming it. `install` refuses when a different version is installed, so use `update` for that.
   A repository with `hooked-rules` 0.18 or older follows
   [migrate-hooked-rules](migrate-hooked-rules.md) instead.
2. **Check.** Run `node .agents/harness/hooked-rules/cli.mjs check` and
   `node .agents/harness/rule-engine/cli.mjs check`.
3. **Restart the host**: OpenCode loads the handler and its plug-ins once per process.

## Remove

1. Delete `.agents/harness/hooked-rules/` and the `hooked-rules` entry in `.agents/harness/lock.json`.
2. Take its rules out of the `rule-engine` section, and run
   `node .agents/harness/rule-engine/cli.mjs pointers`.
3. Delete its `check` step from CI and any local call of its CLI.
