## ADDED Requirements

### Requirement: Stop entries
A rule's `stops` entries SHALL each name a known stop predicate that the `hooked-rules` config section switches on. An unknown predicate, or one not switched on, SHALL make that rule an error naming the predicate; for one not switched on, the error SHALL show the config that switches it on. A rule that lists only `stops` SHALL be valid and SHALL be delivered only through the stop reminder.

#### Scenario: Stop not switched on
- **WHEN** a rule has `stops: ["superspec-finalize-pending"]` and the config section is `{}`
- **THEN** that rule is an error naming `"hooked-rules": {"stops": ["superspec-finalize-pending"]}`

#### Scenario: Stop-only rule
- **WHEN** the predicate is switched on and a rule lists only `stops: ["superspec-finalize-pending"]`
- **THEN** the rule loads, appears in the pointer block, and is never delivered at a skill or a command

### Requirement: OpenSpec 2 skill names
A `skills` entry that starts with `opsx:` SHALL make the rule an error saying OpenSpec 2 removed the `/opsx:*` commands. For an `opsx:` name OpenSpec 1.x had, the error SHALL also name the OpenSpec 2 skill to list instead, per the "Upgrade to 2.0" table: `sync` → `openspec-sync-specs`, `propose`, `explore` and `onboard` → `openspec-<x>`, every other → `openspec-<x>-change`.

#### Scenario: Old apply name
- **WHEN** a rule lists `skills: ["openspec-apply-change", "opsx:apply"]`
- **THEN** that rule is an error saying OpenSpec 2 removed `/opsx:*` and to list `openspec-apply-change` instead

#### Scenario: Old sync name
- **WHEN** a rule lists `skills: ["opsx:sync"]`
- **THEN** the error names `openspec-sync-specs`

### Requirement: State locations
The session file and its lock SHALL live in the Git-common session directory, `<git common dir>/agent-harness/hooked-rules/sessions/<host>-<session>/`, found from the event root's checkout (the root itself, or its nearest ancestor with a `.git` link when the root is a subdirectory), so every agent context in every worktree shares them. The per-agent delivery ledgers SHALL stay under each checkout's Git directory.

#### Scenario: Session shared across worktrees
- **WHEN** a subagent applies in a linked worktree and the main context ends its turn in the main checkout
- **THEN** the session file is the one in the Git-common directory, and the turn end is blocked

## MODIFIED Requirements

### Requirement: Rules handler fails open
A failure of the rules handler (an unreadable rules folder, a broken state file, a regex that throws at match time, a lock that cannot be won) SHALL NOT block or deny the host's call. When only the ledger lock cannot be won, a moment SHALL still return its context without recording it; a lost session lock is covered by the stop reminder's Session lock requirement. A broken state file SHALL be replaced. A failure notice SHALL tell the agent to read the hooked rules listed in `AGENTS.md` by hand.

#### Scenario: Broken state file
- **WHEN** the context's state file is not valid JSON and a gated command arrives
- **THEN** the handler treats the rule as not delivered, denies once, and writes a valid state file

#### Scenario: Lock held elsewhere
- **WHEN** another dispatch holds the context's lock for longer than the wait and a gated command arrives
- **THEN** the command is not denied and the state file is unchanged

#### Scenario: Session lock held at an apply moment
- **WHEN** a rule lists `openspec-apply-change`, the session lock is held past the wait, and the skill is invoked
- **THEN** the handler rejects, the ledger and the session file are unchanged, and the rule is delivered at the next apply event

### Requirement: Keys not supported yet
In this version, a rule that uses `requires` or `exempt` SHALL be an error naming the key as not supported by this hooked-rules version.

#### Scenario: Rule with requires
- **WHEN** a rule has `gates: ["\\bgit\\s+push\\b"]` and `requires: ["verify-pass"]`
- **THEN** that rule is an error naming `requires` as not supported yet, and its gate does not deny

#### Scenario: Rule with stops
- **WHEN** a rule has `stops: ["superspec-finalize-pending"]` and the config switches that predicate on
- **THEN** the rule is not an error

### Requirement: Config section and rules folder
`install` and `update` SHALL add an empty `hooked-rules` section to `.agents/harness.json` when it is missing, keep an existing section unchanged, and create `.agents/hooked-rules/` when it is missing. The section SHALL accept only the key `stops`, as the stop reminder's config defines it. Any other key, or an invalid `stops` value, SHALL be an error for `install`, `update` and `check`.

#### Scenario: Unknown config key
- **WHEN** `.agents/harness.json` has `"hooked-rules": {"x": 1}` and `install` runs
- **THEN** it exits non-zero naming `x`

#### Scenario: Update keeps the switch
- **WHEN** the section is `{"stops": ["superspec-finalize-pending"]}` and `update` runs
- **THEN** the section is unchanged

### Requirement: This repository delivers hooked rules
This repository SHALL have hooked-rules installed with at least one rule delivered at a skill, one after a command, one before a gated command and one at a stop. Its `.agents/harness.json` SHALL switch on `superspec-finalize-pending`. It SHALL have a generated pointer block in `AGENTS.md`. CI and `scripts/verify.mts` SHALL run `check` and `pointers --check`.

#### Scenario: Gate in this repository
- **WHEN** an agent in this repository runs `git commit` in a context where `repo-commit-types.md` was not delivered
- **THEN** the commit is denied once with that rule's text, on Claude Code and on OpenCode

#### Scenario: Stop in this repository
- **WHEN** an agent in this repository invoked `openspec-apply-change`, ran `openspec status --change <name>`, wrote that change's `apply.md` and ends its turn with no `finalize.md`
- **THEN** the turn end is blocked once with `repo-superspec-finalize.md`'s text
