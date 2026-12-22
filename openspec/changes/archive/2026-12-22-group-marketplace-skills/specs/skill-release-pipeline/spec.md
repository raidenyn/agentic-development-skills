## MODIFIED Requirements

### Requirement: Built skills are published under their own tag
After semantic-release has finished, the release job SHALL run `node scripts/publish-built.mts`. When the checked-out commit carries a release tag `v<version>` and GitHub has a published release for that tag that is neither a draft nor a prerelease, the step SHALL build the skills and make one commit with no parent whose tree holds exactly `skills/<name>/` for every built skill, byte for byte as `dist/skills/<name>/`, and `groups/<name>/` for every skill group, byte for byte as in the release commit, with a message that names the version and the source commit, and SHALL push the tag `dist-v<version>` pointing at it. When the checked-out commit carries no release tag, the step SHALL do nothing and pass. When it carries more than one, the step SHALL build and push nothing and fail, naming them. When it carries a release tag that has no such published release, the step SHALL push nothing and fail, pointing at the README's recovery section, so a tag left behind by a failed run never gets a built tag and its version can be made again.

A built tag is made once and never moved. When `dist-v<version>` already exists on the remote, the step SHALL push nothing: it SHALL pass when that tag's tree equals the tree it built, and SHALL fail, naming both trees, when it does not. The step SHALL NOT change the repository's index, working tree or branches, and SHALL NOT need a local tag. A built tag therefore exists only for a version whose release tag exists, and a release tag made after this change gets its built tag in the same run or in a later run on the same commit; the Pages job does not deploy a release whose built tag is missing (`skill-distribution-catalogs`, Requirement: Pages serves the newest published release).

#### Scenario: A release
- **WHEN** a run releases `0.3.0`
- **THEN** the remote has `dist-v0.3.0`, `git ls-tree -r dist-v0.3.0` lists `skills/harness-setup/assets/verify-gate/cli.mjs`, `skills/feature-rfc/SKILL.md` and `groups/feature-planning/.claude-plugin/plugin.json`, and no path outside `skills/` and `groups/`

#### Scenario: A run that failed before the built tag
- **WHEN** an earlier run pushed `v0.3.0` and failed before `dist-v0.3.0`, and a new run starts on the same commit
- **THEN** semantic-release makes no new release, the step pushes `dist-v0.3.0`, and the Pages job deploys `0.3.0`

#### Scenario: A run with nothing to release
- **WHEN** a run finds no commit to release and `v0.3.0` and `dist-v0.3.0` both exist for the checked-out commit
- **THEN** the step pushes nothing and passes, and neither tag changes

#### Scenario: A built tag that differs
- **WHEN** `dist-v0.3.0` exists on the remote with a tree other than the one the step built
- **THEN** the step fails, names both trees, and the tag is unchanged

#### Scenario: A release tag without a GitHub release
- **WHEN** an earlier run pushed `v0.3.0` and failed before the GitHub release was published, and a new run starts on the same commit
- **THEN** the step pushes nothing and fails, and after the owner deletes `v0.3.0` a later run that makes `0.3.0` again pushes `dist-v0.3.0` for the first time

#### Scenario: A commit without a release tag
- **WHEN** the checked-out commit carries no `v<version>` tag
- **THEN** the step prints that there is nothing to publish and passes

#### Scenario: Two release tags on one commit
- **WHEN** the checked-out commit carries `v0.3.0` and `v0.4.0`
- **THEN** the step fails, names both tags and pushes nothing

#### Scenario: One folder can be fetched
- **WHEN** a client clones the repository at `dist-v0.3.0` and reads `skills/harness-audit/`
- **THEN** it finds the complete skill without fetching `main`

#### Scenario: A release commit without groups
- **WHEN** the checked-out release commit has no `groups/` folder
- **THEN** the built tag's tree holds only `skills/`
