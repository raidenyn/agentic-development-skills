## Design Summary

Input: raidenyn/agentic-development-skills#145, as rewritten by the owner on 2026-12-05. Also closes #147:
this branch's first commit installs the Superspec fork commit `80a310b`.

### Intent

In #108 every review ran on a model other than the board's review cell. The conductor passed the cell
only as the `Review model:` field of its instructions, and the agent read it as not applying. Manual
sessions do not have this problem: the owner names the reviewer in the thread ("Use Fable for review"),
and the Review rule of the schema at `80a310b` takes a reviewer the owner names in the task thread first,
before the run mark's cell and the session's own model, and says host routing files never override it.

The conductor should say it the same way the owner does: a plain sentence in the instruction that starts
each phase.

### Goals

- The conductor's start and apply instructions end their first line with `Use <cell> for review.`,
  `<cell>` being the settings block's `model.review` cell as written. With `model.review` `none` (or no
  such line) the sentence is left out and the session's own model reviews.
- `task-run` says that sentence is the owner's reviewer instruction for the Review rule.
- The repository runs the Superspec schema at `80a310b` (already committed on this branch).

### Non-goals (owner, 2026-12-05)

- A review launcher command: the schema already states the reviewer choice and the host recipes.
- A machine-readable review record or a check of when a review starts.
- A Preflight check of the review cell.
- Any change to the fork's schema.

### Anti-goals

- A second, different statement of the reviewer: the sentence and the `Review model:` field always carry
  the same cell.
- Breaking Switch's lookup of the apply message or the hooked-rules detection of the apply command.

### Constraints

- Switch finds the apply message by its `Launch key:` and `Head:` lines; they stay exactly as they are.
- `hooked-rules` arms the apply flag from the prompt's leading skill name only
  (`promptSkill` in `src/hooked-rules/lib/deliver.mts`, used by `session.mts`), so text after the command on the first line is safe.
- The `Review model:` and `Review rounds:` fields stay: `task-run` writes them into the run mark, and the
  Review rule reads the run mark's `reviewRounds` for the cap.

## Alternatives Considered

### Alternative A: A review launcher command (`review run`)
- **Approach**: a harness tool that picks the reviewer, starts it read-only, parses the verdict and writes
  a record; the fork's rule names it.
- **Pros**: one way to start reviewers; a machine-readable record of each round's range.
- **Cons**: re-implements rules the schema at `80a310b` already states; needs a fork PR, a new skill and a
  Preflight probe.
- **Why not chosen**: the owner: manual sessions work without it; "don't overcomplicate".

### Alternative B: Keep only the `Review model:` field and rely on the new schema
- **Approach**: no change; the run mark's cell is step 2 of the Review rule.
- **Pros**: nothing to change.
- **Cons**: the field is the form the agent misread in #108; manual sessions show that a plain sentence
  works.
- **Why not chosen**: the owner wants automated runs to get the same instruction as manual ones.

### Alternative C: Put the sentence in the instruction's body instead of the first line
- **Approach**: a line `Use <cell> for review.` among the fields.
- **Pros**: the first line stays unchanged.
- **Cons**: it reads like one more field; the owner's example puts it right after the command.
- **Why not chosen**: the owner's example, `/openspec-apply-change <change> within /task-run. Use
  openai/gpt-6.2-sol#medium for review.`

## Agreed Approach

Alternative-free short design, approved by the owner ("Yes"):

