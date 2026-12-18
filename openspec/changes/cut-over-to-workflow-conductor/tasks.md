The order of the groups is fixed by the task: onboarding (1 to 3), then every live board (4 to 6), then the removal (7 to 9).
Work test first. Every step on a board, a hook, an installed file or a thread goes into `move-record.md` in this folder, with
its time and the read that proves it. The record never holds the hook URL's token or the secret.

## 1. Held board and read-only check

- [ ] 1.1 `isHeld(settings)` in `src/conductor/lib/settings.mts`, true only for the exact value `held`, with tests for `held`, `Held`, a thread id and `server:<id>`; the `missing-conductor` gap message no longer speaks of "this thread" (conductor-workflow "Board registration")
- [ ] 1.2 `freshBoard` in `lib/hooks.mts` accepts a held board beside one that names this server, with tests for held, another server, a thread id, a held board without an item of the repository, and a board that changes before the write; tests show that `preflight`, `stillOurs` and a tick treat a held board as not ours (conductor-tick "Register the webhook", "Tick writes are guarded")
- [ ] 1.3 `status` prints `this server: no (held)` for a held board, with a test (conductor-tick "Status and controls")
- [ ] 1.4 `status --board <url> --check-triggers --read-only` makes the same report and writes no store entry; `--read-only` with `--repair`, or without `--check-triggers`, is refused; the report names a hook recorded as an outstanding owner step as such; tests for each (conductor-tick "Trigger check and missed events")
- [ ] 1.5 The commit of this group holds the built assets. The hint of a hand tick for a board the discovery does not list names access to a repository of the board's owner, not a link, with its test (conductor-tick "Board of another account")

## 2. Smoke run

- [ ] 2.1 Agent kind `smoke` with the result `{ word: string }` in `conductor.types.mts` and `engine.mts`; the templates `smoke.md` and `smoke-again.md`, with a test that the second one does not hold the word (conductor-workflow "Message templates")
- [ ] 2.2 The generator in `src/conductor/smoke.mts` with the four checks in order, stopping at the first failure; unit tests for every scenario of conductor-workflow "Smoke run", for a held board, and for a store entry left by a failed delete
- [ ] 2.3 The definition `project-conductor-smoke`, version 1, in `conductor.mts`; its name in `WORKFLOWS`; `project-conductor/smoke/` among the cache prefixes `remove` deletes; tests that install, check and remove know three workflows and that an unfinished smoke run refuses an install (conductor-workflow "Install command", conductor-tick "Server records only")
- [ ] 2.4 `cli.mjs smoke --board <url>`: fresh key, wait up to 15 minutes, one line per check, exit codes, the not-installed and wait-ran-out cases, usage text; tests with an injected clock (conductor-workflow "Smoke command")
- [ ] 2.5 Rename the two test titles in `lib/messages.test.mts` and the comment in `lib/owner.mts` that name `ask-owner-github` or `conductor-wake`, here and not in the removal, so the installed files need no second install
- [ ] 2.6 `pnpm run build`; `pnpm run test:unit` and `pnpm run build:check` pass

## 3. Onboarding

- [ ] 3.1 Integration test `tests/integrations/project-conductor/onboarding.test.mts`, first red: it reads the onboarding text and checks the step order of board-onboarding "Board held until it is proved", every check of proposal.md list 1 that is kept or changed, no launch line, no rename, no scheduled task, no `request_secret`, that the agent does not run `secret` or `register-hook`, that every `cli.mjs` command and option it names exists in the usage text, that it names neither `run-github.md` nor `triggers-github.md`, and that the settings parser it documents accepts a block with every key of `settings.mts` (`boardThread`, `model.switch` and `conductor: held` among them)
- [ ] 3.2 Rewrite "Onboard a board" in `skills/project-conductor/SKILL.md` and `references/onboarding-github.md` to the board-onboarding delta: any thread, who conducts the board, read-only survey, fields, repositories and keys, discovery, workflow files, held block, secret, smoke run, hooks, activation, skills and report; keep the parts list 1 marks as kept word for word where they still fit, and the headings Preflight, Markers and Trust, which the old references link to; `onboarding-github.md` is self-contained: what it links in `run-github.md` and `triggers-github.md` today moves into it, namely the settings parser, brought to the keys of `settings.mts`, with each gap's owner step, the model resolution as conductor-workflow "Model resolution" has it, the repository facts and the T3 project match. It documents the read-only commands for the states no `cli.mjs` command prints on a held board: the secret file's type, owner and mode, without its value; the store entries `project-conductor/keeper` and `project-conductor/webhook/origin`; this server's environment id; the model resolution; and whether the discovery lists the board. The test of 3.1 checks that each is there
- [ ] 3.3 `references/board-thread.md` says that onboarding may run in the board thread; `references/workflow-triggers.md` gains `--read-only`, registration on a held board, the `smoke` command, the third workflow in its Install section and the `project-conductor/smoke/` prefix that `remove` deletes
- [ ] 3.4 The old conductor's text stays usable until group 7: `run-github.md`, `triggers-github.md` and the sections "Run one wake", "Check the triggers", "Register the webhook" and "Restart a task" are unchanged, and their tests pass; only their link to `onboarding-github.md#conductor-thread` may dangle until then
- [ ] 3.5 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass; commit; push; open a draft pull request whose body says that it is not merged before every live board has moved, and link it to the thread

