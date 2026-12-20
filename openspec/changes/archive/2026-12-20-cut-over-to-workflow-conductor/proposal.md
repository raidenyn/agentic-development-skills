## Why

Two conductors exist side by side: the old one, a model thread per board that is woken by two scheduled tasks, and the T3
workflows that tasks 1 to 3 of the RFC built. Onboarding still sets up only the old one, and the skills, the specs and the
tests carry both protocols. The workflow has run its pilot board since task 2 and now covers every kind of run (#189).
This change makes it the only conductor: onboarding registers a board on it, the live boards move, and the old parts go.
It is the last task of the RFC (issue #190).

## What Changes

The order inside the pull request is fixed: onboarding, then the move of the live boards, then the removal.

**Onboarding**
- From: a run in a new thread that starts with a launch line; that thread is renamed and becomes the conductor, with two
  scheduled tasks and a secret given through `request_secret`.
- To: a run in any thread, given the board URL. It installs the workflows with a keeper folder (`install --project`),
  checks that the server's discovery can find the board, writes a settings
  block that names the board thread and is held (`conductor: held`), has the owner write the secret file in their
  terminal, makes a smoke run, has the owner register the hooks in their terminal (the hook URL holds a token, so it
  never enters a thread) and checks them, and then activates the board by writing `conductor: server:<environment id>`.
- Reason: the RFC's Board registration and Platform risk decisions.
- Impact: **breaking** for a person who types the launch line to get a conductor thread. Every check of today stays.

**Smoke run**
- New command `cli.mjs smoke --board <url>` and a small workflow `project-conductor-smoke`. It exercises the workflow
  store, an agent turn with a checked result and a second turn in the same thread. It writes nothing to the board.

**Held board**
- New value `conductor: held`: no conductor acts on the board. `register-hook` accepts a held board.

**Live boards**
- Boards #5 and #6 move, in that order, each after the owner says go. Moving back is tried once, on a scratch board.

**Removal (breaking)**
- The wake procedure, the launch line, the wake report, the two scheduled tasks and the `task-run` path that served a
  conductor thread are removed. The rules the workflow still cites from `conductor-wake` move to `conductor-rules`; what
  it cites from `conductor-triggers` is written into `conductor-tick`, which already states nearly all of it.

**Texts that name the old way to ask or report, and stay**
- `openspec/decision-policy.md`, its template in `skills/superspec-setup/references/`, and the Superspec copy
  (`schema.yaml`, `procedures/batch.md`) say "ask in the task's T3 thread as `task-run` says" and "`task-run`'s phase
  report". They are not changed: the policy has copies in other repositories and the Superspec files come from the fork.
  `task-run` says what both mean now: return the `question` result, return the `done` result.

### List 1: the onboarding checks of today

From `openspec/specs/board-onboarding/spec.md`; the steps are in `skills/project-conductor/SKILL.md` ("Onboard a board")
and `skills/project-conductor/references/onboarding-github.md`.

| Check | Requirement | After |
|---|---|---|
| Survey, plan, agreement, dry run | Survey before any write; …: writes after agreement | kept |
| `gh` login, scope, readable board | none; `onboarding-github.md` › Preflight | kept |
| One conductor per board | One conductor per board; …: settings block | changed: reads the block, not thread titles |
| Run fields and their options | Run fields on the board; Field names match exactly | kept |
| Settings block | Settings block in the board readme; …: writing the block | changed: `boardThread`, `model.switch`, `held`, server |
| Every model line resolves; the owner confirms the implement model | Settings block …: writing the block; `onboarding-github.md` › Models | changed: the workflow's resolver, and `model.switch` too |
| Task keys | Missing task keys are added (and its part); Malformed markers; Which board items are keyed; Slugs and numbers of a new key | kept |
| Trust and re-check | Only trusted bodies are keyed; Re-check before keying | kept |
| Approval rule | Approval rule | kept |
| T3 project and push per repository | Repositories of the board | kept |
| Secret | Webhook secret from the owner; …: repeat run | changed: a file the owner writes |
| Hook registration and its check | Webhook secret from the owner; `conductor-triggers` | changed: `register-hook` and `--check-triggers` |
| Skills at account level | Skills confirmed at account level | kept |
| Report and repeat run | Report and repeatability | kept |
| Launch line, thread rename | …: launch line; The onboarding thread becomes the conductor | removed, as the RFC says |

### List 2: the live boards

Server for both: environment id `ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3`.

| Order | Board | Old conductor thread | Old triggers |
|---|---|---|---|
| 1 | https://github.com/users/raidenyn/projects/5 "Unified Agent Harnes" | `fc3e6c31-53c0-48a8-9a7c-fbbfe00a094e` | `scheduled-task:cb3b549c-fb46-4657-8fdf-98e934495240`, `scheduled-task:31eb5539-62bd-464d-ad1c-b3350f28b474` |
| 2 | https://github.com/users/raidenyn/projects/6 "Automated Project Execution" | `7e87be6f-9e5e-46b0-877f-fab7eb06f402` | `scheduled-task:67ee08af-9a2e-4292-aeea-6181540d3050`, `scheduled-task:66f2e1ce-0fc3-49e7-942d-5a378dfd309d` |

All four triggers were disabled when this was written. Not moved, by the owner's decision of 2026-12-17: board #4 "Bank
MCP", whose block names an archived conductor thread. Its repository is onboarded separately. The repository webhooks
registered here are those of `raidenyn/agentic-development-skills`, an owner step too, because the agent is not an admin
there: the check reports it as confirmed by the owner and not verified. Board #5 also holds one open item of
`raidenyn/line-mcp` (#169, Backlog): its hook is recorded as an owner step, and the timer covers that repository meanwhile.

### List 3: what exists only for the old conductor

Files removed:
- `skills/project-conductor/references/run-github.md`
- `skills/project-conductor/references/triggers-github.md`
- in `tests/integrations/project-conductor/`: `attempt-print`, `judge`, `launch-line`, `parked`, `plan-item`,
  `planning-item`, `refresh`, `restart-recovery` and `switch-care` (`.test.mts`); their checks of kept files move first

Files that shrink:
- `skills/project-conductor/SKILL.md`: Run one wake, Check the triggers, Restart a task, Register the webhook, the wake
  report and the launch line
- `skills/project-conductor/references/onboarding-github.md`: Conductor thread, the rename, the secret card, the triggers
- `skills/project-conductor/references/board-thread.md` and `workflow-triggers.md`: the sentences on a conductor thread
- `skills/task-run/SKILL.md` and `references/`: `ask-owner-github.md`, `care-github.md`, `run-mark.md`, `item-run.md`,
  `close-run.md`, `follow-up-github.md`, `workflow-run.md`
- `tests/integrations/task-run/`: `care-auto-merge`, `park`, `workflow-run`, `worktree-sync` (`.test.mts`);
  `tests/support/doc-fence.mts` loses its `DOC` constant; `tests/integrations/hooked-rules/delivery.test.mts` asserts the
  new waiting texts
- `.agents/hooked-rules/repo-conductor-run.md` and its example in `skills/agent-harness-hooked-rules/SKILL.md`: the wait on
  a pull request that T3 watches
- `README.md` and `.claude-plugin/marketplace.json`: the two skills' descriptions

Spec requirements removed and not moved:
- `openspec/specs/conductor-wake/spec.md`: Wake procedure exists; Wake message (and its part); Model selection options as
  an object; Model switch read-back accepts both forms; Parallel limit; Claim order: thread launch and failures; Which
  reports are judged (and its part); Blocked items are not advanced; Answer order; Stop for a foreign sender or a wrong
  attempt; Already handled; Act on a matching plan report (and its part); Not idle yet; Other mismatches and report only;
  Wake report (and its two parts); The wake checks its own identity; Wake order; Restart a task: report; Drop reports
  from an earlier attempt; Start instruction: attempt; Start instruction: review lines; Apply instruction: leading command; Care on a matching implement report; Switch decision fence;
  Half-done switch found for an implement report; Stuck threads: reports come first; Restart decision fences; Parked
  message (and its two parts); Parked fences; Refresh the review model of a planning run; Refresh only a working thread;
  Refresh message; Refresh fence; Item run reports are reported only
- `openspec/specs/conductor-triggers/spec.md`: every requirement. `conductor-tick` already states, or gets, what still
  holds: registering a hook, the trigger check, the missed event and the end of the board
- `openspec/specs/board-onboarding/spec.md`: Skill and procedure exist: launch line; The onboarding thread becomes the
  conductor; Webhook secret from the owner: earlier reports; One conductor per board (and its part), whose check lives on
  in the new "Who conducts the board"
- `openspec/specs/task-run-thread/spec.md`: Phase report after planning; Care entry after arming; Care report line; Care
  calls made once by the thread; Messages told apart in a conductor run; Routing a turn in a conductor run; Turn routed
  by the entry line; Care reached from a pull request wake; Ask the owner in the task thread: label, …: mark and
  hand-off; Go on after the owner's answer (and its three parts); Wait by ending the turn: pull request without the
  watch, whose rules on required checks go into "Wait by ending the turn: pull request"; Hand-started sessions do not
  report care

The design maps each removed requirement whose behavior lives on to the requirement that holds it now.

## Capabilities

### New Capabilities
- `conductor-rules`: the board rules the tick and the task run apply: preflight, Ready, trust, claim and release order,
  Repair, Settle, stuck threads, restart, parked items and the content of the instructions.

### Modified Capabilities
- `board-onboarding`: registers a board on the workflow, with staging, the secret file, a smoke run and activation.
- `conductor-workflow`: the `held` value, the smoke workflow and its install, citations of `conductor-rules`, and the
  question comment's form and label safeguards stated there, not by reference to `ask-owner-github.md`.
- `conductor-tick`: citations of `conductor-rules`; the hook, trigger and end-of-board rules stated in full;
  `register-hook` on a held board.
- `task-run-thread`: the workflow run is the only conductor run. Every requirement that stays and cites a removed one is
  modified, among them "Hand-offs recorded in the mark", "Implement from the saved files", "Care turn", "Auto-merge off for
  an unreviewed head" and "Workflow run told apart by its Run line".
- `hooked-rules-delivery`: the conductor rule's text on waiting.
- `conductor-wake`: removed. What the workflow still needs is in `conductor-rules`.
- `conductor-triggers`: removed. What still holds is in `conductor-tick`.

## Impact

- **Code:** `src/conductor/` gains the smoke workflow and command; `hooks.mts` and `settings.mts` learn `held`; `status --check-triggers` gets a `--read-only` form. The built
  files under `skills/project-conductor/assets/conductor/` are regenerated. The conductor has no tool version to bump.
- **Skills:** `project-conductor`, `task-run` and one example in `agent-harness-hooked-rules`, as list 3 says. Their installed copies change at the next release.
- **The server:** the branch's build is installed on it for the moves. If this change is abandoned, main's build is
  installed again and main's old files are still usable.
- **Owner steps:** the secret file if it does not exist, repository hooks where the agent is not an admin, the go before
  each move, and the removal of the old hooks, whose URLs stop working when the old triggers are deleted.
- **Board #4:** after the merge its old protocol exists only in the git history. It has to be onboarded again before
  `raidenyn/line-mcp#133` or any other task of it can be conducted.
- **Dependencies:** none added.
