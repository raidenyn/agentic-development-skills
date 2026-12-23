## 1. Settings and run kind

- [x] 1.1 The settings block accepts `skill.Planning`, `skill.Outline` and `skill.Close`, reads them into `Settings.skill`, and reports an invalid value as the gap `not-a-skill:<key>` with its owner message; unit tests cover the values, the gaps and the messages (`conductor-workflow`) (evidence: unit tests and typecheck at 523e26d0)
- [x] 1.2 `runKind` gives `close` for Phase `Close` and for a plan marker whatever the Phase; one function in `admission.mts` gives the hold of an item run (`phase-not-close`, then `no-skill`); unit tests cover both (design D1, D2, D4) (evidence: unit tests and typecheck at 523e26d0)

## 2. Start and claim

- [x] 2.1 The Ready rule starts an issue without a key; Start holds an item run by the shared function and tells the board thread once; `boardEnded` is false while an open issue is `Ready`; unit tests cover a hand-written issue, each hold and the end of the board (design D4, D5) (evidence: unit tests and typecheck at 3c6f91fd)
- [x] 2.2 The look before the claim asks for no key, refuses a held item run and takes the skill from the settings it read; `TASK_KEY` and `PLAN_KEY` of `claim.mts` go, with their two pins in `tests/support/board-tasks.mts`; the claim writes assign, "Attempt", Status, "Run phase", branch; unit tests cover the reasons, the facts and every break of the order (design D3, D6) (evidence: unit tests and typecheck at 3c6f91fd)

## 3. Repair and restart

- [x] 3.1 Repair judges items without a key; an item with no traces is only taken off the agent when it is `Ready` without a branch or pull request, and is otherwise reported without a write or notice; the release writes Status before "Run phase" and "Attempt"; unit tests cover each case and each break of a release (design D6) (evidence: unit tests and typecheck at ca4aae23)
- [x] 3.2 A restart asks for no key, takes the skill of an item run from the tick's settings and refuses when the line is missing; a plan item whose Phase is not `Close` restarts; `keyed` and `ITEM_KEY` are gone; unit tests cover it (design D2, D3, D5) (evidence: unit tests and typecheck at ca4aae23)
- [x] 3.3 `contracts/board-tasks/` is version 2, with the Phase and settings key of each kind and without the run line; its test runs the conductor's `runKind` and settings parser against it; `runLine` is deleted with it, and the plan marker of `run-kind.mts` stays (design D9). The checks of the planning texts come with 5.1 (evidence: unit tests and typecheck at 2b9159fd)

## 4. Board automation

- [x] 4.1 `scripts/project-ready.mts` leaves a Backlog item without any blocker in Backlog and names the reason; the unit tests of `decide` cover it (design D7) (evidence: unit tests at ce147ac5)

## 5. Planning skills

- [x] 5.1 `task-publishing` creates and sets Phase `Close` and asks about an option that differs only in case; it writes no run line and takes a leftover one for no edit and no difference, in a close and in Restore too; it names the three settings lines without naming a runner; it sets Ready on an item whose last blocker it removes when run by hand, and only names it in unattended mode; the templates of `rfc-breakdown` hold no run line; the contract test and the planning tests cover the texts (design D7, D8) (evidence: contract unit test and planning integration tests at a379041a)
- [x] 5.2 The close run of `milestone-breakdown` sets its follow-up Ready as its last write and copies no Phase; the integration test runs its commands (design D7, D8) (evidence: contract unit test and planning integration tests at a379041a)

## 6. Execution skills

- [x] 6.1 `project-conductor` describes how an item is run by Phase and settings, the holds, the board thread's notices and the repair of an untraced item; `task-run`'s follow-up works for a task with and without a key; the skill tests cover the texts and commands (design D4, D6, D11) (evidence: task-run and onboarding integration tests at a0675500)
- [x] 6.2 Onboarding has no keying step, command or report line; its settings parser accepts the three keys and the new gap; the integration test runs the parser and covers the texts (design D10) (evidence: onboarding integration tests at 813958fd)
- [x] 6.3 Onboarding sets Phase `Close` on open plan items, proposes the skill lines and writes them after the install, lists the items that will start on every board concerned and the claims of an earlier version; the integration test runs the new commands (design D10) (evidence: onboarding integration tests at 813958fd, and the read commands run against a real board)

## 7. Whole change

- [x] 7.1 No text of the repository outside `openspec/`, changelogs and `.agents/harness/` still says that the conductor needs a key, a plan marker or a run line; `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass (evidence: `pnpm run check` exit 0, skills and plugin validation passed, at 813958fd)

At the sync of the specs, the Purpose texts of `openspec/specs/board-onboarding/spec.md` and `openspec/specs/board-task-contract/spec.md` are edited by hand, since a delta cannot change them.

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
