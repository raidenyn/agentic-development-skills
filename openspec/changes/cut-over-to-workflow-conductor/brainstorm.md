## Design Summary

Input: the task file in issue #190 (`workflow-conductor/conductor-as-workflows/4`) and the accepted RFC
`openspec/design/archive/2026-12-workflow-conductor/rfc-run-the-conductor-as-t3-workflows.md`. The task file is this
brainstorm's design approval. What it left open is decided below.

Today two conductors exist side by side. The old one is a model thread per board: it is woken by two T3 scheduled tasks
and follows `skills/project-conductor/references/run-github.md`. The new one is the T3 workflows `project-conductor-task`
and `project-conductor-tick`; a board belongs to it when its settings block says `conductor: server:<environment id>`.
Onboarding still sets up only the old one.

This change, in one pull request and in this order:

1. **Onboarding** installs the workflows, writes a block that names the server and the board thread, has the owner write
   the secret file, makes a smoke run, and only then activates the board. Every check of today stays.
2. **The live boards move**: board #5, then board #6, each after the owner says go for that move. Moving back is written
   down and tried once, on a scratch board, before the first live move.
3. **The old conductor is removed**: its procedure, its triggers, its launch line, its wake report, the `task-run` path
   that served it, its tests and its two specs.

## Alternatives Considered

### How a board is held while it moves

#### Alternative A: `conductor: held` in the settings block
- **Approach**: set the block's `conductor` to a value that is neither a thread id nor this server.
- **Pros**: both writers already refuse it, Repair and Settle included: the old wake stops at "The wake checks its own
  identity", the tick at `preflight.mts` (`conductor !== "server:<id>"`). One visible edit, nothing on the server.
- **Cons**: while held, nobody repairs or settles a claim, so a claim found under the hold means putting the block back.

#### Alternative B: `maxParallel: 0`, or pausing the tick
- **Approach**: stop starts only.
- **Pros**: the old conductor could still settle a claimed task.
- **Cons**: 0 is not a valid `maxParallel`, so it is a settings gap with its own effects; Repair and Settle still write,
  which the task's "no conflicting write" proof forbids; pausing the tick stops the other boards of the server too.
- **Why not chosen**: it does not give one writer.

### How the old specs are retired

#### Alternative A: move the living rules to a new capability, remove both old ones
- **Approach**: `conductor-tick` and `conductor-workflow` cite about fifty requirements of `conductor-wake` "as written
  there". Those move to a new capability `conductor-rules`, reworded from wake to tick. What the tick cites from
  `conductor-triggers` it nearly states itself, so that is written into `conductor-tick`. Both old specs are removed whole.
- **Pros**: no spec of a removed thing remains; the citations stay citations, so the tick's behavior is not restated.
- **Cons**: a long delta, most of it moved text; needs `retire_capabilities: true` for the archive.

#### Alternative B: keep `conductor-wake`, slimmed
- **Pros**: the smallest delta.
- **Cons**: a spec named after the removed wake stays the source of the tick's rules, and the task asks that a search
  finds no reference to the removed parts in the specs.
- **Why not chosen**: it fails that criterion.

#### Alternative C: write the rules into `conductor-tick`
- **Pros**: one spec to read.
- **Cons**: every citing requirement must be rewritten by hand, with a real risk of changing behavior by accident; the
  file would pass 1,800 lines.
- **Why not chosen**: more risk, no gain.

### What the smoke run does

#### Alternative A: a third, small workflow
- **Approach**: `project-conductor-smoke`, started by `cli.mjs smoke --board <url>`: one code step that writes and reads
  a store entry, one agent turn with a checked result, a second turn in the same thread.
- **Pros**: exercises the parts of the Labs API the conductor depends on (steps, store, agent thread, model, timeout,
  checked output) without touching the board.
- **Cons**: one more workflow to install.

#### Alternative B: run one tick for the held board
- **Pros**: no new code.
- **Cons**: a tick leaves a held board alone, so it would prove nothing about agent turns.
- **Why not chosen**: it would not catch the platform break the RFC wants caught.

## Agreed Approach

Alternative A in each case. `held` gives one writer with code that already exists on both sides. A new capability gives
the living rules a home that outlives the old conductor. The small workflow tests the platform and nothing else.

## Key Decisions

