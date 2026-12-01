## ADDED Requirements

### Requirement: Release stamp in the OpenCode catalog
`build-pages --version X` SHALL write `X` into the frontmatter `metadata` of every `opencode/<name>/SKILL.md`, under the key `agentic-development-skills-release`, as a double-quoted string, and the file SHALL otherwise equal `skills/<name>/SKILL.md` byte for byte. Every other published file SHALL stay a byte-for-byte copy, and the build SHALL NOT modify any file under `skills/`.

#### Scenario: Other files
- **WHEN** a skill has `references/guide.md` and `assets/tool.mjs`
- **THEN** their catalog copies are byte-for-byte equal to the sources

#### Scenario: Stamped files pass validation
- **WHEN** the stamped catalog skills are checked by `node scripts/skills.mts validate`
- **THEN** they pass, and the parsed `metadata` maps the stamp key to the string `X`

### Requirement: Release stamp placement
With no `metadata` key, the build SHALL add a `metadata:` block holding only the stamp as the last frontmatter entry. With a block-style `metadata` mapping, it SHALL add the stamp as the first entry, at the indentation of the existing entries. `build-pages` SHALL exit non-zero, without writing a usable catalog, when a `SKILL.md` has no frontmatter, has flow-style `metadata`, or already has the stamp key.

#### Scenario: Skill without metadata
- **WHEN** `build-pages --version 0.9.0` runs on a skill whose frontmatter has only `name` and `description`
- **THEN** its catalog `SKILL.md` equals the source with `metadata:\n  agentic-development-skills-release: "0.9.0"\n` inserted before the closing `---`, and the source file is unchanged

#### Scenario: Skill with block metadata
- **WHEN** a skill's frontmatter has a `metadata:` mapping with entries indented by four spaces
- **THEN** the catalog copy has the stamp as the first entry of that mapping, indented by four spaces, and every existing entry keeps its bytes

#### Scenario: Stamp key already present
- **WHEN** a skill's source `metadata` already has `agentic-development-skills-release`
- **THEN** `build-pages` exits non-zero and names the skill

#### Scenario: Flow-style metadata
- **WHEN** a skill's frontmatter has `metadata: {owner: team}`
- **THEN** `build-pages` exits non-zero, names the skill, and leaves no catalog
