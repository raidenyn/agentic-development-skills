## ADDED Requirements

### Requirement: Host timeout check
`hook-runtime` `check` SHALL exit non-zero, naming the event, the found and the expected timeout and the fix `node .agents/harness/hook-runtime/cli.mjs update`, when the runtime's entry in `.claude/settings.json` for a mapped Claude Code event is missing or has a timeout other than the mapped value. A repo without `.claude/settings.json` SHALL pass this check, because a target repo may keep that file out of version control and CI must not fail on it. A `.claude/settings.json` that does not parse SHALL fail it.

#### Scenario: Old PreToolUse timeout
- **WHEN** `.claude/settings.json` has the runtime's `PreToolUse` entry with `"timeout": 10` and `check` runs
- **THEN** it exits non-zero naming `PreToolUse`, 10, 30 and the update command

#### Scenario: No Claude Code settings
- **WHEN** the repo has no `.claude/settings.json` and every copied file matches the lock
- **THEN** `check` exits 0

## MODIFIED Requirements

### Requirement: Check
`check`, run from the copied folder, SHALL exit non-zero when any copied file is missing, extra or differs from the lock, when the tool's config section has an unknown key, lacks a required value or has an invalid value, for `verify-gate` when `hook-runtime` is not installed, or for `hook-runtime` when a host timeout check fails (Requirement: Host timeout check). Otherwise it SHALL exit 0. Each target repo's CI SHALL run `check` for every installed tool.

#### Scenario: Differing file
- **WHEN** one byte of `.agents/harness/verify-gate/handler.mjs` changes
- **THEN** `check` exits non-zero naming that file

### Requirement: Host config merge
`hook-runtime` `install` and `update` SHALL add the runtime's entries to `.claude/settings.json` (one hook entry without a `matcher` per mapped Claude Code event, running the `claude.mjs` command) and to `opencode.json` (the plugin folder in `plugins`). When the runtime's own entry exists with a different timeout, they SHALL set it to the mapped value in place. They SHALL create either file if absent, preserve every foreign key and entry unchanged and in order, and never add a duplicate entry. They SHALL refuse to rewrite a file they cannot parse as plain JSON, printing the entry to add by hand.

#### Scenario: Foreign entries kept
- **WHEN** `.claude/settings.json` already has a `PreToolUse` hook of another tool and an `enabledPlugins` key
- **THEN** after install both are unchanged and the runtime's entry is added once

#### Scenario: Entries and timeouts
- **WHEN** `hook-runtime` `install` runs in a repo without `.claude/settings.json`
- **THEN** each of the eight mapped events has one entry without a `matcher`, with a timeout of 1800 seconds for `PostToolUse`, `PostToolUseFailure`, `Stop` and `SubagentStop`, 30 seconds for `PreToolUse` and 10 seconds for the others

#### Scenario: Update corrects an old timeout
- **WHEN** `hook-runtime` `update` runs where the runtime's `PreToolUse` entry has `"timeout": 10` and another tool's `PreToolUse` entry has `"timeout": 5`
- **THEN** the runtime's entry has `"timeout": 30`, keeps its position, and the other tool's entry is unchanged

#### Scenario: Install twice keeps one entry
- **WHEN** `hook-runtime` `install` runs twice
- **THEN** each host config contains the runtime's entry exactly once
