## MODIFIED Requirements

### Requirement: Vendored layout
`install` SHALL copy a tool into `.agents/harness/<tool>/` and record, in `.agents/harness/lock.json` under the tool's name, the tool version from its `tool.json` and the sha256 of each copied file. Settings SHALL live in `.agents/harness.json`, one top-level key per tool that has settings; a tool without settings has no key and adds none. A tool SHALL ignore other tools' keys and SHALL reject an unknown key in its own section, naming it.

#### Scenario: Fresh install of the hook runtime
- **WHEN** `hook-runtime` `install` runs in a git repo with no `.agents/harness/`
- **THEN** the tool folder, its lock entry, its config section and both host configs exist, and `check` passes

#### Scenario: Fresh install of the verify gate
- **WHEN** `verify-gate` `install` runs after `hook-runtime`
- **THEN** the tool folder, its lock entry and a `{"command": []}` section exist, and `check` fails with "set verify-gate.command" until the command is set

#### Scenario: Refusal changes nothing
- **WHEN** `install` or `update` refuses (an edited copy, a JSONC host config, an invalid `.agents/harness.json`)
- **THEN** no file in the repo has changed

#### Scenario: Unknown own key
- **WHEN** `.agents/harness.json` has `"verify-gate": {"command": ["true"], "colour": 1}` and a key `"other-tool": {"x": 1}`
- **THEN** `verify-gate` `check` fails naming `colour`, and says nothing about `other-tool`

### Requirement: Check
`check`, run from the copied folder, SHALL exit non-zero when any copied file is missing, extra or differs from the lock, when the tool's config section has an unknown key, lacks a required value or has an invalid value, for `verify-gate` when `hook-runtime` is not installed, for `hooked-rules`, `conductor-guards` and `superspec-guards` when `rule-engine` is missing or older than they need, or for `hook-runtime` when a host timeout check fails (Requirement: Host timeout check). Otherwise it SHALL exit 0. Each target repo's CI SHALL run `check` for every installed tool.

#### Scenario: Differing file
- **WHEN** one byte of `.agents/harness/verify-gate/handler.mjs` changes
- **THEN** `check` exits non-zero naming that file
