## 1. Checks of the new texts

- [x] 1.1 Add `modules/planning/tests/integration/planning-texts.test.mts` with the checks of specs `rfc-backlog-publishing`, `rfc-design-direction` and `milestone-task-sizing` that a text check can make (titles, no stability level, no criteria or task-count setting, no outline written by `rfc-breakdown`, Ready as the published Status), and see it fail on the current texts (evidence: planning-texts.test.mts red 0/6 before the rewrite, 6/6 at 70782950)
- [x] 1.2 Rename `rfc-breakdown/references/outline-template.md` to `planning-item-template.md` with `git mv`, point `tests/support/board-tasks.mts` and `tests/unit/board-tasks.test.mts` at it, and list the two new specs in `modules/planning/module.json`; the unit tests pass (evidence: pnpm run test:unit and check:modules at 70782950)

## 2. feature-rfc: direction and spikes

- [x] 2.1 Rewrite SKILL.md: the direction ground rule, the spike step before the direction check, contracts as intent, the milestone size setting, the acceptance and follow-up steps (evidence: planning-texts.test.mts and skills validate at 70782950)
- [x] 2.2 Rewrite `references/rfc-template.md`, `references/review-checklist.md` and `references/after-acceptance.md` to match: no stability level, open questions only for what cannot be known yet, what may change without a follow-up RFC, the decision record rule (evidence: planning-texts.test.mts and skills validate at 70782950)

## 3. milestone-breakdown: task size, spikes, direction

- [x] 3.1 Rewrite `references/task-sizing.md` around the complete, testable part, and SKILL.md's principles, settings, steps 3 to 7 and the RFC-contradiction section to match (evidence: planning-texts.test.mts and skills validate at 70782950)
- [x] 3.2 Update `references/gaps-and-decisions.md`, `references/task-list-template.md`, `references/after-the-split.md`, `references/unattended-close.md` and the "Milestone close" part of SKILL.md's unattended section: spikes in place, detail adjusted in the plan, the task's design constraints and stops, carried-forward work named with its receiver and stopped only when the outcome is not met (evidence: planning integration tests 14/14 at 70782950)

## 4. rfc-breakdown: plans and planning items only

- [x] 4.1 Rewrite SKILL.md: Break down writes a plan and a planning item per milestone, Continue runs one planning item, the cross-milestone check and the unattended section follow (evidence: planning-texts.test.mts and check:modules at 70782950)
- [x] 4.2 Rewrite `references/planning-item-template.md` as the milestone plan stub and the planning item, remove `references/breakdown-brief.md`, and update `references/unattended-run.md` (evidence: planning-texts.test.mts, board-tasks unit test at 70782950)

## 5. task-publishing: titles, Status, Publish a breakdown

- [x] 5.1 Rewrite SKILL.md: what is published, the Status rule, the "Publish a breakdown" operation, the unattended section; move the outline steps to `references/replace-outlines.md` (evidence: planning-texts.test.mts and check:modules at 70782950)
- [x] 5.2 Update `references/github-project.md` (titles, board readme, Status as the last write, the breakdown commands) and `references/unattended-outline.md` (its links) (evidence: planning-texts.test.mts and check:modules at 70782950)

## 6. Repository texts and checks

- [x] 6.1 Update the skill rows in `README.md`, the planning skills' descriptions in `.claude-plugin/marketplace.json`, and the Purpose paragraphs of the main specs `milestone-task-sizing` and `unattended-breakdown-runs` (evidence: skills validate and claude plugin validate at 9bb9f972)
- [x] 6.2 Run `node scripts/skills.mts validate`, `node scripts/modules.mts map`, `pnpm run format`, `pnpm run check:modules`, `pnpm run test:unit`, the planning integration tests, `claude plugin validate .` and `pnpm run check`; all pass (evidence: pnpm run check exit 0 at 70782950)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
