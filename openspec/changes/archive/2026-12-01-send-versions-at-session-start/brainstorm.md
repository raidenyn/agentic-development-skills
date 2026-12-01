## Design Summary

Task: [#104](https://github.com/raidenyn/agentic-development-skills/issues/104), first task of the accepted
[telemetry RFC](../../design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md),
milestone "Versions on sessions". The change was fast-forwarded: the decisions below marked *call* are the
author's, made inside the task's "Open choices" and not yet approved by a person.

Reconciliation with `main` at `39c119c` (the task's first start step): no dependencies, no conditions.
Every starting point exists. The assumption "a repository lists its build files under a key in
`.agents/harness.json`" holds trivially, because no such key exists yet. Facts filled in:

- `session.start` reaches handlers through `main()` → `dispatchEvent` in `src/hook-runtime/claude.mts` and
  through `sessionStart` in `src/hook-runtime/lib/opencode-dispatch.mts`. OpenCode also dispatches it for
  child sessions and again after a compaction.
- Install goes through `installTool` (verify gate, hooked rules) and `installHookRuntime` (runtime), both in
  `src/shared/lib/install.mts`, so creating the settings file there covers all three tools and changes all
  three of them.
- `~/.claude/plugins/installed_plugins.json` is `{version: 2, plugins: {"<name>@<marketplace>": [{scope,
  projectPath?, version, ...}]}}`; the marketplace is `agentic-development-skills`.

The design: a shared library reads the settings file, creates it and posts one OTLP/HTTP JSON log record.
The hook runtime builds the `harness.versions` fields and sends them once per root-session start on both
hosts. A send never changes a hook result.

## Alternatives Considered

### Alternative A: Each host entry starts the send
- **Approach**: `claude.mts` and the OpenCode `sessionStart` call one `reportSessionStart` function. Claude
  runs it beside the dispatch and awaits both before it exits; OpenCode does not await it.
- **Pros**: each host gets the latency behaviour it needs; `runtime.dispatch` and its many tests are
  untouched; a worktree delegation sends exactly once, from the copy that handles the event.
- **Cons**: two call sites.
- **Why chosen**: see Agreed Approach.

### Alternative B: `runtime.dispatch` sends on `session.start`
- **Approach**: one call inside `createRuntime`.
- **Pros**: one call site.
- **Cons**: OpenCode would hold the first model request for up to 1 s; every runtime test would reach for the
  user's settings file; dispatch gains a network side effect.
- **Why not chosen**: worse latency on OpenCode and a wider blast radius for the same result.

### Alternative C: A built-in handler tool that sends
- **Approach**: ship a handler that subscribes to `session.start` and sends from a worker.
- **Pros**: no change to the host entries.
- **Cons**: a fourth tool to install, version and lock; the runtime alone would report nothing, against the
  acceptance criterion; the send would share the handler deadline and failure notices.
- **Why not chosen**: the criterion is "a repository with the runtime installed", and a failed send must not
  print a notice.

## Agreed Approach

Alternative A (*call*). It is the smallest change that meets "reporting never fails or blocks a hook, and adds
at most 1 second", and it leaves the handler interface alone.

## Key Decisions

All are *calls* inside the task's open choices, except where the RFC settles them.

1. **Shared code**: `src/shared/lib/telemetry.mts` (settings file, record, post), listed for all three tools,
   because `install.mts` creates the file and the verify gate will send next. The `harness.versions` fields
   are built in `src/hook-runtime/lib/versions.mts`.
2. **Build files key**: `hook-runtime.buildFiles`, a list of repo-relative paths. It stays inside the rule
   "one top-level key per tool". `check` rejects an invalid value.
3. **Compaction**: no second event. The receiver keeps one set of versions per session. A resumed session
   sends again, because a session starts.
4. **Subagents**: only the root session (`agent.id` `main`) sends.
5. **Skill release on Claude Code**: the one version shared by the installed `*@agentic-development-skills`
   plugins that apply to the repository (a project or local install for this folder replaces the user install
   of the same plugin). Different versions mean unknown, so the field is absent. `CLAUDE_CONFIG_DIR` is
   honoured.
6. **Timeout**: the post is aborted after 900 ms, so the hook returns within the 1 s the RFC allows.
7. **Settings file creation**: `{}` written with an exclusive create, after a successful install or update
   (a repeat install too). A failure to create it is reported and does not fail the install.
8. **Tool versions**: minor bumps: `hook-runtime` 0.5.0, `verify-gate` 0.4.0, `hooked-rules` 0.5.0. The
   `hooked-rules` CLI test pins its version literal, so those literals move with the bump.
9. **Test isolation**: a test preload gives every test process a temporary `HOME`, so no test touches the
   developer's settings file or reaches a real receiver, whether run by `pnpm` or by the verify gate.

## Open Questions

None block implementation. Two points are worth a reviewer's eye: decision 5 (mixed versions report nothing)
and decision 2 (this repository sets no `buildFiles` in this change).
