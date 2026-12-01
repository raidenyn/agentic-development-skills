## ADDED Requirements

### Requirement: Telemetry settings decide sending
The runtime SHALL send a harness event only to the base URL in the `endpoint` key of `.config/agent-harness/telemetry.json` under the user's home folder. A missing file, a file that cannot be read or is not a JSON object, a missing `endpoint`, or an `endpoint` that is not an `http` or `https` URL SHALL mean that no request is made. The address SHALL NOT be read from the repository or from an environment variable.

#### Scenario: No address
- **WHEN** a session starts and the settings file is absent, holds `{}`, or holds text that is not JSON
- **THEN** no request is made and the hook's result equals the result without reporting

#### Scenario: Address with a trailing slash
- **WHEN** the file holds `{"endpoint": "http://127.0.0.1:4318/"}` and a session starts
- **THEN** the request goes to `http://127.0.0.1:4318/v1/logs`

### Requirement: Harness versions event at session start
When a root session starts and the settings give an address, the runtime SHALL post exactly one OTLP/HTTP JSON log record to `<endpoint>/v1/logs`, whether or not any handler is installed. A session start that follows a compaction, and the start of a subagent or child session, SHALL send nothing.

#### Scenario: Claude Code session
- **WHEN** `SessionStart` with source `startup` arrives for session `s1` in a repository with `hook-runtime` 0.5.0 locked
- **THEN** the receiver gets one record with `session.id` `s1`, `agent.host` `claude-code` and `harness.tools` `hook-runtime@0.5.0`

#### Scenario: OpenCode session
- **WHEN** the OpenCode plugin serves the first event of a root session
- **THEN** the receiver gets one record with that session's id and `agent.host` `opencode`, and later events of the session send nothing

#### Scenario: After a compaction
- **WHEN** `session.start` is dispatched with `afterCompact: true`
- **THEN** no request is made

#### Scenario: Child session
- **WHEN** the first event of an OpenCode child session is served
- **THEN** no request is made for the child

#### Scenario: Another worktree
- **WHEN** a Claude Code session start is delegated to the copy of another worktree
- **THEN** one record is sent, built from that worktree

### Requirement: Harness versions record content
The record SHALL have the resource attribute `service.name` = `agent-harness` and the attributes `event.name` = `harness.versions`, `event.version` = 1, `session.id` (the root session, as the host reports it), `agent.id` = `main`, `agent.host` (`claude-code` or `opencode`), `harness.tools` and `harness.config`. `harness.tools` SHALL be the lock's tools as `name@version`, sorted by name, comma separated. `harness.config` SHALL be the first 12 hex digits of the sha256 of `.agents/harness.json`.

#### Scenario: Two tools
- **WHEN** the lock lists `verify-gate` 0.4.0 and `hook-runtime` 0.5.0
- **THEN** `harness.tools` is `hook-runtime@0.5.0,verify-gate@0.4.0`

#### Scenario: Broken lock
- **WHEN** `.agents/harness/lock.json` is not valid JSON and a session starts
- **THEN** the record is sent without `harness.tools`

### Requirement: Harness record omissions
A field whose source cannot be read SHALL be left out and the record SHALL still be sent. The record SHALL carry no command, file name, path or output.

#### Scenario: No harness configuration file
- **WHEN** `.agents/harness.json` does not exist and a session starts
- **THEN** the record is sent without `harness.config`

### Requirement: Skill release on Claude Code
On Claude Code the event SHALL carry `harness.skills` when the installed plugin records give exactly one release version (`major.minor.patch`, optionally with a suffix) for the `agentic-development-skills` plugins that apply to the repository, and SHALL leave it out otherwise. On OpenCode it SHALL leave it out.

#### Scenario: One release
- **WHEN** every applying plugin record has version `0.8.0`
- **THEN** the event carries `harness.skills` `0.8.0`

#### Scenario: Project install
- **WHEN** a plugin has a user record and a record for this repository's folder
- **THEN** the folder's record decides its version, and records for other folders are ignored

#### Scenario: Custom configuration folder
- **WHEN** `CLAUDE_CONFIG_DIR` is set
- **THEN** the records are read from `plugins/installed_plugins.json` under it, else under `.claude` in the home folder

#### Scenario: Mixed releases
- **WHEN** two applying plugins have versions `0.8.0` and `0.7.0`
- **THEN** the event has no `harness.skills`

#### Scenario: Not a release
- **WHEN** the applying records have version `unknown` or a commit hash
- **THEN** the event has no `harness.skills`

### Requirement: Build configuration hash
The runtime SHALL accept the key `hook-runtime.buildFiles`, a non-empty list of non-empty repository-relative paths that stay inside the repository, and `check` SHALL reject any other value, naming the key. When the list is valid and every listed file can be read from inside the repository, the event SHALL carry `build.config`: the first 12 hex digits of the sha256 over `<path>\n<sha256 of the file>\n` for the listed paths, sorted and without duplicates. Otherwise the field SHALL be left out.

#### Scenario: A listed file changes
- **WHEN** one byte of a listed build file changes
- **THEN** the next session sends a different `build.config`

#### Scenario: Order does not matter
- **WHEN** the same paths are listed in another order
- **THEN** `build.config` is unchanged

#### Scenario: Missing file
- **WHEN** a listed file does not exist
- **THEN** the event has no `build.config` and is still sent

#### Scenario: Invalid value
- **WHEN** `buildFiles` is `["../outside"]` and `check` runs
- **THEN** it exits non-zero naming `hook-runtime.buildFiles`

### Requirement: Reporting never fails or blocks a hook
A send SHALL wait at most 1 second and SHALL ignore every failure. It SHALL NOT change a hook's result, add a notice or context, or write to the hook's output. On Claude Code the send SHALL run beside the handlers. On OpenCode no hook SHALL wait for it. A dropped event SHALL NOT be retried or stored.

#### Scenario: Silent receiver
- **WHEN** the receiver accepts the connection and never answers
- **THEN** the hook returns its normal result within 1 second of the send starting, with no notice

#### Scenario: Refused connection
- **WHEN** nothing listens at the address
- **THEN** the hook returns its normal result with no notice

#### Scenario: Error status
- **WHEN** the receiver answers 500
- **THEN** the hook returns its normal result and no second request is made
