## Context

`openspec/schemas/superspec/` here is the fork's `b75471c`: step text lives in `entrypoints/`, `procedures/`,
`references/` and `rules/`, and `rules/review.md` is gone. Consumer text still cites the old layout. Skills are
released from this repository and run in repositories whose copy may be older, so both layouts have to work.

The bridge patch is `openspec/changes/archive/2026-12-16-restructure-superspec-authoring/proof/cutover/consumer-bridge.patch`
in `raidenyn/superspec`, readable at commit `b75471c` with
`git -C <superspec clone> show b75471c:<path>`; SHA-256
`c23d965a3b722712ce31df8e436647c495b67fc9539cd4d5f32d77593437ff6a`. A dry run of `git apply --3way` on `d32937f7`
applies eleven files cleanly and leaves five conflicts in four: `openspec/specs/task-run-thread/spec.md`,
`skills/task-run/SKILL.md`, `references/care-github.md`, `references/workflow-run.md`.

`superspec-setup` is instruction text plus shell blocks; `update.md` and `migrate.md` commit only the schema folder,
their listed extra files and their report, guarded by a manifest that also drives their undo. OpenSpec 2.3.0 reads
`lifecycle:` with a strict reader and prints the resolved actions with `openspec lifecycle actions`; CI here has no
`openspec`.

## Goals / Non-Goals

**Goals:** every consumer pointer into the schema copy resolves on both layouts; `superspec-setup` meets D19, D30 and
A5; this repository's config registers the lifecycle action.

**Non-Goals:** no change under `src/`, `scripts/` or any generated asset; no change to the schema copy; no change in
`raidenyn/superspec`; no release run from this change.

## Decisions

### Apply the patch three-way, then sweep

Apply with `git apply --3way`. In a conflict keep `main`'s content (#196 added covered heads, workflow care turns and
more) and make the patch's substitution inside it. Then sweep `skills/`, `openspec/specs/` and `.agents/hooked-rules/`
for text the patch never saw, with
``grep -rnE 'rereads? `finalize`|`finalize` instruction|[Ss]tep (9|10|11)\b|[Ss]tep 9.s|rules/review\.md|Review rule'``.
The rules for each hit:

- A pointer to `finalize` after archive (the workflow run's care turn in `references/workflow-run.md` and the cheat
  sheet at the end of `superspec-setup/SKILL.md` included), or to `rules/review.md`: name the entry point with the
  "when present, else" fallback, in the patch's wording. Lines the patch already wrote that way stay.
- "Step 11's … rules" and "finalize's step 9" in `task-run`: the patch's wording ("the monitoring, push and ready
  gate rules", "finalize's head review operation").
- Generated assets under `skills/*/assets/` are never edited.
- "step 9's review", "step 9's guard", "Step 9's draft-only clauses" and any other "step 9's" in `task-run`: say
  "head review" ("the head review's draft-only clauses"), as the patch does.
- Keep: the "step 11" sentence in `head-review-coverage`; "step 11" in living spec scenarios (the scenario the patch rewrites to "monitoring and review rules" follows
  the patch; "goes on by the schema's step 11" stays); `task-run`'s citations of `item-run.md`'s own step 11 and
  `conductor-workflow`'s "restart step 11"; "step 9" in `head-review.mts`, its quote in
  `openspec/specs/head-review-coverage/spec.md`, and "step 9"/"step 11" in `skills/agent-harness-hooked-rules` (`procedures/resume.md` still
  numbers those steps); a skill's own step numbers (the breakdown skills, `feature-rfc`, `conductor-wake`,
  `conductor-tick`); "Review rule" as a name in the decision policy and in a fallback.

`skills/task-run/SKILL.md` is at the 85-line cap `tests/integrations/hooked-rules/delivery.test.mts` enforces, so the
conflicted Apply paragraph resolves to one line.

Alternative: retype the patch by hand. Rejected: eleven files apply as tested.

### Lifecycle registration is one block in `SKILL.md`, outside update's commit

`SKILL.md` gets a "Lifecycle action" section with one shell block whose first line is `# onboard:lifecycle`:

1. Without `openspec/schemas/superspec/entrypoints/apply-completed.md`, print `skipped:` and write nothing.
2. Without `openspec/config.yaml`, stop.
3. When `git status --porcelain --untracked-files=all -- openspec/config.yaml` shows anything, print `dirty:`; this is
   read before any write and does not stop.
4. When the file has a top-level `lifecycle` key and the lines `superspec-apply-completed:`,
   `on: change.apply.completed` and `action: superspec-apply-completed` (whole values), print `kept:` and write nothing.
5. Else, when it has a top-level `lifecycle` key, print `merge:` and write nothing. The agent then edits the block by
   hand: it keeps every existing key, reuses an action whose id is `superspec-apply-completed` or whose instructions
   name `entrypoints/apply-completed.md`, else adds that action, and ensures one `change.apply.completed` trigger
   names it (an existing one is kept with its mode).
