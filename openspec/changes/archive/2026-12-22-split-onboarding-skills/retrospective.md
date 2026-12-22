# Retrospective — split-onboarding-skills

Written at finalize, before the archive. Evidence first.

## Wins

- The build learned one rule instead of five renamed paths: `shipsFrom` accepts the tool's own module or
  a module that lists it in `uses`, and the two tests pin both the accepted and the indirect-rejected case
  (`scripts/build.test.mts`, commit `6f284e41`).
- Removing the hard-coded paths first made the manifest change a one-line edit per tool and kept `dist/`
  byte-identical between Task 1 and Task 3 (`diff -r` at `6f284e41`).
- The moved text is guarded: the setup skill's test covers the six references, their sections, the install
  order and the trust warning, and each day-to-day skill's test forbids setup sections, the `harness-setup`
  name, a missing `## Check` and a lost notice.
- The whole-branch review's three high findings were all real gaps against the delta specs, and each was
  closed with a test watched fail first (`e013690f`).

## Misses

- The first implementation left the "setup and updates come from the onboarding module" sentence out of
  every day-to-day skill even though D4 and the delta required it. The plan's step 2.3.2 says it; the
  implementer read the table's "Stays" column and skipped its last paragraph.
- Two descriptions kept setup triggers because only headings were tested, not descriptions. A description
  assertion belonged in the first round of tests.
- `harness-setup`'s install order read as unconditional, so a commits-only request would have installed the
  hook runtime. The unit test asserted the exception sentence but not the condition.

## Plan deviations

- The executor added no `Ruling:` lines; the only deviations from the plan were `collectRules` keeping its
  `tolerant` and `rulesDir` defaults (the plan listed both as required parameters) and a trailing duplicate
  trust warning dropped from the hook-runtime skill. Both are minor; the first is listed in the PR as a
  deferred review finding.
- Low review findings were deferred, as the 2b/direct executor's handling says, and are listed in the PR.

## Skill/workflow compliance

- `superpowers:executing-plans` for the whole plan, `superpowers:test-driven-development` for each step: the
  task-2.1 tests and every fix were watched fail before the edit.
- Specs, design, tasks and plan were each reviewed before this phase, with the reviewer and rounds
  recorded in `brainstorm.md`; the apply phase's whole-branch review ran two rounds on the review model.
- The verify gate ran on every edit; each red state was a watched TDD failure, and no turn ended between
  2.1 and 2.4.

## Surprises

- Moving five tools into one skill needed only a build rule change plus manifest edits; the pin, the
  Pages build and the installed copies all followed without change, because they find a tool by its
  `tool.json` under any skill folder.
- Two integration fixtures copied real manifests, so the new `harness-setup` module needed a stub in the
  fixture; that was the only structural test change the move forced.

## Promote candidates

- A description assertion per skill test (`starts with "Use when"`, names its working triggers, names no
  setup trigger) would have caught miss 2 in the first round; `scripts/skills.mts validate` could own it.
- A single checklist item in the plan template for "the delta's text requirements are each asserted by a
  test" would have caught misses 1 and 3 before the review.
