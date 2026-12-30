## ADDED Requirements

### Requirement: Codex trust message
When `hook-runtime` `install` or `update` adds or changes an entry in `.codex/hooks.json`, it SHALL say that Codex skips new and changed hooks until they are trusted in `/hooks`. When it changes no entry there, it SHALL NOT say so.

#### Scenario: First install
- **WHEN** `install` creates `.codex/hooks.json`
- **THEN** the output names `.codex/hooks.json` and `/hooks`

#### Scenario: Update that changes only scripts
- **WHEN** `update` replaces the tool files and every Codex entry is already right
- **THEN** `.codex/hooks.json` is byte for byte unchanged and the output has no trust message

## MODIFIED Requirements

### Requirement: Host config merge
`hook-runtime` `install` and `update` SHALL add the runtime's entries to `.claude/settings.json` (one hook entry without a `matcher` per mapped Claude Code event, running the `claude.mjs` command), to `.codex/hooks.json` (one hook entry without a `matcher` per mapped Codex event, running the `codex.mjs` command) and to `opencode.json` (the plugin folder in `plugins`). They SHALL create each file if absent, preserve every foreign key and entry unchanged and in order, and never add a duplicate entry.

#### Scenario: Foreign entries kept
- **WHEN** `.claude/settings.json` already has a `PreToolUse` hook of another tool and an `enabledPlugins` key
- **THEN** after install both are unchanged and the runtime's entry is added once

#### Scenario: Entries and timeouts
- **WHEN** `hook-runtime` `install` runs in a repo without `.claude/settings.json`
- **THEN** each of the eight mapped events has one entry without a `matcher`, with a timeout of 1800 seconds for `PostToolUse`, `PostToolUseFailure`, `Stop` and `SubagentStop`, 30 seconds for `PreToolUse` and 10 seconds for the others

#### Scenario: Install twice keeps one entry
- **WHEN** `hook-runtime` `install` runs twice
- **THEN** each host config contains the runtime's entry exactly once

#### Scenario: Codex entries and timeouts
- **WHEN** `hook-runtime` `install` runs in a repo without `.codex/hooks.json`
- **THEN** each of the seven mapped Codex events has one entry without a `matcher`, with a timeout of 1800 seconds for `PostToolUse`, `Stop` and `SubagentStop`, 30 seconds for `PreToolUse` and 10 seconds for the others

#### Scenario: Foreign Codex entries keep their position
- **WHEN** `.codex/hooks.json` already has a `Stop` entry of another tool
- **THEN** after install that entry is unchanged and first, and the runtime's entry follows it

### Requirement: Host timeout check
`hook-runtime` `check` SHALL exit non-zero, naming the event, the found and the expected timeout and the fix `node .agents/harness/hook-runtime/cli.mjs update`, when the runtime's entry in `.claude/settings.json` for a mapped Claude Code event, or in `.codex/hooks.json` for a mapped Codex event, is missing or has a timeout other than the mapped value.

#### Scenario: Old PreToolUse timeout
- **WHEN** `.claude/settings.json` has the runtime's `PreToolUse` entry with `"timeout": 10` and `check` runs
- **THEN** it exits non-zero naming `PreToolUse`, 10, 30 and the update command

#### Scenario: Changed Codex timeout
- **WHEN** `.codex/hooks.json` has the runtime's `Stop` entry with `"timeout": 60` and `check` runs
- **THEN** it exits non-zero naming `.codex/hooks.json`, `Stop`, 60, 1800 and the update command

### Requirement: Host timeout check: missing or unparsable settings
A repo without `.claude/settings.json` or without `.codex/hooks.json` SHALL pass this check for that file, because a target repo may keep it out of version control and CI must not fail on it. Either file SHALL fail the check when it does not parse.

#### Scenario: No Claude Code settings
- **WHEN** the repo has no `.claude/settings.json` and every copied file matches the lock
- **THEN** `check` exits 0

#### Scenario: No Codex hook file
- **WHEN** the repo has no `.codex/hooks.json`, the Claude Code entries are right and every copied file matches the lock
- **THEN** `check` exits 0

### Requirement: Onboard and Update sections with the untrusted-checkout warning
The `harness-setup` skill's references for `hook-runtime` and `verify-gate` SHALL each have an Onboard section (run `install`, set the config values that need judgement, add `check` to CI, verify live), an Update section (run `update`, review the diff, run `check`) and a Remove section. `harness-setup`'s `SKILL.md` and each of the two day-to-day skills SHALL carry the warning to read a checkout's hook config (`.claude/settings.json`, `.codex/hooks.json`, `opencode.json`, `.agents/harness.json`, `.agents/harness/`) and the scripts that `verify-gate.command` runs before starting an agent in an untrusted clone.

#### Scenario: Warning present
- **WHEN** the `SKILL.md` of `harness-setup`, `agent-harness-hook-runtime` or `agent-harness-verify-gate` is read
- **THEN** it contains the untrusted-checkout warning

#### Scenario: Sections in the setup references
- **WHEN** `harness-setup`'s `references/hook-runtime.md` and `references/verify-gate.md` are read
- **THEN** each has the Onboard, Update and Remove sections, and neither day-to-day `SKILL.md` has any of them
