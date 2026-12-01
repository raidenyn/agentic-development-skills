## MODIFIED Requirements

### Requirement: Skill release on Claude Code
On Claude Code the event SHALL carry `harness.skills` when the installed plugin records give exactly one release version (`major.minor.patch`, optionally with a suffix) for the `agentic-development-skills` plugins that apply to the repository, and SHALL leave it out otherwise.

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

## ADDED Requirements

### Requirement: Skill release on OpenCode
On OpenCode the event SHALL carry as `harness.skills` the highest release version (`major.minor.patch`, optionally with a suffix) among the cached skills' `metadata` key `agentic-development-skills-release`, and SHALL leave it out when no such key holds a release. Skills without the key, and values that are not releases, SHALL be ignored. A missing or unreadable cache SHALL leave the field out and SHALL NOT stop the event.

#### Scenario: Stamped skills
- **WHEN** an OpenCode session starts and every stamped cached skill has release `0.9.0`
- **THEN** the event carries `harness.skills` `0.9.0`

#### Scenario: No stamped skill
- **WHEN** the cache is missing, or no cached skill has the key
- **THEN** the event is sent without `harness.skills`

#### Scenario: A skill dropped from the catalog
- **WHEN** one stamped skill has `0.9.0` and a skill no longer in the catalog still has `0.8.0`
- **THEN** the event carries `harness.skills` `0.9.0`

#### Scenario: Version order
- **WHEN** stamps are `0.10.0`, `0.9.0` and `0.10.0-rc.1`
- **THEN** the event carries `harness.skills` `0.10.0`

#### Scenario: Unstamped skills beside stamped ones
- **WHEN** some cached skills have the key with `0.9.0` and others have no `metadata`
- **THEN** the event carries `harness.skills` `0.9.0`

#### Scenario: Not a release
- **WHEN** the only stamped values are `main` and a value longer than 64 characters
- **THEN** the event has no `harness.skills`

### Requirement: OpenCode skill cache reading
The runtime SHALL read `<catalog>/<skill>/SKILL.md` in every catalog folder under `$XDG_CACHE_HOME/opencode/skills`, or under `.cache/opencode/skills` in the home folder when `XDG_CACHE_HOME` is not set. It SHALL read only regular files and SHALL bound the number and size of the files it reads.

#### Scenario: Custom cache folder
- **WHEN** `XDG_CACHE_HOME` is set
- **THEN** the skills are read from `opencode/skills` under it

#### Scenario: Caps
- **WHEN** the cache holds more than 32 catalog folders
- **THEN** only the first 32 in name order are read, and no more than 512 `SKILL.md` files are read in total

#### Scenario: A FIFO or an oversized file
- **WHEN** a cached `SKILL.md` is a FIFO or larger than the size cap
- **THEN** it is skipped without blocking, and the other skills still decide the field