Decisions of the owner (2026-12-17, in this thread):

- **Live boards**: board #5 "Unified Agent Harnes" first, then board #6 "Automated Project Execution". Board #4 "Bank
  MCP" is left for later and is not part of this change.
- **Timing**: each board moves after the onboarding part of the pull request passes its checks, and the agent asks right
  before each move.
- **`raidenyn/line-mcp#133`** is out of scope. Other repositories are onboarded separately.
- **Before board #6 moves**, #190 is unassigned and set to `In review`, and #31 is set to `Backlog`, so that the old
  conductor's claim check finds nothing and neither item is started by the proof tick.

Decisions taken from the task file and the code:

- **Order of one move**: save the old block; hold; no item claimed; delete the two old triggers; the old thread's running
  and queued wakes have ended; no item claimed, again; the triggers are still absent (else delete, drain and check again);
  write the new block, still `held`; smoke run; register and check the webhooks; activate, which ends the hold; one tick
  recorded. The task file lists "names this server" before the hooks and "the hold ends" after them. With `held` those two
  are one write, so the hooks come first and nothing can start before they are right.
- **A claim found under the hold** puts the old block back, lets the old conductor finish, and the move starts again.
- **Moving back** is tried on the agent-owned board "task-run scratch", before board #5 moves. There the agent is an
  admin of the repository, so the owner's part is small. The same board serves as the board onboarded from this branch and
  as the place of the "draining timer wake makes the timer again" case.
- **The move procedure** lives in this change's folder as `move-record.md`, not in the shipped skill: it has no use after
  the removal.
- **`task-run`** loses the conductor-thread path. The workflow path becomes the only conductor run.
- **Webhook events** stay `issues` and `pull_request`, as task 3 left them.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — it changes eight capabilities
- No breaking spec change: fails — it removes two capabilities and the launch line
- No migration: fails — live boards move from one conductor to the other
- Small work (8 or fewer checkboxes): fails — the work is one large pull request
- No sensitive area: fails — it handles the webhook secret and the hook registration

## Decided without you

- Review mode: `per-artifact`, by the criteria above.
- Hold: `conductor: held` in the settings block. The tick needs no change for it. `register-hook` gets one: it accepts a
  held board, so that the hooks are right before the board is activated. Onboarding stages a new board the same way.
- The decision policy, its template and the Superspec copy keep their wording ("ask in the task's T3 thread as `task-run`
  says", "`task-run`'s phase report"); `task-run` maps both to the step result. Copies in other repositories need that
  mapping anyway.
- Specs: the living rules move to the new capability `conductor-rules`; `conductor-wake` and `conductor-triggers` are
  retired with `retire_capabilities: true` in this change's `.openspec.yaml`. Without that flag `openspec archive` stops
  on a spec with no requirement left (tried in a scratch project with OpenSpec 2.3.0).
- Smoke run: a third workflow `project-conductor-smoke` and the command `cli.mjs smoke`. The RFC asks for the smoke run
  and leaves its form open.
- A board whose block still names an old conductor thread is refused by onboarding until no item is claimed and that
  thread's triggers are gone. Board #4 will need this later.
- The conductor stop hook (`conductor-phase-stop`) keeps accepting the old `handoff` values. Removing them would be a
  second, unrelated tool release, and a mark left by an old run must not block a turn.
- Assumption in the task that did not hold: "every live board" was read as every board with an old block. The owner named
  two. Board #4's block will still name its archived old thread when this merges; its old protocol is then gone from the
  main branch. The pull request says so.
- Apply: the draining timer wake is proved by an integration fixture with no live try, because skipping the old hooks put both
  repositories on the owner-steps line, so the automatic check could not fire. The fixture was retired with the removal.
- Apply: the owner's restart now checks the old worktree before the claim reset, as the spec says; it also stops on a
  worktree ahead of the remote head, which the spec does not name, because the launch would refuse it after the reset.
- Apply: `status` names a blocked item it cannot read; the hand tick's "not listed" hint says "may not find".
- Apply: the agent deleted one stale claim entry (closed pilot task `conductor-workflow-scratch#25`) so the install could
  run. The plan leaves that to the owner; the value is saved in `move-record.md`.

## Open Questions

None that block planning. Two answers come at the time of a move, and each is asked then: the go for that move, and which
T3 thread becomes the board thread.