6. Otherwise append the block of the proposal, after a newline when the file lacks one, and print `wrote:`.

A `merge:` that turns out to need no edit (an earlier run reused an action under another id) is reported as kept.

After `kept:`, `merge:` or `wrote:` the agent verifies. On OpenSpec 2.3.0 or newer,
`openspec lifecycle actions --at change.apply.completed --json` must list an action that is
`superspec-apply-completed` or names the entry point; a non-zero exit or no such action is a stop. Below 2.3.0 the
command does not exist: report that the action is unverified and that the closing line of `tasks.md` carries the step.

Where each mode runs it:

- **Onboard**: inside step 4, so no step is renumbered (`migrate.md` cites steps 5 and 6). `dirty:` is ignored: step 8
  and its baseline already decide what is committed.
- **Migrate**: in "Carry out the answers", after the answers' edits and before `record`. `openspec/config.yaml` goes
  in `$work/extra` when the block or the hand edit changed it, so it is in the one migration commit and its undo.
  `migrate:prepare` already stops on an uncommitted config. A missing one shows nothing in `git status`, so the
  `migrate:apply` block gains `[ -f openspec/config.yaml ] || stop "openspec/config.yaml is missing"` before its first
  write; its "Stop if" says to commit a config (or onboard) first and start again at prepare, never to create one and
  rerun `apply`. A migrate test covers the stop, and migrate test fixtures that have no config get one. A `dirty:` here means an answer edited the file and is ignored. A failed
  `openspec lifecycle actions` check is fixed by hand and checked again, else migrate's existing exit after `apply`
  (`record`, then `undo`) applies.
- **Update**: after `update:commit`, and also where §1 today says an up-to-date copy is reported and the run ends.
  When the block printed no `dirty:` and the file changed, it shows
  `git diff -- openspec/config.yaml`, waits for the owner's approval as update's own commit does (on a no, or a failed lifecycle check, `git restore -- openspec/config.yaml`, never after `dirty:`), then runs
  `git add -- openspec/config.yaml && git commit -m "chore: register the Superspec apply-completed action" -- openspec/config.yaml`;
  after `dirty:` it leaves the edit uncommitted and says so. `superspec-migration`'s update requirements say this.

Alternatives: add `config.yaml` to update's commit (rejected: changes its manifest and undo machinery); parse and
rewrite the YAML in a script (rejected: needs a YAML library the consumer may not have, and rewriting loses comments).

### OpenSpec version and skill scope stay non-breaking

Step 1 keeps stopping only on a major version other than 2; below 2.3.0 it says 2.3.0 or newer is recommended (2.3.0
tested, needed for the lifecycle action) and goes on. Step 2 keeps `--scope project` in the command as the default and
recommendation, and names `--scope global` for a user who asks. The stop for skills in a machine-wide folder goes;
onboard reports where the skills landed. "Before you start" no longer says onboard changes no machine-wide config
without exception: with `--scope global` the skills go there. The step 5 Superpowers loop also searches
`~/.claude/skills` and `~/.agents/skills`. The "Do not run `openspec init` without `--scope project`" bullet becomes
"do not pick the machine-wide scope unless the user asked". The ban on changing the machine-wide OpenSpec config
stays.

### Tests

The existing text tests change as the patch changes them. New integration tests in `tests/integrations/superspec-setup/`
run the `# onboard:lifecycle` block from `SKILL.md` in temp repositories (append, no trailing newline, already
registered, existing `lifecycle` key, dirty config, missing entry point, missing config), and check that every `openspec/schemas/superspec/...` file the
shipped skills and hooked rules cite exists in this repository's copy, except the named old-layout fallbacks. A migrate test runs the blocks with the lifecycle edit in `$work/extra` and checks the migration commit holds the
config. An update test runs the commit and restore commands of update's lifecycle step, taken from `update.md`, after
`update:commit`. The
`openspec` check itself is run once by hand on this repository's config, since CI has no `openspec`.

## Risks / Trade-offs

- [A conflict resolution drops #196 text] → the resolution keeps `main`'s sentence and changes only the cited place;
  the diff against `main` is read file by file, and the care and restart tests run.
- [An OpenSpec below 2.3.0 rejects a config with `lifecycle:`] → OpenSpec's config reader takes known keys and skips
  the rest; setup only warns below 2.3.0 and `tasks.md` still carries the step. 2.2.0 was tried: `validate --all` and
  `schema validate superspec` pass with the block, and `lifecycle` is an unknown command there.
- [The action is registered but the repository's OpenSpec skills are older and never call hooks] → the closing line of
  `tasks.md` is the fallback.
- [A hand merge into an existing `lifecycle` block breaks it] → the `openspec lifecycle actions` check is a stop.

## Migration Plan

Merge, then release with the manual release workflow; consumers get the skills by updating. A consumer registers the
action by running `superspec-setup` again. Rollback: revert the pull request and release again; a consumer's added
block can stay, its entry point is part of the schema copy.

## Open Questions

None.
