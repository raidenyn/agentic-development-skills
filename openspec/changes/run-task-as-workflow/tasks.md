## 1. Tool skeleton and contracts

- [ ] 1.1 Add `conductor` to `src/build.json` (skill `project-conductor`, no shared files) and create `src/conductor/lib/conductor.types.mts` with the operation, step result, settings, board item and T3 global types (design D1, D2)
- [ ] 1.2 `lib/github.mts`: the async `gh` caller with a time limit and its fake for tests; `lib/server.mts`: T3 home, environment id, `t3 thread show`/`thread list`/`workflow start` callers (design D1, D4)
- [ ] 1.3 `lib/run-key.mts` with tests: run key with the ready stamp, launch key, branch name `<type>/<issue>-<slug>` (spec Run key; design D3)
- [ ] 1.4 `lib/result.mts` with tests: the engine schema shape and per-turn validation, a done with no head included (spec Step result)
- [ ] 1.5 `lib/settings.mts` with tests: today's parser and gaps, plus `boardThread` and `model.switch`, and the server name `server:<id>` (spec Board registration)
- [ ] 1.6 `lib/models.mts` with tests: split, match against a provider snapshot, effort option, the four gaps, command character (spec Model resolution)

## 2. Messages and templates

- [ ] 2.1 Move the fifteen drafts to `skills/project-conductor/templates/`, with the switcher's `t3_thread_wait` call and `ended` field, the answer template's wording and the result rules' hand-off line (design D10)
- [ ] 2.2 `lib/messages.mts` with tests: one-pass render, missing value fails, outside text with `{{…}}` kept; a test that renders each of the fifteen templates (spec Message templates)

## 3. Board reads, claim and guard

- [ ] 3.1 `lib/board.mts` with tests: the re-read query for one issue with its item, the readme and the field ids, parsed into the board item type (design D6)
- [ ] 3.2 `lib/claim.mts` look-before-claiming with tests, one of them with an untrusted edit, one with an existing launch-key thread (spec Look before claiming)
- [ ] 3.3 `lib/claim.mts` claim writes with intent, guard and read-backs, skipping done writes only with an earlier intent, with tests of a stop between two writes and of an assignment made by someone else after look (spec Claim writes)
- [ ] 3.4 `lib/claim.mts` guard and release with tests: guard failures, release limited to the claim log, cancel after writes 1 and 2, an intent with no write, Status moved by the owner, an assignment not in the log, cancel with a thread or with work (spec Guard, Release on cancel)

## 4. Advance, switch, pull request

- [ ] 4.1 `lib/advance.mts` with tests: plan and implement checks, head moved, two change folders, merged terminal route (spec Checks of a done result)
- [ ] 4.2 `lib/switch.mts` with tests: confirmation decision from thread show and read-back, retry decision, changed model (spec Switch with a fresh session)
- [ ] 4.3 `lib/pr.mts` with tests: the care-needed cases and their keys (spec Wait for the merge)

## 5. The run

- [ ] 5.1 `task-run.mts`: the generator of the whole run (claim, plan, routes, switch, apply, wait) and `engine.mts`, `conductor.mts`
- [ ] 5.2 Run tests with a fake driver: the happy path, replay determinism, the four result routes, guard per case (after a wait, an answer, a switch retry, a restart) with nothing more sent or written, a stopped plan turn, settings changed between plan and apply, the merge wait pauses

## 6. Install command

- [ ] 6.1 `lib/install.mts` and `cli.mts` (install, check, remove, start) with a unit test on a temporary folder: files present, a dropped file removed, a differing file reported (spec Install command)
- [ ] 6.2 `pnpm run build`, and `pnpm run build:check` passes with the built output committed

## 7. task-run and the stop hook

- [ ] 7.1 `src/hooked-rules/lib/run-mark.mts`: accept the four `step-*` hand-offs, with tests; bump `src/hooked-rules/tool.json` and run `pnpm run harness:update` (spec conductor-phase-stop)
- [ ] 7.2 `skills/task-run/references/workflow-run.md` and the additions to `SKILL.md`, `run-mark.md`, `ask-owner-github.md` and `follow-up-github.md`, keeping `SKILL.md` at most 85 lines (spec task-run-thread)
- [ ] 7.3 Tests of the skill texts in `tests/integrations/task-run/`: the workflow path's rules (result per step, no watch, no report, no work on a person's message, plain stops, one pull request, follow-up order, failed follow-up write), and the mark command for `run`; the existing tests pass unchanged

## 8. Real run

- [ ] 8.1 Prepare the scratch board and repository (fields, settings block naming this server, `task-run` from this branch as a project skill, one task), install the workflow, and confirm T3 Workflows are on
- [ ] 8.2 Start the run by hand and follow it to the merged pull request; record the run id, steps and times, threads, the switcher and its model, the same thread in the apply turn, the `waiting` turn
- [ ] 8.3 Answer the open questions: restart during an agent step with a board edit while the server is down; sender on both providers; cost of the whole task and of an idle run; record them for the pull request
- [ ] 8.4 Report the guard gaps and any unmet criterion to the owner before opening the pull request (brainstorm 7a)

## 9. Checks

- [ ] 9.1 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
