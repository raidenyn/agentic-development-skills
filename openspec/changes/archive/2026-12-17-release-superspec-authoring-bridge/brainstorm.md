## Design Summary

GitHub issue #195: the consumer bridge for the Superspec authoring restructuring (`raidenyn/superspec`
#18, `b75471c`). This repository's schema copy is already at `b75471c` and its guard already reads the
child-role markers (#194, merged in #197). The skills, specs and hooked rules still point at files that
no longer exist (`rules/review.md`) and at the old finalize layout.

Input, in order of precedence:

1. The issue and its comments. The comments carry the owner decisions D19, D23, D30 and A5.
2. The tested patch `openspec/changes/archive/2026-12-16-restructure-superspec-authoring/proof/cutover/consumer-bridge.patch`
   in `raidenyn/superspec` (SHA-256 `c23d965a3b722712ce31df8e436647c495b67fc9539cd4d5f32d77593437ff6a`,
   the digest the issue names), made against `ab476ab`, and its contract list `proof/consumers.md`
   (C1–C17).

State on current `main` (`d32937f7`):

- The patch's hunks for `openspec/specs/task-run-thread/spec.md`, `skills/task-run/SKILL.md`,
  `references/care-github.md` and `references/workflow-run.md` no longer apply (#196 changed those files).
- D23 is done: the #197 update took the fork's monitoring text and dropped the local edit.
- #194 is done (#197, `hooked-rules` 0.15.0).
- D19, D30 and A5 change `superspec-setup`; the patch holds none of them.

## Alternatives Considered

### Alternative A: apply the patch by meaning, keep both layouts, add D19, D30 and A5
- **Approach**: apply the hunks that apply, redo the four that do not on the current text, sweep for new
  old-layout references added since `ab476ab`, then make the three `superspec-setup` changes.
- **Pros**: keeps the tested wording; skills work with a consumer's older schema copy and with the new one.
- **Cons**: the "when present, else" wording stays in the skills until every consumer has updated.
- **Why not chosen**: chosen.

### Alternative B: point only at the new layout
- **Approach**: replace every old path with the new one, no fallback.
- **Pros**: shorter text.
- **Cons**: a released skill is used by repositories whose schema copy is still older, so their reviews and
  ship resume would point at missing files.
- **Why not chosen**: the patch's contract set requires both layouts during the window.

### Alternative C: two releases, the patch first and D19, D30, A5 later
- **Approach**: ship C1–C16 now, open a follow-up for `superspec-setup`.
- **Pros**: smaller pull request.
- **Cons**: a new install would still get no lifecycle action, and the owner asked for these in the bridge.
- **Why not chosen**: the issue comments put all three into this bridge.

## Agreed Approach

Alternative A.

## Key Decisions

- Shipped skills and living specs name the new entry point first and fall back to the old path "when
  present, else", as the patch does.
- D19: `superspec-setup` names OpenSpec 2.3.0 or newer as recommended, 2.3.0 as tested. It still stops only on
  a major version other than 2; below 2.3.0 it warns and goes on, so no setup that runs today starts to stop.
- D30: `--scope project` stays the default and recommended scope; `--scope global` is allowed when the user
  asks for it, and skills in a machine-wide folder are reported, not a stop.
- A5: onboard, update and migrate ensure the `superspec-apply-completed` lifecycle action and its
  `change.apply.completed` trigger (mode `auto`) in `openspec/config.yaml`. A file with no `lifecycle:` key
  gets the block appended; a file with one is edited by the agent, keeping every existing key; an existing
  action or trigger of that name or pointing at the entry point is kept. Nothing is written while the schema
  copy has no `entrypoints/apply-completed.md`. From 2.3.0 the result is checked with
  `openspec lifecycle actions --at change.apply.completed --json`.
- This repository's own `openspec/config.yaml` gets the same block, since its copy is already at `b75471c`.
- No tool under `src/` changes, so no tool version bump. `head-review.mts` keeps its "step 9" recovery
  text: the new layout still numbers the head review step 9.
- The pull request says `Refs #195`, not `Closes`: the issue asks for a release, which is a manual workflow
  run after the merge.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — `superspec-onboarding`, `superspec-migration`, `task-run-thread`, `hooked-rules-delivery`, `unattended-run-setup`
- No breaking spec change: holds — every change adds a path or relaxes a stop
- No migration: fails — update and migrate add a block to a consumer's `openspec/config.yaml`
- Small work (8 or fewer checkboxes): fails — about 10
- No sensitive area: unsure — the task-run care text decides when auto-merge is armed

## Decided without you

- Review mode: per-artifact.
- Reviewer: opus for all reviews (owner instruction: "Use Opus for review")
- The owner asked to fast forward the issue, so the design was not put up for a separate approval.
- The issue names the patch at a path that no longer exists; the same file, by digest, was read from the
  change's archived folder.
- #194 and D23, which the issue lists, were already done by #197 and are not redone.
- Superspec #18 is merged, so the issue's "keep the restructuring pull request draft" no longer applies.
- D19, D30, A5 and the pull request's `Refs #195` follow Key Decisions above.
- The lifecycle edit is part of migrate's one commit; update commits it separately, after its own commit and after showing the diff, so update's manifest and undo do not change.
- Planning reviews (per artifact, opus): proposal 2 rounds, design 3, specs 4, tasks 1, plan 2; each ended on a round with no critical or high finding, its low findings fixed.
- Apply: tasks 3.1 and 4.1 (one generated config hunk and check runs) were done by the session without their own task review; the whole-branch review covered them.
- Apply reviews (opus): task reviews 1-4 one round each with no critical or high; whole-branch review 2 rounds, ending with no critical or high.
- Apply, whole-branch review: one low left open (no test removes only one of the three `kept:` lines); fixed at the head review.
- Head review: `kept:` now also requires a top-level `lifecycle` key and whole values; the design's step 4 says so.
- Finalize: the ship flow (draft PR, archive, head review, auto-merge) was taken as part of the apply request, after saying so in the thread.

## Open Questions

None.
