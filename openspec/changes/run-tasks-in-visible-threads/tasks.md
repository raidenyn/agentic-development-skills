## 1. New parts beside the old run

- [x] 1.1 Add `lib/launch.mts` (search, local branch and worktree check, `t3 thread start`, read-back) with unit tests for one match, a match on another branch, several matches, a branch left behind, a wrong title or branch, and a timeout. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at d4ca7894)
- [x] 1.2 Add `lib/plan-check.mts` (the switch's plan check over the remote head) with unit tests for a complete plan, two folders, no `plan.md`, an archived folder, a moved head and a branch that changes 300 files or more. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 82f650c9)
- [x] 1.3 Read a thread's facts from the answers T3 0.1.17 gives, and unanswered comments from GitHub; add `lib/thread-table.mts` and `lib/states.mts` (one row per item, one action per state) with a unit test for every row, the 60-minute waits and the crash order. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 5ba0ee47)
- [x] 1.4 Add `lib/notices.mts`: notices keyed by item and reason, from the sender in `lib/owner.mts`, with unit tests for once per reason and no board thread. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at fc1164d6)
- [x] 1.5 Add `lib/pulls.mts` (link pull requests to the issue; Run phase `care`; branch update, auto-merge off, reviewer) with unit tests of each write and of its refusal after a competing change. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 87e34cfe)

## 2. The start run and the switch run

- [x] 2.1 Rewrite the instruction templates and `lib/messages.mts`: no step result, the owner's messages, the switch command, the new `continue` and `plan-check`; unit tests check first lines and field lines. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at a613d502, committed with 2.2)
- [x] 2.2 Replace the task run by the start run (`start-run.mts`): look, count, claim, open the thread, write "Run thread", all under the board's lock; delete `task-run`, `turns`, `care-run`, `item-run` and their tests; unit tests cover the claim's order, every refusal and a run that dies half-way. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at a613d502)
- [x] 2.3 Add the switch run (`switch-run.mts`) and register `project-conductor-switch`; unit tests cover the idle wait, every end of "Switch run: the switch" and the retry after a sent apply instruction. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at cf811426)

## 3. The tick

- [x] 3.1 Count slots by Status "In progress" in Start and use no read of threads, records or assignments for the count; unit tests cover every scenario of "Parallel limit and Start". (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 5cead96f)
- [x] 3.2 Reduce Repair to half-made claims and Settle to its helper turn; no label, no comment, no stop record; unit tests cover every scenario of the two steps. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at ad946d65)
- [x] 3.3 Add the threads phase (`lib/threads.mts`) and put it after Settle; delete `reconcile` and `refresh`; unit tests drive a tick for every row. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 701212e8)
- [x] 3.4 Rewrite the restart as "Owner's restart": continue or replace; delete `restart-run`, `stuck`, `ended`, `leftover` and `stop`; unit tests cover every precondition, the worktree rules, the item run and each place it can break off. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 9adc20fc)
- [x] 3.5 Set the tick's phase order, the end of the board and the sweep, each with unit tests. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at d6a625fc)

## 4. Commands, helper turns and install

- [x] 4.1 Reduce `cli.mts` to status, tick, start, restart, smoke, install and the hook commands, and `lib/status.mts` to what each "In progress" item's thread does; `answer`, `cancel` and `resume` are unknown commands; delete `classify`. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 76568eb9)
- [x] 4.2 Run helper and smoke turns on the helper model, with a note for a `model.switch` that does not resolve. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 320461da)
- [x] 4.3 Install, check and remove four workflows; refuse on any unfinished run of them; `remove` deletes every store entry. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 3b3b7ff1)
- [x] 4.4 Delete `ledger`, `run-record`, `cancel`, `owner` and the operations, engine code, types and fakes only they used; no unused export is left. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at e34ae94a)

## 5. Skills, policy and docs

- [x] 5.1 Rewrite `task-run`: `SKILL.md` under 85 lines, its references without step results, signals or issue questions; delete `references/workflow-run.md`. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 5693f829)
- [x] 5.2 Rewrite the parts of `project-conductor` that name task runs, questions on the issue, `blocked`, answer, cancel and resume; `references/board-thread.md` names only the four commands. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 7dc47a7c)
- [x] 5.3 Update `openspec/decision-policy.md` and its template in `superspec-setup` alike, the "In a conductor run" sections of the planning skills, the marketplace descriptions and the README rows. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at fef66a8a)

## 6. Proof

- [x] 6.1 Rewrite the integration tests of the workflows, the board thread, the park and care texts and the onboarding for the new behaviour. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 18644f16)
- [x] 6.2 `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate run-tasks-in-visible-threads` and `pnpm run check` pass, and an install into an empty folder followed by its check reports nothing missing or extra. (evidence: `pnpm run test:unit` and `node scripts/verify.mts` at 0fce7896)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
