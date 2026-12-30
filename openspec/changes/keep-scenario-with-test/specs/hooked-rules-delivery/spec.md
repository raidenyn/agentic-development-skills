## MODIFIED Requirements

### Requirement: What a shipped rule needs
A shipped rule is a preset a repository opts into by name, and the skill SHALL state what each one needs: `commit-types` the `commits` tool, `push-verified` the verify gate, `search-first` a `repo-search` command, `superspec-finalize` Superspec and the stop predicate `superspec-finalize-pending`, `superspec-scenario` OpenSpec and the stop predicate `superspec-scenario-unchanged`, `conductor-run` the project conductor and the stop predicate `conductor-phase-open`, `head-review-ready` the `head-review` proof.

#### Scenario: Needs documented
- **WHEN** a reader opens the skill's shipped-rules reference
- **THEN** it lists each shipped rule with what it needs
