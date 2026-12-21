## MODIFIED Requirements

### Requirement: Head-review check
The hooked-rules tool SHALL ship a check, `head-review`, that decides for one PR whether its `Head review:` record covers its head. The check SHALL run in this order: read the PR with `gh pr view`, check its repository, fetch, decide the scope, (in CI) pass a draft, read the record, check ancestry and coverage. It SHALL end with a pass, a pass with a notice, or a failure text starting `head-review: `.

#### Scenario: Covered head
- **WHEN** a Superspec PR's body has `Head review: 2 rounds, reviewer fable, clean, head <H>` and `<H>` is the PR head
- **THEN** the check passes

#### Scenario: Unreviewed commit after the record
- **WHEN** the record names `<H>` and one later commit changes `modules/hooked-rules/src/hooked-rules/handler.mts`
- **THEN** the check fails with `commit <sha7> "<subject>" after the reviewed head is not covered`

### Requirement: Head-review known open paths
The check SHALL NOT be claimed to stop a merge by `gh api`, the web UI, or auto-merge armed before a later push, unless `head-review` is a required status check; adding it to the `main` ruleset, guarding `.github/workflows/`, and a Superspec schema step that returns from step 11 to the head review are outside this capability. The hooked-rules skill and the PR body SHALL name these.

#### Scenario: Skill names the open paths
- **WHEN** a reader opens the `agent-harness-hooked-rules` skill's `SKILL.md`
- **THEN** it describes the `head-review` proof, the CLI command, the workflow, and these open paths

