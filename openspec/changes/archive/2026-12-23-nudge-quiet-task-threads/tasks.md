## 1. Conductor

- [x] 1.1 `nudgeMinutes` is a known, optional setting (default 30, 1 to 1440) of the conductor and of the documented onboarding parser; `SKILL.md` and `onboarding-github.md` of `project-conductor` describe it; the settings and onboarding tests pass (evidence: unit tests of modules/execution/src, typecheck, lint and the onboarding tests at 6bf7872e)
- [x] 1.2 `openWork` tells from a thread's worktree whether work is open, for every case of "Open work of a thread" in the `conductor-tick` spec; its unit tests pass (evidence: open-work unit tests, typecheck and lint at 856211a3)
- [x] 1.3 The tick gives a thread with open work one message and then one notice, never messages a recorded wait, and uses `nudgeMinutes` for `needs` and `open`; the unit tests of the states, the thread table and the threads phase pass (evidence: conductor unit tests, typecheck and lint at b9938017)

## 2. Agent

- [x] 2.1 `task-run` says that the tick reads the run mark and that a stopped thread and one whose pull request closed record `waiting`; `SKILL.md` stays within 85 lines and the skill tests pass (evidence: task-run.test.mts at 8c65126b)

- [x] 2.2 The stop line, the rule `conductor-run` and its copy in `agent-harness-conductor-guards` tell a waiting agent to record `waiting`; `conductor-guards` has a new version; the tests that pin the texts pass (evidence: unit tests and rule engine integration tests at 58243d7d)

## 3. Whole change

- [x] 3.1 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass (evidence: pnpm run check, skills validate, plugin validate and openspec validate at 58243d7d)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
