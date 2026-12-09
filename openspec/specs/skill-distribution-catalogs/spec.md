# skill-distribution-catalogs Specification

## Purpose

How `build-pages --version` stamps the release into each `SKILL.md` of the OpenCode catalog, where the stamp goes in the frontmatter, and when the build refuses a skill, while every other published file stays a byte-for-byte copy. It also covers the README's "OpenCode (updates automatically)" install section: when a running OpenCode refreshes the cached catalog and how to check the cached release.

## Requirements

### Requirement: Release stamp in the OpenCode catalog
`build-pages --version X` SHALL write `X` into the frontmatter `metadata` of every `opencode/<name>/SKILL.md`, under the key `agentic-development-skills-release`, as a double-quoted string, and the file SHALL otherwise equal `skills/<name>/SKILL.md` byte for byte. Every other published file SHALL stay a byte-for-byte copy, and the build SHALL NOT modify any file under `skills/`.

#### Scenario: Other files
- **WHEN** a skill has `references/guide.md` and `assets/tool.mjs`
- **THEN** their catalog copies are byte-for-byte equal to the sources

#### Scenario: Stamped files pass validation
- **WHEN** the stamped catalog skills are checked by `node scripts/skills.mts validate`
- **THEN** they pass, and the parsed `metadata` maps the stamp key to the string `X`

### Requirement: Release stamp placement
With no `metadata` key, the build SHALL add a `metadata:` block holding only the stamp as the last frontmatter entry. With a block-style `metadata` mapping, it SHALL add the stamp as the first entry, at the indentation of the existing entries.

#### Scenario: Skill without metadata
- **WHEN** `build-pages --version 0.9.0` runs on a skill whose frontmatter has only `name` and `description`
- **THEN** its catalog `SKILL.md` equals the source with `metadata:\n  agentic-development-skills-release: "0.9.0"\n` inserted before the closing `---`, and the source file is unchanged

#### Scenario: Skill with block metadata
- **WHEN** a skill's frontmatter has a `metadata:` mapping with entries indented by four spaces
- **THEN** the catalog copy has the stamp as the first entry of that mapping, indented by four spaces, and every existing entry keeps its bytes

### Requirement: Release stamp placement: refused frontmatter
`build-pages` SHALL exit non-zero, without writing a usable catalog, when a `SKILL.md` has no frontmatter, has flow-style `metadata`, or already has the stamp key. It SHALL also exit non-zero, naming the skill, when the top-level `metadata` key is written with YAML escapes (for example `"metadat\x61":`) or as an explicit key (`? metadata`), so every published stamp sits under a header the runtime reader finds.

#### Scenario: Stamp key already present
- **WHEN** a skill's source `metadata` already has `agentic-development-skills-release`
- **THEN** `build-pages` exits non-zero and names the skill

#### Scenario: Flow-style metadata
- **WHEN** a skill's frontmatter has `metadata: {owner: team}`
- **THEN** `build-pages` exits non-zero, names the skill, and leaves no catalog

#### Scenario: Exotic metadata key spelling
- **WHEN** a skill's `metadata` key is written with an escape (`"metadat\x61":`) or as an explicit key (`? metadata`, including its two-line `?` form)
- **THEN** `build-pages` exits non-zero and names the skill, because the runtime reader cannot reliably find that header

### Requirement: OpenCode install section says when a release is picked up
The README section "OpenCode (updates automatically)" SHALL name the OpenCode event that refreshes the cached skill catalog to a new release, and the statement MUST match the evidence file `opencode-refresh.md` recorded by the change `readme-opencode-catalog-refresh` (archived under `openspec/changes/archive/`), which records each event tried with its commands and the cached `.opencode-version` before and after.

#### Scenario: A reader learns when a new release arrives
- **WHEN** a reader follows the OpenCode install section after a new release is published
- **THEN** the section names the event that refreshes the cached catalog, as shown by the recorded evidence

#### Scenario: A config reload that does not refetch is not promised
- **WHEN** the recorded evidence shows a config reload with no folder open leaving `.opencode-version` unchanged
- **THEN** the section does not say that a config reload with no folder open picks up a new release

### Requirement: OpenCode install section shows how to check the cached release
The README section "OpenCode (updates automatically)" SHALL give a command that prints the release OpenCode has cached for the catalog, read from the `.opencode-version` file under OpenCode's cache folder, and SHALL say how to find that folder when it is not the default (`opencode debug paths`).

#### Scenario: A reader checks the cached release
- **WHEN** a reader with the default cache folder runs the command from the section
- **THEN** it prints the cached release, such as `1.5.0`, on a line of its own

#### Scenario: A reader with a different cache folder
- **WHEN** OpenCode's cache folder is not `~/.cache/opencode`
- **THEN** the section points the reader to `opencode debug paths` to find it
