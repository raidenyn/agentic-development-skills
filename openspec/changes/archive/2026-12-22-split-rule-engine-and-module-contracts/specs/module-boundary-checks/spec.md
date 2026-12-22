## MODIFIED Requirements

### Requirement: Known crossings are listed
`modules/crossings.json` SHALL hold a JSON object with one field, `crossings`, an array of entries, each with `rule` (`import`, `api`, `skill-name` or `link`), `file` (relative to the repository root), `target` (the skill name, link or import path found), `module` (the target module) and `removedBy` (the later change that removes it). The list SHALL be empty: `{"crossings": []}`. The format stays, and the shrink-only rule makes any new entry an error. The check SHALL pass a finding of the import, public-entry, skill-name or link rule that an entry matches by rule, file and target, SHALL fail on such a finding no entry matches, and SHALL fail on an entry that matches no finding. The list SHALL be produced by running the check, through `node scripts/modules.mts check --write-crossings`, which rewrites the file with the current findings of those four rules sorted by file, keeping `removedBy` of entries that stay; it SHALL leave a new entry's `removedBy` empty, and the check SHALL fail on an empty `removedBy`.

#### Scenario: No known crossing
- **WHEN** `node scripts/modules.mts check` runs on the merged tree
- **THEN** it passes and `modules/crossings.json` holds no entry

#### Scenario: A listed crossing
- **WHEN** `task-run`'s `SKILL.md` names `rfc-breakdown` and the list has that entry
- **THEN** no finding is reported for it

#### Scenario: A crossing that is gone
- **WHEN** a later change removes the name from `task-run`'s `SKILL.md` and leaves the entry
- **THEN** the check fails and names the stale entry

#### Scenario: A new entry without its owner
- **WHEN** `--write-crossings` adds an entry
- **THEN** its `removedBy` is empty and the check fails until it is filled
