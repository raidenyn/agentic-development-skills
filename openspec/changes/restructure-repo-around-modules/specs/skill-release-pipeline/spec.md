## MODIFIED Requirements

### Requirement: No commit-back and no other publish targets
The release MUST NOT push a commit to a branch or change any branch, and MUST NOT publish to npm. Its remote writes SHALL be limited to the release tag, the built tag `dist-v<version>` with the one commit it points at, which is on no branch, the GitHub release, and semantic-release's own git notes ref (`refs/notes/semantic-release*`).

#### Scenario: After a release
- **WHEN** a release completes
- **THEN** every branch on the remote, `main` included, points at the same commit as before the run, and the only new remote refs are the release tag, the built tag and semantic-release's notes ref

#### Scenario: Default npm plugin
- **WHEN** semantic-release loads its plugins
- **THEN** only the commit analyzer, the notes generator, exec and github run, as listed explicitly in `.releaserc.json`

### Requirement: Semantic version bump from Conventional Commits
The release SHALL compute the next version from the commits since the last release tag (`v*`, starting from the `v0.0.0` seed tag). A breaking change on any type (`!` or a `BREAKING CHANGE:` footer) SHALL give a major bump. `feat` SHALL give a minor bump. Every other commit, including headers that don't parse, SHALL give a patch bump. The highest bump SHALL win.

#### Scenario: First feature release
- **WHEN** the only tag is `v0.0.0` and a `feat:` commit is on `main`
- **THEN** the release version is `0.1.0` and the tag is `v0.1.0`

#### Scenario: Breaking change on a non-feat type
- **WHEN** the commits since the last release include `docs!: drop old install path`
- **THEN** the bump is major

#### Scenario: Breaking change in the body
- **WHEN** a commit body contains a `BREAKING CHANGE:` footer
- **THEN** the bump is major

#### Scenario: Only maintenance commits
- **WHEN** the commits since the last release are only `chore:`, `docs:` or `ci:` commits
- **THEN** the bump is patch

#### Scenario: Header that doesn't parse
- **WHEN** a commit header is `Update README`
- **THEN** it gives a patch bump and appears in no release-notes section

#### Scenario: Nothing to release
- **WHEN** there are no commits since the last release tag, and that tag has a published GitHub release
- **THEN** the run succeeds, and no release tag or GitHub release is created; the only tag the run may push is the missing built tag of the published release on the checked-out commit (Requirement: Built skills are published under their own tag)

## ADDED Requirements

### Requirement: Built skills are published under their own tag
After semantic-release has finished, the release job SHALL run `node scripts/publish-built.mts`. When the checked-out commit carries a release tag `v<version>` and GitHub has a published release for that tag that is neither a draft nor a prerelease, the step SHALL build the skills and make one commit with no parent whose tree holds exactly `skills/<name>/` for every built skill, byte for byte as `dist/skills/<name>/`, with a message that names the version and the source commit, and SHALL push the tag `dist-v<version>` pointing at it. When the checked-out commit carries no release tag, the step SHALL do nothing and pass. When it carries a release tag that has no such published release, the step SHALL push nothing and fail, pointing at the README's recovery section, so a tag left behind by a failed run never gets a built tag and its version can be made again.

A built tag is made once and never moved. When `dist-v<version>` already exists on the remote, the step SHALL push nothing: it SHALL pass when that tag's tree equals the tree it built, and SHALL fail, naming both trees, when it does not. The step SHALL NOT change the repository's index, working tree or branches, and SHALL NOT need a local tag. A built tag therefore exists only for a version whose release tag exists, and a release tag made after this change gets its built tag in the same run or in a later run on the same commit; the Pages job does not deploy a release whose built tag is missing (`skill-distribution-catalogs`, Requirement: Pages serves the newest published release).

#### Scenario: A release
- **WHEN** a run releases `0.3.0`
- **THEN** the remote has `dist-v0.3.0`, `git ls-tree -r dist-v0.3.0` lists `skills/agent-harness-verify-gate/assets/verify-gate/cli.mjs` and `skills/feature-rfc/SKILL.md`, and it lists no path outside `skills/`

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

#### Scenario: One folder can be fetched
- **WHEN** a client clones the repository at `dist-v0.3.0` and reads `skills/harness-audit/`
- **THEN** it finds the complete skill without fetching `main`
