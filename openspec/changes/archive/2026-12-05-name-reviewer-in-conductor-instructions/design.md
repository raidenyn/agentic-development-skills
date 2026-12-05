## Context

The conductor (`skills/project-conductor`) launches a task thread with the start instruction and, after
the model switch, sends the apply instruction (`references/run-github.md`, Instructions). Both carry the
board's review cell only as a field, `Review model: <cell>`, which `task-run` copies into the run mark's
`reviewModel`. The Superspec schema at `80a310b` (installed on this branch) chooses the reviewer in this
order: the owner's instruction in the task thread, then the run mark's cell, then the session's own
model. In #108 the agent read the field as not applying. In manual sessions the owner writes "Use
<model> for review." and it works.

## Goals / Non-Goals

**Goals:**
- Both instructions end their first line with `Use <cell> for review.` when the board has a review cell.
- `task-run` names that sentence as the owner's reviewer instruction.

**Non-Goals:**
- A launcher, a review record or a Preflight check (owner, 2026-12-05).
- Any change to the schema, the run mark's fields or the hooked-rules code.

## Decisions

- **Sentence on the first line, not a body line.** The owner's example puts it right after the command,
  the place a person types it. A body line would read like one more field, which is the form misread in
  #108.
- **Start line: appended after the existing sentence; apply line: after a `.`.** The start line already
  ends with a sentence; the apply line is a bare command, so it gets `. Use … for review.`
- **The cell as written.** The wake copies `model.review` and resolves nothing, as today. The Review rule
  routes a three-part cell from the owner's instruction the same way as a run-mark cell.
- **Scoped to the phase, and the owner's own words win.** The sentence covers the reviews of the phase it
  starts (`planning reviews`, or `apply reviews` and the `head review`), so a cell changed on the board between
  the phases takes effect at the switch. A reviewer the owner writes in the thread wins over it, also
  one written during planning and already listed, so a fresh apply session does not let the newer conductor
  line override the owner (the Review rule otherwise takes the newest listed line).
- **Left out for `none`.** A missing line and a written `model.review: none` both mean no review cell (the
  settings parser returns `none` as written). No sentence means the session's own model, as the Review rule's last step says;
  writing "Use none for review." would be an instruction no rule defines.
- **The `Review model:` field stays.** `task-run` writes it into the run mark; dropping it would change the
  run mark's contract. Both carry the same cell; the sentence, as the Review rule's first source, decides.
- **No code change.** `promptSkill` in `src/hooked-rules/lib/deliver.mts` (used by `session.mts`) reads only the leading skill name,
  and Switch matches only `Launch key:` and `Head:`; text after the command is safe.

## Risks / Trade-offs

- [A thread still reads the field instead of the sentence] → the sentence is the Review rule's first
  source and `task-run` names it; the field carries the same cell, so either way the same reviewer runs.
- [On OpenCode, `$task-run.` might not resolve as a skill mention with the `.` attached] → the start line
  already puts `:` straight after `$task-run`; the apply instruction's body still says to load `task-run`.
  The PR body asks the owner to check, on the first conductor run on OpenCode after the merge, that the
  apply phase loaded `task-run`; a failure there is a follow-up issue.

- [A `model.review` that is not a three-part cell, such as `Opus-5.5` or `openai/gpt-6.2-sol`] → the run
  mark takes its default for it, while the sentence is routed by the Review rule's step 1 as written, which
  may differ; a reviewer that cannot start falls back to the session's model and is listed. The wake still
  does not validate the review cell (non-goal).

## Migration Plan

None. Threads already running keep their instructions; the next launch or switch carries the sentence.
Rollback is reverting the text.

## Open Questions

None.
