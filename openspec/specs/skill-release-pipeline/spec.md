# skill-release-pipeline Specification

## Purpose

How a release is cut: by hand from `main`, with semantic-release deriving the version and notes from Conventional Commits, tagging only after the skills validate and the catalogs build, and publishing the release tag, the GitHub release and the built tag `dist-v<version>` with its commit, but no commit to a branch and no npm package.

## Requirements

### Requirement: Manual release on main
The release workflow SHALL run only when triggered manually (`workflow_dispatch`) on the `main` branch. Release runs SHALL NOT run at the same time as each other or cancel each other.

#### Scenario: Run from main
- **WHEN** the owner starts the Release workflow on `main`
- **THEN** the release job runs semantic-release against `main`

#### Scenario: Run from another branch
- **WHEN** the Release workflow is started on any branch other than `main`
- **THEN** no job publishes anything, and no tag, release or Pages deploy is created

#### Scenario: Overlapping runs
- **WHEN** a second Release run starts while one is in progress
- **THEN** the second run waits for the first to finish and does not cancel it. A newer dispatch may replace a run that is still pending, which is GitHub's default; the run that goes ahead releases every unreleased commit on `main` as of the start of its release job, including ones merged while it waited. A merge after that checkout makes semantic-release skip the release with "behind the remote one" and exit successfully; start a new run in that case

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

### Requirement: Generated release notes
Each release SHALL publish a GitHub release whose notes group commits into sections: breaking changes first, then Features, Bug Fixes, Performance, Documentation and Other. Squash-merged PR numbers SHALL be linked.

#### Scenario: Grouped notes
- **WHEN** a release contains a `feat`, a `fix` and a `chore` commit
- **THEN** the GitHub release notes list them under Features, Bug Fixes and Other

#### Scenario: PR link
- **WHEN** a commit subject ends with `(#12)`
- **THEN** the notes link that entry to PR 12

### Requirement: Tag only after validation and catalog build
The release SHALL validate the skills, scan the built skills for security risks (capability `repo-script-tooling`, Requirement: Scan of the built skills) and build the Pages catalogs successfully **before** the tag is pushed. A failure in any of them SHALL stop the release with no tag created.

#### Scenario: Invalid skill
- **WHEN** `node scripts/skills.mts validate` fails during a release run
- **THEN** the run fails and no tag is pushed

#### Scenario: The scan finds an error
- **WHEN** `node scripts/skills.mts scan` fails during a release run
- **THEN** the run fails and no tag is pushed

#### Scenario: Catalog build fails
- **WHEN** `build-pages` fails during the prepare step
- **THEN** the run fails and no tag is pushed

### Requirement: No commit-back and no other publish targets
The release MUST NOT push a commit to a branch or change any branch, and MUST NOT publish to npm. Its remote writes SHALL be limited to the release tag, the built tag `dist-v<version>` with the one commit it points at, which is on no branch, the GitHub release, and semantic-release's own git notes ref (`refs/notes/semantic-release*`).

#### Scenario: After a release
- **WHEN** a release completes
- **THEN** every branch on the remote, `main` included, points at the same commit as before the run, and the only new remote refs are the release tag, the built tag and semantic-release's notes ref

#### Scenario: Default npm plugin
- **WHEN** semantic-release loads its plugins
- **THEN** only the commit analyzer, the notes generator, exec and github run, as listed explicitly in `.releaserc.json`

### Requirement: Pinned, current toolchain
The release and validate workflows SHALL use exact pins: Node 26.13.1 (from `.nvmrc`), semantic-release 26.0.1 with a committed lockfile, `yaml` 2.9.1 and Claude Code CLI 2.1.330. Every GitHub Action SHALL be pinned to a full commit SHA of its newest release.

#### Scenario: Reproducible install
- **WHEN** CI runs `pnpm install --frozen-lockfile`
- **THEN** the exact versions from the lockfile are installed

#### Scenario: Action pinning
- **WHEN** any workflow file is inspected
- **THEN** every `uses:` refers to a 40-character commit SHA, with the version in a comment

### Requirement: Tested bump rules
The repository SHALL include an automated test that runs fixture commits through the installed analyzer and notes generator, using the committed `.releaserc.json`, and checks the bump and the notes sections.

#### Scenario: Rule regression
- **WHEN** a dependency update changes how the analyzer treats `docs!:`
- **THEN** `pnpm test` fails in `validate.yml`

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
