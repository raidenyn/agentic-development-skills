## 1. Tool skeleton and contracts

- [ ] 1.1 Add `conductor` to `src/build.json` (skill `project-conductor`, no shared files) and create `src/conductor/lib/conductor.types.mts` with the operation (`name`, `step`, `owned`, `agent`, `ask`, `wait`, `prWait`, `sleep`, `stop`), step result, switch result, ledger, settings, board item and T3 global types (design D1, D2, D6)
- [ ] 1.2 `lib/github.mts`: the async `gh` caller with a time limit, one decoder per call (business states as data, transport failures thrown), error redaction to 300 characters, and its fake for tests; `lib/server.mts`: T3 home, environment id, `t3 thread show`/`thread list`/`workflow list`/`workflow store list`/`workflow start` callers (design D1, D2, D14; spec Journal holds no secret)
- [ ] 1.3 `lib/run-key.mts` with tests: run key with the ready stamp and the canonical `nameWithOwner`, launch key, branch name `<type>/<issue>-<slug>` (spec Run key; design D3)
- [ ] 1.4 `lib/result.mts` with tests: the task and switch schema shapes, per-turn validation, a done with no head, a null read-back (spec Step result)
- [ ] 1.5 `lib/settings.mts` with tests: today's parser and gaps, plus `boardThread` and `model.switch`, and the server name `server:<id>` (spec Board registration)
- [ ] 1.6 `lib/models.mts` with tests: split, instance name check, match against a provider snapshot, effort option, `t3:default`, the four gaps, command character (spec Model resolution)

## 2. Messages and templates

- [ ] 2.1 Move the fifteen drafts to `skills/project-conductor/templates/` with the changes of design D10: the switcher's repeated `t3_thread_wait`, `ended` and model-selection-only read-back; `fresh-session.md` with `Run:` and `Switch:` field lines; `continue.md` and `answer.md` naming `task-run` and the hand-off reset; the answer wording; the result rules' hand-off line and channel signal command
- [ ] 2.2 `lib/messages.mts` with tests: one-pass render, missing value fails, outside text with `{{…}}` kept; a test that renders each of the fifteen templates (spec Message templates)

## 3. Board reads, ledger, claim and guard

- [ ] 3.1 `lib/board.mts` with tests: the re-read query for one issue with its item (Status `updatedAt` included), the readme, the field ids, the repository's default branch and push permission, parsed into the board item type (design D6)
- [ ] 3.2 `lib/claim.mts` look before claiming and the claim facts, with tests: untrusted edit, archived item, Planning item, plan item, stamp mismatch, missing `model.switch`, `origin` case, existing launch-key thread (spec Look before claiming)
- [ ] 3.3 `lib/claim.mts` owned-write checks and the transition table, with tests: before-state writes, target with intent skips, target without intent stops, an intent with no write retried, admission run again in `claim-assign` with its recovery case (spec Owned writes, Claim writes)
- [ ] 3.4 `lib/claim.mts` expected snapshot and guards, with tests: the latest transition wins, the current field's two states, a guard after `phase-implement`, a closed issue after implement taking the merged route, a server change, the turn guard rendering its brief (spec Guard before every write and turn)
- [ ] 3.5 `lib/ledger.mts` release decision and resume, with tests: no acquired field, a kept claim before and after the baseline, the Status exception, each started write at target, at before-state and elsewhere, the renewed stamp at whole seconds with skew, a read error, a closing pull request with no branch (spec Release on cancel)

## 4. Advance, switch, pull request

- [ ] 4.1 `lib/advance.mts` with tests: plan and implement checks, head moved, two change folders, the merged route by head and the merged-from-wait route by identity, `pr-find` selection with two matches (spec Checks of a done result, Result routes)
- [ ] 4.2 `lib/switch.mts` with tests: attempt id, confirmation from the switcher result, thread show and read-back, idle fallback with `pendingRequestCount`, an earlier attempt's `ready`, retry decision, a model changed after `phase-implement` (spec Switch with a fresh session)
- [ ] 4.3 `lib/pr.mts` with tests: the `gh pr checks --json` bucket decoder with captured outputs, the two "no checks" diagnostics, terminal states first, the care-needed cases and their keys, the comment cut-off excluding the agent (spec Wait for the merge)

## 5. The run

- [ ] 5.1 `task-run.mts`: the generator of the whole run (look, facts, claim, plan, routes, switch, apply, wait) with unique names and the run-wide question counter; `engine.mts` with the `owned` step and the ledger, channel waits and the thread handle; `conductor.mts` with `onEnd`
- [ ] 5.2 Run tests with a fake driver: the happy path, replay determinism, the four result routes, a wait renewed on its channel, guard per case (after a wait, an answer, a switch retry, a restart) with nothing more sent or written, a stopped plan turn, settings changed after the confirmation, the merge wait pauses, a merge during a question, `onEnd` on each outcome

## 6. Install command

- [ ] 6.1 `lib/install.mts` and `cli.mts` (install, check, remove, start) with unit tests on a temporary folder: files present, a dropped file removed, a differing file reported, refusal with an unfinished run or a ledger entry, `start` building the key from the item it reads (spec Install command)
- [ ] 6.2 `pnpm run build`, and `pnpm run build:check` passes with the built output committed

## 7. task-run and the stop hook

- [ ] 7.1 `src/hooked-rules/lib/run-mark.mts`: accept the four `step-*` hand-offs, with tests; bump `src/hooked-rules/tool.json` and run `pnpm run harness:update` (spec conductor-phase-stop)
- [ ] 7.2 `skills/task-run/references/workflow-run.md` and the pointer in `SKILL.md` (at most 85 lines, the conductor-run test unchanged), the `run` field and `step-` hand-offs in `run-mark.md`, and one line each in `ask-owner-github.md` and `follow-up-github.md` (spec task-run-thread; design D12)
- [ ] 7.3 Tests of the skill texts in `tests/integrations/task-run/`: the workflow path's rules (replaced requirements, result per step, no watch, no report, no work on a person's message, the first message and the fresh-session message, plain stops, the fix bound and park returning `question`, one pull request, follow-up order, failed follow-up write), and the mark command for `run`; the existing tests pass unchanged

## 8. Real run

- [ ] 8.1 Prepare the scratch board and repository (fields, settings block naming this server with `model.switch`, `task-run` from this branch as a project skill for both providers, one task), make sure no thread of the scratch project is titled with the run's launch key (a spike left one), install the workflow, and confirm T3 Workflows are on
- [ ] 8.2 Start the run by hand and follow it to the merged pull request; record the run id, steps and times, threads, the switcher and its model, the same thread in the apply turn, the `waiting` turn
- [ ] 8.3 Answer the open questions: restart during an agent step with a board edit while the server is down; sender on both providers; cost of the whole task and of an idle run; record them for the pull request
- [ ] 8.4 Report to the owner before opening the pull request: the guard gaps (brainstorm 7a), the issue copy and `blocked` left to task 2, any sender limit, and any unmet criterion; have the owner confirm the real-run record

## 9. Checks

- [ ] 9.1 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
