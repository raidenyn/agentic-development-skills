## Why

A conductor-started task thread can end its turn in the middle of planning or implementing, and nobody notices until a wake finds no report. The run needs a handshake: the thread marks its worktree as a conductor run, and a turn end is held open until the phase is handed off. Every other M2 task builds on it: asking the owner sets `waiting`, the review step reads the review fields, and the closing task switches the predicate on here. A session started by hand must keep its behavior.

## What Changes

- **Run mark.** `task-run` writes `<git dir>/agent-harness/conductor-run.json` in its worktree when a start or apply instruction arrives, and records its hand-offs (`plan-reported`, `pr-armed`) in its `handoff` field. The value `waiting` is defined for the predicate; its writer comes with asking the owner (task `…/2`).
- **Stop predicate `conductor-phase-open`** in the hooked-rules tool. In the main context with no background work it blocks a turn end once per phase while the worktree's run mark has `handoff: null`, joined with the finalize predicate's block, and released as that one is. Without a mark, or with a hand-off set, it passes and records nothing. Switched on per repository through `"hooked-rules": {"stops": [...]}`; nothing is switched on in this repository.
- **`task-run` trimmed to the handshake.**
  - From: plans and implements "with every owner stop" of the repository's process, restating steps.
  - To: holds the fields table, its rules, the run mark, the phase report and the resume from files, and for planning and implementing says to follow the schema's steps and `openspec/decision-policy.md`. A task file counts as brainstorming's design approval in a conductor run.
  - Impact: non-breaking for the conductor; the report line is unchanged.
- **Conductor instructions** gain `Review model: <cell>` and `Review rounds: <n>` after `Conductor thread:`, in both the start and apply texts. Additive.
- **Docs and release.** The hooked-rules skill documents the predicate with an example rule `repo-conductor-run.md`; the hooked-rules `tool.json` version is bumped and `pnpm run harness:update` run.

## Capabilities

### New Capabilities
- `conductor-phase-stop`: the run mark as the predicate reads it, the `conductor-phase-open` predicate, its once-per-phase block, record and release.

### Modified Capabilities
- `openspec-stop-reminder`: two known predicates instead of one; the once-per-phase finalize block is scoped to its own predicate; one turn-end block joins every switched-on predicate's part, with one release for all its records.
- `task-run-thread`: the run mark and its hand-offs, plan and implement by the schema and the decision policy (implement through the schema's ship flow to the armed pull request), task file as design approval, the review lines copied into the mark.
- `conductor-wake`: the start and apply instructions name the review model and review rounds.

## Impact

- Code: `src/hooked-rules/` (new `lib/run-mark.mts`, `lib/stops.mts` exports, `stops-config.mts`, `session.mts` and its types, `deliver.mts`, `handler.mts`, `handler.types.mts`, tests), `tool.json`; the generated `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/` copies.
- Specs: the `task-run-thread` Purpose sentence is updated to the ship-flow endpoint during apply.
- Skills: `skills/task-run/SKILL.md`, `skills/project-conductor/references/run-github.md`, `skills/agent-harness-hooked-rules/SKILL.md`.
- No new dependency, no settings key, no change to the phase report line.
