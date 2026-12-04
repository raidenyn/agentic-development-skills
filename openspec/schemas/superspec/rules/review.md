# Review

The Superspec review rule. A step names the section it needs; follow that section and the sections it
refers to.

## Review mode

Decide the review mode at the end of brainstorm, once the approach is agreed. Decide it yourself: do
not ask the owner which mode to use.

The mode is `batch` only when every criterion below holds. A criterion that fails, or that you cannot
settle, makes it `per-artifact`.

1. **Scope**: 2 or fewer capabilities touched, new or modified.
2. **No breaking spec change**: no REMOVED or RENAMED requirement, and no incompatible change of
   behaviour existing users rely on.
3. **No migration**: no data, config or install migration, and no rollback plan needed.
4. **Small work**: 8 or fewer `- [ ]` checkboxes in `tasks.md`; at brainstorm, the number you expect.
5. **No sensitive area**: nothing touching security, permissions, money, data loss or irreversible
   actions, and nothing a row of `openspec/decision-policy.md` marks Ask or Stop. Only rows whose
   situation describes the change's planned work count: rows that start "In a conductor run:", rows
   about pull request comments and the catch-all row ("No row fits") do not count. Without a readable
   policy, only the named areas apply.

**Owner override.** When the change's task file, or the owner unprompted during brainstorm, names
`batch` or `per-artifact` for review, that mode wins over the criteria in either direction. Record it as
`Source: owner (task file)` or `Source: owner (brainstorm)`. The Re-check does not change it. Never set
an override yourself.
An owner who asks for `per-artifact` review after brainstorm, while the mode is `batch`, gets it: set
`Mode: per-artifact` (keep `Source`) and, if `proposal.md` already exists, add `Catch-up review: pending`,
written as the Re-check's switch is. In either case, then update the mode listed under "Decided without
you". If `proposal.md` exists, run the catch-up review (Re-check). Later artifacts are reviewed at their
steps.

**Entry.** Write the decision in the `## Review mode` section of the change's `brainstorm.md`:

```
Mode: batch | per-artifact
Source: criteria | owner (task file) | owner (brainstorm)
- Scope (2 or fewer capabilities): holds | fails | unsure — <reason>
- No breaking spec change: holds | fails | unsure — <reason>
- No migration: holds | fails | unsure — <reason>
- Small work (8 or fewer checkboxes): holds | fails | unsure — <reason>
- No sensitive area: holds | fails | unsure — <reason>
```

With an owner source the criterion lines may be left out. Later steps add the lines of Recording.

The entry is valid when `Mode` and `Source` each carry one of their values and, for `Source: criteria`
with `Mode: batch`, all five criterion lines read `holds`. A change whose `brainstorm.md` has no valid
entry is `per-artifact`. So is an entry with a `Re-check: switched` or `Catch-up review:` line, whatever
`Mode:` says: it is not a `batch` entry.

List the mode, and the override when there is one, under "Decided without you" in `brainstorm.md`.

## Recording

The entry also records the reviews of the planning artifacts:

- `Re-check: holds` or `Re-check: switched (<criterion>)`, written by every Re-check.
  `<criterion>` is the criterion's name as in the entry without its parenthesis, e.g.
  `switched (Small work)`.
- `Batched review: <rounds> rounds, <outcome>`, written when the Batched review ends.
- `Catch-up review: pending`, written by a Re-check that switches or on the owner's later request, then
  `Catch-up review: <rounds> rounds, <outcome>` when the catch-up review ends.

`<outcome>` is an outcome value of the Review rule, `owner cleared` included. When a Batched or catch-up
review stops for the owner (Planning inputs, Stop record), it writes no result line; the stop check
(`openspec/schemas/superspec/rules/stop-check.md`) writes it when the owner has cleared the stop. Copy
each of these lines under "Decided without
you" in `brainstorm.md`; when a line changes, replace its copy there instead of adding one.

## Review rule

