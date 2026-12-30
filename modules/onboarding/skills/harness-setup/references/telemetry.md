# Harness telemetry setup

Turns the harness events on for a machine and installs the tools that emit them. The
`agent-harness-telemetry` skill holds the host wiring, the receiver's fields, the checks that records
arrive and the metric definitions; its `references/events.md` lists every event and attribute. This
reference only gives the order a repository's setup follows.

## Onboard

Do these in order; each install step is in the named reference, not repeated here.

1. **Install the hook runtime** by [hook-runtime](hook-runtime.md). It copies the runtime, wires the three hosts
   and creates `~/.config/agent-harness/telemetry.json` holding `{}`.
2. **Optionally install the verify gate** by [verify-gate](verify-gate.md), when agents should be blocked
   while the verify command fails, and the **rule engine** by [rule-engine](rule-engine.md) when the
   repository should deliver rules.
3. **Optionally install the commits checker and the instruction-file check** by [commits](commits.md) and
   [instruction-files](instruction-files.md). Neither sends a harness event of its own.
4. **Check the settings file's `endpoint` on each machine** that should send, adding it if the file still
   holds `{}`. This is the step that turns sending on; the file itself was created in step 1. The
   `agent-harness-telemetry` skill says what the file must hold.
5. **Optionally list `hook-runtime.buildFiles`** in `.agents/harness.json`, as the
   `agent-harness-hook-runtime` skill describes, so `build.config` identifies the build.
6. **Optionally report verify phases** from the verify command, as the `agent-harness-verify-gate` skill's
   Telemetry section and the `agent-harness-telemetry` skill's `references/events.md` describe, so
   `harness.verify_run` carries `phases`.
7. **Start a new session on each host**, then confirm that its versions arrive with
   `agent-stats check --repo <owner/name>` and `agent-stats report --repo <owner/name> --section versions`;
   the `agent-harness-telemetry` skill's "Check it works" section says what each shows.
