## Context

The hook runtime (`src/hook-runtime/`) turns host hook calls into six events and runs handlers; it sends
nothing today. All three tools install through `src/shared/lib/install.mts`. The tools use Node built-ins
only and run on Node 24.0.0. The RFC freezes the settings file and leaves the event field names provisional.
See `brainstorm.md` for the reconciliation with the code and the alternatives.

## Goals / Non-Goals

**Goals:**

- One `harness.versions` record per root-session start, on both hosts.
- A machine with no receiver address behaves as today.
- A send never fails, blocks or annotates a hook, and adds at most 1 second.
- Sending code the verify gate can call next.

**Non-Goals:**

- `harness.skills` on OpenCode (#105), `harness.verify_run`, receiver changes.
- Retry, queue or local event file.
- Setting `buildFiles` in this repository.

## Decisions

### D1. Two modules, split by who reuses them

`src/shared/lib/telemetry.mts` owns what every tool needs: the settings file (path, create, read), the OTLP
record and the post. It is listed in `src/build.json` for all three tools because `install.mts` imports it.
`src/hook-runtime/lib/versions.mts` owns the `harness.versions` fields and `reportSessionStart`;
`lib/claude-release.mts` reads the Claude Code plugin records and is where #105 adds the OpenCode source.

Alternative: separate settings and send modules, so tools that only install do not carry the post code.
Rejected: it saves a few lines in `hooked-rules` and costs a second shared file.

### D2. Host call sites

`reportSessionStart` never rejects, and does nothing unless the agent is `main` and the start does not follow
a compaction.

- Claude Code: `dispatchEvent` starts it before the handlers load and awaits it in a `finally`, because
  `claude.mjs` exits the process after writing its output. It runs beside the dispatch, so it adds time only
  when the receiver is slower than the handlers. A delegation to another worktree returns before this point,
  so only the delegated copy sends.
- OpenCode: `sessionStart` calls it without awaiting, after the dispatch has confirmed the session still
  belongs to this instance. The plugin process lives on, so the first model request is not held.

Alternative: send inside `runtime.dispatch` (rejected, see brainstorm).

### D3. Transport

`fetch` with `AbortSignal.timeout(900)`, `POST <endpoint>/v1/logs`, `content-type: application/json`,
`redirect: 'error'`. The status and body are ignored; every error is swallowed. 900 ms leaves room inside the
RFC's 1 second for the hook to return. Proxy handling is the host's: Claude Code hooks run on Node, whose
`fetch` ignores proxy variables unless told otherwise; the OpenCode plugin runs inside OpenCode on Bun, whose
`fetch` honours `HTTP_PROXY` and `HTTPS_PROXY`. The skill says to list the receiver in `NO_PROXY` there.

Record shape:

```json
{"resourceLogs": [{
  "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "agent-harness"}}]},
  "scopeLogs": [{"scope": {"name": "agent-harness"}, "logRecords": [{
    "timeUnixNano": "<ms>000000",
    "body": {"stringValue": "harness.versions"},
    "attributes": [
      {"key": "event.name", "value": {"stringValue": "harness.versions"}},
      {"key": "event.version", "value": {"intValue": "1"}}
    ]}]}]}]}
```

All other attributes are `stringValue`. An unknown field is left out, never sent empty.

### D4. Settings file

Path: `<home>/.config/agent-harness/telemetry.json`, exactly as the frozen contract says; `XDG_CONFIG_HOME` is
not read. `<home>` is `$HOME` outside Windows when it is set and not empty, else
`os.homedir()`. Creation catches every error, so an install that already copied its files never fails here. An address counts only when it is a
string that parses as an `http:` or `https:` URL and carries no username or password; trailing slashes are
dropped. Without that check the normalization would drop the credentials and post unauthenticated, so the
address is refused instead. Creation uses flag `wx` with `{}\n`, so an existing file or link is never touched.

### D5. Field sources

| Field | Source | Absent when |
|---|---|---|
| `harness.tools` | `.agents/harness/lock.json`, `name@version`, sorted by name, joined with `,` | the lock is unreadable or lists no tool |
| `harness.config` | sha256 of the bytes of `.agents/harness.json`, first 12 hex digits | the file is unreadable |
| `harness.skills` | Claude Code `installed_plugins.json` under `$CLAUDE_CONFIG_DIR` or `<home>/.claude` | OpenCode; no matching plugin; versions differ or are not releases |
| `build.config` | see D6 | no valid list, or a listed file cannot be read |

Plugin selection: keys ending `@agentic-development-skills`. For each key, the entries with `projectPath`
equal to the repo root win; otherwise the entries without a `projectPath` apply. All selected versions must be
one value shaped like a release, `^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$`, at most 64 characters: only the
published marketplace carries release versions, and an install from another source may record `unknown` or a
commit hash. The marketplace name is a constant, and a test
compares it with `.claude-plugin/marketplace.json`. A plugin disabled in settings still counts: the records do
not say, and the skill set releases together.

### D6. `build.config`

`hook-runtime.buildFiles` is a non-empty list of non-empty relative paths that stay inside the repository. The
value is the first 12 hex digits of the sha256 over `"<path>\n<sha256 of the file>\n"` for each listed path,
sorted and without duplicates. A path that escapes the repository, a link that resolves outside it, or an
unreadable file leaves the field out: a hash over a partial list would compare unlike builds.

### D7. Test isolation

`tests/support/isolate-home.mts` sets `HOME` to a fresh temporary folder and clears `CLAUDE_CONFIG_DIR`.
`node --test` runs `--import` in each test-file process, so every file gets its own folder, and its children
and workers inherit it. Without it the existing session-start tests would send to a developer's receiver and
install tests would write into their home.

Tests run from `package.json` and from `scripts/affected.mts` (the verify gate), and both must load it:

- Unit tests: `unit-preload.mts` imports it, so no command needs a new argument, and a change to it already
  reruns every unit test through the preload's imports.
- Integration tests: `--import ./tests/support/isolate-home.mts` in `test:integration`, in the integration
  half of `test:tools` and in the integration command of `scripts/affected.mts`. A change to the file also
  selects every integration test there.

The preload keeps package manager caches where they were: when unset, `XDG_CACHE_HOME` and `XDG_DATA_HOME`
point at `.cache` and `.local/share` under the original home. Otherwise the `pnpm dlx` test would download
Claude Code on every run.

## Risks / Trade-offs

- [A receiver that never answers adds up to 900 ms to a Claude Code session start] → the RFC accepts 1 s.
- [An OpenCode process that exits right after the first event can drop the post] → events may be lost by
  design; a session outlives the post in normal use.
- [A `SessionStart` hook with `resume` sends a second record for one session] → the receiver keeps one set of
  versions per session.
- [Mixed plugin versions report no skill release] → visible as a missing value, not a wrong one.
- [A repository on an older runtime rejects the `buildFiles` key in `check`] → the key ships with 0.5.0.
- [Install now writes outside the repository] → one file, never overwritten, stated in the spec and skill.

## Migration Plan

Nothing to migrate. After merge, `update` creates the settings file; sending starts when a machine's file gets
an `endpoint`. Removing the address stops it. Rollback: revert and run `update` from the previous release.

## Open Questions

None.