Have a separate reviewer review what the calling step names; the caller gives the inputs, the question,
the files the writable fix may change, the stop record and where to list: every listing this rule calls
for goes there. Reviewer and round cap: when
`$(git rev-parse --git-dir)/agent-harness/conductor-run.json` exists, read it and never write it; the
reviewer runs on its `reviewModel` cell and the cap is its `reviewRounds`. Split the cell at the first
`/` and the last `#` into provider instance, model id and effort. Without that file, the reviewer is a
separate child agent on the session's own model and the cap is 5 rounds. A missing or invalid field, or
a cell without three non-empty parts, takes its default and is listed under "Decided without you". How
each host starts such a child, read-only for the rounds and writable for the fix, is in
`openspec/schemas/superspec/INTEGRATION.md` (Reviewer restriction); it leaves no file in the worktree.
Where a host has no read-only restriction, trust the reviewer. In each round, give the reviewer the
caller's inputs and ask the caller's question. It returns findings classed critical, high or low
(Superpowers' code reviewer's Critical, Important and Minor), and is asked to end its final message with
the plain-text line `Verdict: <n> critical, <n> high, <n> low`, numbers filled in. A round has failed
when the reviewer's command exits non-zero (a reviewer started without a command has no exit status),
when the last non-empty line of its output, stdout and stderr together and ignoring Markdown emphasis,
backticks and colour codes, is not such a verdict, or when the host cannot start a child on the cell's
instance, model and effort (or the session's model when there is no cell). Run the reviewer command with
the host's longest timeout set explicitly (in the background where the host allows; see
INTEGRATION.md); a command killed by your own tool's timeout is rerun once that way, that rerun is the
round's retry, and if it is killed too the round has failed. A failed round gives no findings, even if
its output holds some, and does not count as a round. Retry a failed round once on the same reviewer.
When the run mark's reviewer, unless it is already on the session's own model, fails a round and that
round's retry, run the rest of this review, rounds already completed still counting, on a separate child
on the session's own model id, at the session's effort where the host exposes it (else without an effort
flag), started by the session host's own recipe whatever the cell's instance, and list
`Reviewer for <step>: <cell> failed (<reason>); used <session model>` under "Decided without you" with
this review's other listings (`<step>`: the artifact id, `batched review` for the Batched review,
`catch-up review` for a catch-up review, or `head`; `<reason>`, for the retry: `exit <code>: <line>`,
`timeout`, `no verdict` or `cannot start`, `<line>` being, colour codes removed, the first output line
starting with `Error`, else the first non-empty stdout line, else the first non-empty line). The next
review starts from the cell again. When a reviewer already on the session's own model (no run mark, a
cell that took its default or names the session's model id, or the fallback) fails a round and that
round's retry, stop and ask in the task thread (or, outside a conductor run, the session). The writable
fix below runs on the reviewer of the last completed round, has failed when its command exits non-zero
or cannot start, and gets the same retry, fallback, listing and stop, under the record below: write its
listing only after its last comparison, and when it fails for good with no stray write, stop as on a
stray write, with `fix failed (<reason>)` in place of `stray write <files>`. Fix the findings you accept
and note why you reject any critical or high one; the next round judges the fixes and the rejections.
The review ends after a round with no critical or high finding, or at the cap. After the cap, every
critical or high finding of the last round that you did not fix is open, rejected ones included. If any
is open, start the reviewer once more, writable, by the host's writable recipe, to fix them, asking it to
list the files it changed and naming in its prompt the files it may change: the files the caller allows.
Before its first attempt, and again after each attempt returns, failed ones included, record
`git rev-parse HEAD`, the entries of `git status --porcelain -z --untracked-files=all` and the
`git hash-object` of each file those entries list (`deleted` for a deleted one), in the session or under
`$(git rev-parse --git-dir)`, never in the worktree. A moved HEAD, or a file whose entry or hash changed
and that the prompt did not allow, is a stray write, each record being compared with the one taken before
the first attempt; gitignored files are not checked. On a stray write, whatever the policy says, undo
nothing, retry nothing and do not go on: write the caller's stop record, tell the owner in the task
thread and end the turn; once the owner has appended `, cleared`, go on as the caller says. Otherwise
check its fix once. Then go on, and list each such finding and its fix under "Decided without you" where
the caller says.

Outcome values: `clean` when the review ended on a round with no critical or high finding; `capped`
when the cap was reached and you fixed every critical or high finding of the last round, none open and
no reviewer fix; `fixed after cap` when the reviewer made the fix after the cap; `owner cleared` when
the owner cleared a stopped review without keeping the fix.

## Planning inputs

For a review of planning artifacts, the inputs are the artifacts reviewed, the change's input (the task
file when there is one), `brainstorm.md` and every artifact they depend on, directly or indirectly. The
question: can the change be implemented correctly from these files alone in a fresh session? The
listing goes under "Decided without you" in the change's `brainstorm.md`; finalize copies it into the
pull request.

