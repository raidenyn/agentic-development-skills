## Context

The decisions and their evidence are in `brainstorm.md` and `spike.md`. The child bookkeeping is `opencode-children.mts` over the shared `State`; `opencode-hooks.mts` applies host events to it, and `opencode-dispatch.mts` lists a root's children at its turn end.

## Goals / Non-Goals

**Goals:**

- A child the host still holds as a running job is active for `backgroundIds`, `launch` and `finishedIds`.
- The declared version, the header and the skill say 2.7.0, and the notes state the Code Mode decision.

**Non-Goals:**

- A tool kind or an event for one Code Mode request.
- A change of `background`, of the event fields, or of `superspec-guards`.
- Children that a subagent started: the guard closes those at their own turn end by its own rule.
- Pinning the new release into `.agents/harness/`; that follows a release.

## Decisions

- **State:** `State.jobs: Set<string>` holds the child session ids whose subagent job is `running`.
- **Event:** `experimental.job.updated` carries no `data.sessionID`, so `onEvent` handles it before its session check and returns. It passes `data.info` to `noteJob`. Only `kind: "subagent"` with a `childSessionID` counts. `running` adds the child. Any other status removes it and delivers its withheld ids if the child is not active for another reason.
- **Active:** `isActive` is running, or settling, or in `jobs`. `listedChildren` uses `isActive` in place of its own copy of the condition. `background()` is unchanged.
- **Settling ends:** `settle` drops the settling mark and delivers withheld ids only when the child is no longer active, so a child that waits keeps them withheld.
- **Failure:** `session.execution.failed` and `interrupted` drop the job mark before `settle`, so the existing rule that they deliver the id holds whatever job event follows.
- **Continued child:** on the live host the `tool.after` of a call that continues a finished child runs before the adapter receives the child's new `running` job (about 6 ms). The `tool.before` of such a call therefore drops the child's `idle` mark, so the launch result marks it running by the same rule as a new child.
- **Order:** the host sends the notice and the end of the job usually about 1 ms apart and up to about 50 ms under load, in either order. A notice first is queued as withheld and delivered at the job's end; a job end first leaves nothing queued, and the notice is queued as delivering.

Constraints: the "Constraints" list of the Outcome in `brainstorm.md`.

## Risks / Trade-offs

- [The event is named experimental and may change] → the adapter then behaves as on 2.4.1; the version table and `spike.md` say what to check again.
- [A child that leaves a non-persistent server running stays listed, and the writable-child guard holds the next writer] → the host itself reports that child as running, and the job ends when the server is stopped or the job is cancelled.
- [A plugin reload loses the set] → the same as the rest of the child bookkeeping today.
- [A failing child was not observed live] → the failure rule above does not depend on the job event, and a unit test covers it.