- `skills/project-conductor/references/run-github.md`, Instructions: the start instruction's first line
  becomes `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start
  section; its task file is the design approval. Use <model.review cell> for review.`; the apply
  instruction's first line becomes `<c>openspec-apply-change <change> within <c>task-run. Use
  <model.review cell> for review.` With `model.review` `none`, each line ends as it does today. The
  placeholder text says how the sentence is filled and left out.
- `openspec/specs/conductor-wake/spec.md` (delta): a new requirement "Instruction reviewer sentence" for
  the start instruction, and the apply instruction's leading-command requirement gains the sentence, with
  scenarios for a cell and for `none`.
- `skills/task-run/SKILL.md`: the `Review model` row and a short rule say the first line's
  `Use <cell> for review.` is the owner's reviewer instruction for the Review rule of
  `openspec/schemas/superspec/rules/review.md`; the field is what the run mark records.
- `openspec/specs/task-run-thread/spec.md` (delta): the same, with a scenario.
- `skills/project-conductor/SKILL.md` only if it quotes the first lines (checked in tasks).

## Key Decisions

- Owner: no launcher, no record, no Preflight probe; the conductor names the reviewer as a sentence.
- Owner: Fable reviews this change ("Use Fable for review").
- My call: the sentence goes at the end of the first line for both instructions, after a `.` for apply
  (whose line has no sentence yet) and after the existing sentence for start.
- My call: the `Review model:` field stays, carrying the same cell, because the run mark records it.
- My call: no tool or hook code changes; `promptSkill` already ignores text after the command.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — conductor-wake and task-run-thread
- No breaking spec change: holds — instructions gain a sentence; no requirement is removed or renamed
- No migration: holds — text only; boards already running get the sentence on their next launch
- Small work (8 or fewer checkboxes): holds — about six tasks
- No sensitive area: holds — no security, money, data loss or irreversible action; no policy Ask or Stop row describes it
Re-check: holds
Batched review: 3 rounds, clean

## Decided without you

- Batched review round 1 (fable): 2 high, 6 low. Fixed: a written `model.review: none` now leaves the sentence out; the sentence is scoped to its phase and the owner's own thread instruction wins; `promptSkill` reference corrected to `deliver.mts`; one definition of "review cell"; two placeholders; an OpenCode separator risk with its check; #147 wording in the issue; the spec deltas split so `--strict` passes.
- Batched review round 2 (fable): 1 high, 5 low. Fixed: an owner reviewer listed during planning also wins over the apply sentence, which is then not listed; a Risk for a non-cell `model.review`; stale brainstorm and proposal wording; the PR closes #145 and #147. Rejected low 4 (the `Start instruction` requirement keeps its text): changing it pushes it over `--strict`'s 500-character limit, and "Instruction reviewer sentence" stands next to it in the same spec.
- Batched review round 3 (fable): 0 critical, 0 high, 4 low; review clean. Low findings fixed: partial-scope wording, a start-sentence scenario, the non-cell Risk worded by the Review rule, and an owner check of the OpenCode separator in the PR body.

- Reviewer: fable for all reviews (owner instruction: "Use Fable for review")
- Review mode: batch (criteria: all five hold)
- Re-check: holds
- Batched review: 3 rounds, clean
- Pull request: closes #145 and #147 (this branch installs the schema at `80a310b`).
- Scope narrowed by the owner on 2026-12-05: no review launcher, record or Preflight probe; #145 rewritten to match.
- Apply: tasks 1-3 ran as one batch (small same-shape text edits plus checks), implementer on Sonnet; reviews on fable via `claude -p --permission-mode plan`, not the in-session subagent tool (Apply reviews).
- Apply, task 1-3 review (fable): 0 critical, 0 high, 1 low; the low (an ambiguous "both" in run-github.md's placeholder paragraph) was fixed in 833ed01f.
- Apply, whole-branch review round 1 (fable): 0 critical, 0 high, 2 low; both fixed (task-run tells a conductor sentence from the owner's own line, a newer conductor sentence replaces an older one, and a fallback for a schema without the owner's-instruction step), with a new task-run-thread requirement for the replacement.
- Apply, whole-branch review round 2 (fable): 0 critical, 0 high, 2 low, left as found: (a) a conductor line and an owner line share the schema's `(owner instruction: …)` label, kept because the schema fixes that listing form; (b) the older-schema fallback in `skills/task-run/SKILL.md` has no scenario in the delta.
- Unrelated failing check: `pnpm run check` failed once on the timing test `tests/integrations/verify-gate/telemetry.test.mts` ("claude, stalled receiver", sender ended 1005 ms after the hook); both retries passed.
- Head review round 1 (fable, head 0c6df443): 0 critical, 0 high, 4 low; review clean. Low findings, left as found and already recorded above: a conductor line and an owner line typed in the same `Use <model> for review.` form are told apart only by scope; the older-schema fallback has no requirement; the `Start instruction` requirement keeps its narrower text; the `$task-run.` separator on OpenCode is untested (owner check after merge).

## Open Questions

None.