## 4. Scratch board: forward, back, forward

- [ ] 4.1 Read the state again and record it: unfinished workflow runs, claim and cancel entries, installed files, both live boards' blocks, threads and triggers, the scratch board's facts of design D7. A waiting run of another board is the owner's to answer or cancel: ask, and wait
- [ ] 4.2 Install this branch's build; ask the owner to restart the T3 server; after it, `cli.mjs check` reports no difference and the server lists three workflows
- [ ] 4.3 Prepare the scratch board as design D7 says, with the owner's go for that board
- [ ] 4.4 First move forward by design D6, made with the new onboarding from this branch, with its smoke run; this is the board the acceptance criterion "one board onboarded from this pull request's branch" names
- [ ] 4.5 Move back by design D7, with a timer tick that arrives during the hold and writes nothing for the board, the old triggers made again in the old thread with a secret from the owner, the hook registered for the new URL, and one wake of the old conductor that passes preflight
- [ ] 4.6 Second move forward by design D6, with the draining timer wake of design D7 that makes the timer again; after three tries that miss the window, the integration fixture design D7 describes, and the record says which of the two was used
- [ ] 4.7 Undo the preparation of the scratch board in this order, so no tick starts real work: take the prepared item off, close or delete the prepared milestone, see that the board counts as ended, and only then put the parked items back to Ready; the record is complete for all three moves

## 5. Board #5

- [ ] 5.1 Ask the owner for the go and the board thread, right before the move
- [ ] 5.2 Move `https://github.com/users/raidenyn/projects/5` by design D6, steps 1 to 13
- [ ] 5.3 The trigger check of every repository of the board is recorded, with the events `issues` and `pull_request`; a hook that is still an owner step is named
- [ ] 5.4 The first tick that conducts the board is recorded: the task it started, or that it found nothing to do

## 6. Board #6

- [ ] 6.1 Ask the owner for the go and the board thread, right before the move; then set #31 to Backlog, unassign #190 and set it to In review, as the owner decided
- [ ] 6.2 Move `https://github.com/users/raidenyn/projects/6` by design D6, steps 1 to 13
- [ ] 6.3 The trigger check and the first tick are recorded as in 5.3 and 5.4
- [ ] 6.4 The owner confirms the records of both boards

## 7. Remove the old conductor from `project-conductor`

- [ ] 7.1 Read both live blocks again: neither names an old thread. Otherwise this group does not start
- [ ] 7.2 Write the test map of design D8, one row per test case of the nine retired files, into `test-map.md` in this folder; write a unit test for each behavior that stays and that no test proves yet, and see it pass before its old test goes
- [ ] 7.3 Move the nine files' checks of kept files, except checks of text group 8 removes, which retire with a row in the test map; give `tests/integrations/task-run/care-auto-merge.test.mts` its own path constants; then delete `references/run-github.md`, `references/triggers-github.md`, the nine test files and the fixture of 4.6 when one was written (with its row in the test map), and take `DOC` out of `tests/support/doc-fence.mts`
- [ ] 7.4 `skills/project-conductor/SKILL.md` shrinks to onboarding, installing the workflow and the board thread's duties; `workflow-triggers.md` and `board-thread.md` lose their sentences on a conductor thread; the description, `README.md` and `.claude-plugin/marketplace.json` follow
- [ ] 7.5 `pnpm run check` and `node scripts/skills.mts validate` pass; commit