- Files the writable fix may change: for a review of one artifact, the files this step wrote (for
  `specs`, any file under `specs/`), `brainstorm.md` and any other artifact of the change a finding
  names. For a Batched or catch-up review, only the planning files under review (for the specs, any file
  under `specs/`) and `brainstorm.md`.
- Stop record: write `Stopped: stray write <files> by the fix of <finding> in <artifact>` under "Decided
  without you" in this change's `brainstorm.md`. `<artifact>` is the artifact under review; for a
  Batched or catch-up review it is `batched review of <files>` or `catch-up review of <files>`,
  `<files>` being the planning files the finding names, else the files the fixer reported changing, else
  the planning files under review. Once the owner has appended `, cleared`, go on as
  `openspec/schemas/superspec/rules/stop-check.md` says.

## Batched review

In `batch` mode, `plan` runs the Review rule once with the Planning inputs covering `proposal.md`,
`design.md`, the specs, `tasks.md` and `plan.md`, and also asks whether these artifacts agree with each
other. Findings may name any of them; keep them consistent when you fix. It does not re-check the
criteria: the Review guard runs a missing Re-check first. When it ends, record `Batched review:`
(Recording). It ends before the hand-off to apply and before `task-run`'s phase report.

## Re-check

At `tasks`, in `batch` mode with `Source: criteria`, check every criterion again against the written
artifacts before going on.

- All hold: write `Re-check: holds`. Do not review `tasks.md` here: `plan` reviews it.
- One or more fail or are unsure: switch with one edit call that replaces the whole `## Review mode`
  section of `brainstorm.md`. It sets `Mode: per-artifact` (keeping `Source: criteria`), sets each such
  line to `fails` or `unsure` with its reason, and adds `Re-check: switched (<criterion>)`, naming the
  first of them in criterion order, and `Catch-up review: pending`. If one call is not possible, write
  `Catch-up review: pending` first and `Mode` after it. After the entry, update "Decided without you":
  the listed mode becomes `per-artifact`, and add the copies of the `Re-check:` and `Catch-up review:`
  lines (Recording). The `Re-check:` copy is the listing of the switch; add no second entry. Then run one
  catch-up review and record it: the Review rule with the Planning inputs covering those of
  `proposal.md`, `design.md`, the specs, `tasks.md` and `plan.md` that exist, also asking whether they
  agree with each other. A `plan.md` not written yet is reviewed at the `plan` step.

## Review guard

Run at `plan` before writing the plan, and at the start of the apply phase before implementing: a
session resumed after an interruption never sees an earlier step's instruction again. Run it after the
stop check (`openspec/schemas/superspec/rules/stop-check.md`): an uncleared `Stopped:` entry stops the
step before the guard, and a cleared one has its review's line recorded first. Read the entry; an
invalid entry is `per-artifact`. Then, in order:

1. A switch not finished, only with `Source: criteria` and when `tasks.md` exists. It is one when either:
   - the entry has a `Re-check: switched` or `Catch-up review:` line, and a part of the switch is
     missing: `Mode: per-artifact`; a `Catch-up review:` line; with `Re-check: switched`, its `fails` or
     `unsure` criterion line; or, under "Decided without you", the `per-artifact` mode or a current copy
     of the `Re-check:` or `Catch-up review:` line; or
   - the entry is no longer a valid `batch` entry, "Decided without you" still lists the `batch` mode,
     and no `Batched review:` line is recorded.

   Finish the switch as the Re-check describes: check the criteria again and add every missing part. Keep
   a recorded catch-up outcome; when no catch-up is recorded, write `Catch-up review: pending`. If every
   criterion holds and there is no `Re-check: switched` line, add none: the switch is the owner's
   request. Then continue with the next steps.
2. `batch` mode with `Source: criteria`, `tasks.md` exists and no `Re-check:` line: run the Re-check.
3. `Catch-up review: pending`: run the catch-up review (Re-check) over those of `proposal.md`,
   `design.md`, the specs, `tasks.md` and `plan.md` that exist, and record it.
4. `batch` mode, `plan.md` exists and no `Batched review:` line: run the Batched review.

Do not hand off or implement before the guard has finished. An interrupted per-artifact review of
`plan.md` is not resumed.