## 8. Remove the conductor thread from `task-run` and the hooked rule

- [ ] 8.1 Tests first: `tests/integrations/task-run/` checks the task-run-thread delta's text rules (the mapping sentence for "ask in the task's T3 thread" and "phase report", what a missing `Run:` line and a mark without `run` mean, at most 85 lines, none of the removed terms); `care-auto-merge`, `park`, `workflow-run` and `worktree-sync` and the checks moved in 7.3 follow the new text and keep every case that stays
- [ ] 8.2 `skills/task-run/SKILL.md` to the delta: the instruction's fields, Hand-offs as step results, Ask, Waiting, Review refresh, Stops, the description; its `README.md` row and `.claude-plugin/marketplace.json` entry follow
- [ ] 8.3 `references/`: `workflow-run.md` without "When this applies" and "What it replaces" as a replacement of another protocol; `care-github.md` without the entry line, the report, the watch and the routing; `ask-owner-github.md` with Park and the record of a question only; `run-mark.md`, `item-run.md`, `close-run.md` and `follow-up-github.md` without the conductor thread's fields and hand-offs; every link between them resolves
- [ ] 8.4 `.agents/hooked-rules/repo-conductor-run.md` and its example in `skills/agent-harness-hooked-rules/SKILL.md` lose the pull request that T3 watches and stay equal; `tests/integrations/hooked-rules/delivery.test.mts` ("this repository's rules load") asserts the new text: the rule names no pull request watch, and `task-run`'s Waiting names `waiting` for `checks` and no watch command, while its assertions on subagents, polling and the 85 lines stay; when a shipped tool's file changed, its version is bumped and `pnpm run harness:update` run
- [ ] 8.5 The Purpose sections of `openspec/specs/task-run-thread/spec.md`, `board-onboarding/spec.md` and `conductor-tick/spec.md` say what the specs hold after this change
- [ ] 8.6 `pnpm run check` and `node scripts/skills.mts validate` pass; commit

## 9. Proof

- [ ] 9.1 A search of `skills/`, `.agents/`, `README.md`, `.claude-plugin/`, `src/`, `tests/` and `AGENTS.md` for the removed parts (`run-github`, `triggers-github`, `conductor-wake`, `conductor-triggers`, `launch line`, `Run one wake`, `phase-done`, `conductorThread`, `Conductor thread:`, `plan-reported`, `pr-armed`, `item-closed`, `watch_pull_request`, and in any case `conductor thread`, `wake report`, `phase report`, `care report`, `entry line`) is recorded with its output; what is left is only the conductor stop hook's accepted old values with their tests and spec, the sentences on a leftover mark or an earlier version's thread, the mapping sentence of `task-run`, the decision policy's template in `skills/superspec-setup/`, and unrelated uses such as the telemetry "Verify phase report", and the tests that check a removed term is absent, each named in the record
- [ ] 9.2 `openspec archive` in a scratch copy retires `conductor-wake` and `conductor-triggers`, and `openspec validate --specs` passes there; the search of 9.1 over the archived `openspec/specs/` finds only `conductor-phase-stop`'s accepted values, the sentences on an earlier version, the mapping sentence and the "calls no `watch_pull_request`" of `task-run-thread`, its "Skill holds only the protocol" that forbids these terms, the stop values `hooked-rules-delivery` quotes, "Verify phase report" in the telemetry and harness event specs, and scenario names that design D4 keeps
- [ ] 9.3 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass
- [ ] 9.4 The pull request body holds each acceptance criterion of #190 with its evidence, the summary of `move-record.md`, the retired tests with their map, what differs from the task, the effects on board #4 and `raidenyn/line-mcp#133`, and the owner's open steps
- [ ] 9.5 Read both live blocks once more, after the last push and before the pull request is marked ready: neither names an old thread; `cli.mjs check` reports no difference on the server, or the needed install is recorded as an owner step

At finalize, after the archive: write the Purpose of `openspec/specs/conductor-rules/spec.md` in place of the text the archive puts there.

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
