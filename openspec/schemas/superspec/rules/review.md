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

`<outcome>` is an outcome value of the Review rule, `owner cleared` included, and `<rounds>` does not
count the check round. When a Batched or catch-up review stops for the owner (Planning inputs, Stop
record), it writes no result line; the stop check (`openspec/schemas/superspec/rules/stop-check.md`)
writes it when the owner has cleared the stop: for a stray-write or `fix failed` entry, only after a clean
check round, with `fixed after cap`, or `owner cleared` when no fix was kept; for an `open after check`
entry, with `owner cleared` and no check round. A check round that stops again writes no result line.
A stray-write or `fix failed` entry with no stop list, written before this rule, is cleared by
`rules/stop-check.md` as before it, with no check round, and gets its result line as before. Copy each of
these lines under "Decided without you" in `brainstorm.md`; when a line changes, replace its copy there
instead of adding one.

## Review rule

Have a separate reviewer review what the calling step names, by the steps below; the caller gives the
inputs, the question, `<step>`, the files the writable fix may change, the stop record, what follows the
owner's `, cleared`, and where to list: every listing this rule calls for goes there.

1. **Reviewer and cap.** The reviewer is the first that applies:

   1. The owner's instruction: a reviewer model the owner named for reviews in the task thread (outside a
      conductor run, the session). It is a cell only when all three parts are present, else a model id,
      alias or family name with an optional effort. A two-part value (split at the first `/`) is routed as
      a cell at the session's effort, its first part the instance, by the same order as a cell (below:
      `claudeAgent`, `opencode`, then any other instance); so `openai/gpt-6.2-sol` runs as
      `-m openai/gpt-6.2-sol` when `openai` is a provider `opencode models` lists. A Claude model id without
      a `/` goes to Claude Code; any other model id goes to OpenCode's provider lookup (below) when `opencode` is
      installed, else to the session host. A family or alias name goes to its family's host the same way
      and is passed as the alias that host accepts (Claude Code: `opus`, `sonnet`, `haiku`, `fable`, so
      "Opus" is `--model opus`), else resolved to the newest model id of that family the host lists.
      Without an effort it runs at the session's effort where the host exposes it, else without an effort
      flag; an effort given is passed as is. The instruction holds for every later review of the change
      until the owner changes it, unless the owner limited it (e.g. "for the head review"). List it once as
      `Reviewer: <used> for <scope> (owner instruction: "<words>")`, `<used>` being what was used and
      `<scope>` `all reviews` or the reviews it was limited to (`planning reviews`, `apply reviews`,
      `head review`, an artifact id, or `this review` for one review); a changed instruction adds a new
      line. A withdrawal ("go back to the default") is listed as
      `Reviewer: default for <scope> (owner instruction: "<words>")` and leaves no owner's instruction for
      that scope. A message that names no model or family ("use a strong model") is not used; list it once
      as `Reviewer instruction not used: "<words>"`. When the thread is not visible (a resumed or compacted
      session, a new session for apply), the newest such line whose scope covers the current review is the
      owner's instruction; a `this review` line covers no later review.
   2. The run mark's cell: when `<git dir>/agent-harness/conductor-run.json` exists, read it and never write
      it; the reviewer runs on its `reviewModel` cell. `<git dir>` is
      `git -C <Session checkout> rev-parse --git-dir` once the change's `apply.md` records a
      `Session checkout`, else `git rev-parse --git-dir`. Split the cell at the first `/` and the last `#`
      into provider instance, model id and effort.
   3. A separate child agent on the session's own model.

   Host routing files and agent definitions (`AGENTS.md`, `CLAUDE.md`, a host's reviewer agent, a skill's
   model advice such as Superpowers' Model Selection) are not the owner's instruction and never change the
   reviewer. The round cap is the run mark's `reviewRounds`, else 5, for every review but the apply phase's
   task reviews (Apply reviews); the owner's instruction does not change it. A missing or invalid field, or
   a cell without three non-empty parts, takes its default and is listed under "Decided without you".

   A cell applies on every session host; never read it as not applying. Its instance names the host whose
   CLI recipe starts the child: `claudeAgent` is Claude Code
   (`claude -p --model <model id> --effort <effort>`), `opencode` is OpenCode (`-m <model id>#<effort>`; a
   model id without `/` is a model of OpenCode's own provider, `-m opencode/<model id>#<effort>`). Any
   other instance, from any session host, first that applies: a provider `opencode models` lists goes to
   OpenCode (`-m <instance>/<model id>#<effort>`); a Claude model id (one starting with `claude-`, or a
   Claude Code alias `opus`, `sonnet`, `haiku`, `fable`) goes to Claude Code with the instance dropped;
   else the one OpenCode provider whose `opencode models` lines list the model id; none or several is
   `cannot start`. On OpenCode, a run that exits non-zero with `Variant unavailable for <model>: <effort>`
   is rerun at once on the same model without `#<effort>`; that rerun is not the round's retry. List it
   once per review as `Reviewer for <step>: <model> has no variant <effort>; ran without it`; later rounds
   and the retry of that review start without `#<effort>`. When the host's CLI is
   not installed or not allowed, or no mapping starts a child on that model, the round has failed with
   reason `cannot start`.

   How each host starts such a child, read-only for the rounds and writable for the fix, is in
   `openspec/schemas/superspec/INTEGRATION.md` (Reviewer restriction); it leaves no file in the worktree.
   Where a host has no read-only restriction, trust the reviewer.
2. **A round.** In each round, give the reviewer the caller's inputs and ask the caller's question. It
   returns findings classed critical, high or low (Superpowers' code reviewer's Critical, Important and
   Minor), and is asked to end its final message with the plain-text line
   `Verdict: <n> critical, <n> high, <n> low`, numbers filled in. Run the reviewer command with the host's
   longest timeout set explicitly (in the background where the host allows; see INTEGRATION.md).
3. **A failed round.** A round has failed when the reviewer's command exits non-zero (a reviewer started
   without a command has no exit status), when the last non-empty line of its output, stdout and stderr
   together and ignoring Markdown emphasis, backticks and colour codes, is not such a verdict, or when
   the host cannot start a child on the chosen reviewer's instance, model and effort (or the session's
   model when the reviewer is the session's own). A command killed by your own tool's timeout is rerun once the same way (step 2),
   that rerun is the round's retry, and if it is killed too the round has failed. A failed round gives no
   findings, even if its output holds some, and does not count as a round. Retry a failed round once on
   the same reviewer. When the chosen reviewer, unless it is already on the session's own model,
   fails a round and that round's retry, run the rest of this review, rounds already completed still
   counting, on a separate child on the session's own model id, at the session's effort where the host
   exposes it (else without an effort flag), started by the session host's own recipe whatever the chosen
   reviewer's instance (for the apply phase on a host without a CLI recipe, see Apply reviews), and list `Reviewer for <step>: <cell> failed (<reason>); used <session model>` under
   "Decided without you" with this review's other listings (`<cell>`: the run mark's cell or, for an
   owner's instruction, the reviewer as used: cell, model id or host alias; `<step>`: the artifact id,
   `batched review` for the Batched review, `catch-up review` for a catch-up review, `task <N>` for a task
   review of the apply phase (the plan's task number; `task <N>-<M>` for tasks reviewed as one unit),
   `whole-branch review` for the apply phase's whole-branch review and its re-reviews, or `head`; `<reason>`, for the retry:
   `exit <code>: <line>`, `timeout`, `no verdict` or `cannot start`, `<line>` being, colour codes
   removed, the first output line starting with `Error`, else the first non-empty stdout line, else the
   first non-empty line). The next review starts from the chosen reviewer (the owner's model, else the cell)
   again. When a reviewer already on the session's own model (no run mark, a cell that took its default,
   the owner's model or the cell naming the session's model id, or the fallback) fails a round and that round's retry, stop and ask in the task thread (or, outside a
   conductor run, the session).
4. **Fixing a round's findings.** Fix the findings you accept and note why you reject any critical or
   high one; the next round judges the fixes and the rejections.
5. **End of the rounds.** The rounds end after a round with no critical or high finding, or at the cap. A
   round with no critical or high finding ends the review with the outcome `clean`, and no check round
   runs, even when you fixed low findings of that round. At the cap, every critical or high finding of
   the last round that you did not fix in step 4 is open, rejected ones included. If any is open, go to
   step 6; otherwise go to step 7.
6. **Fix after the cap.** Start the reviewer of the last completed round once more, writable, by the
   host's writable recipe, to fix the open findings, asking it to list the files it changed and naming in
   its prompt the files it may change: the files the caller allows. At the head, commit your fixes of the
   last round first, so that the record below holds them. Before its first attempt, and again after each
   attempt returns, failed ones included, record `git rev-parse HEAD`, the entries of
   `git status --porcelain -z --untracked-files=all` and the `git hash-object` of each file those entries
   list (`deleted` for a deleted one), in the session or under `$(git rev-parse --git-dir)`, never in the
   worktree. A moved HEAD, or a file whose entry or hash changed and that the prompt did not allow, is a
   stray write, each record being compared with the one taken before the first attempt; gitignored files
   are not checked. The fix has failed when its command exits non-zero or cannot start, and gets the same
   retry, fallback and listing as a round (step 3), under that record: write its listing only after its
   last comparison. On a stray write, retry nothing and go to step 8 with the reason
   `stray write <files>`. When the fix fails for good with no stray write, stop as on a stray write (step
   8), with `fix failed (<reason>)` in place of `stray write <files>`. Otherwise check its fix once, then
   go to step 7.
7. **Check round.** When the cap was reached on a round with a critical or high finding, run one more
   read-only round, the check round, as in steps 2 and 3, after your fixes of step 4 and the fix of step
   6 when one ran. It runs on the chosen reviewer (step 1), or on the fallback already in use for this
   review; after a cleared stop, on the reviewer the stop list records as in use (step 8), a recorded
   cell that cannot start being a failed round with the usual retry and fallback to the current session's
   model, and a recorded fallback meaning the current session's own model, whose failure stops and asks
   as in step 3. Its inputs are the caller's inputs plus each critical or high finding of the last round with
   its state as step 8 writes it (fixed by you or by the reviewer, with the files; or open, with your
   reason when you rejected it), plus, as context only, the low findings of that round you fixed; after a cleared
   stop they also hold the owner's call: what of the reviewer's fix the owner kept and which findings the
   owner left open. Its question is the caller's question plus whether each fix resolves its finding
   without a new defect. It is a full round: a new critical or high finding anywhere in the inputs counts
   for the stop, related to the fixes after the cap or not. A finding the owner left open when clearing a
   stop does not count: tell the reviewer not to raise it again, and list it as already decided by the
   owner. A finding is left open by the owner when its stop-list entry is still `open`, or its reviewer
   fix is no longer there at the one check of the fix, unless the owner says they fixed it; then pass it
   as `fixed by the owner`, to be judged. The check round does not count in `<rounds>`; where the caller
   records the reviewer of the last completed round, it counts. Fix nothing after it. With no critical or
   high finding, list its low findings and each finding fixed after the cap with its fix under "Decided
   without you" where the caller says, and end the review. With a critical or high finding, go to step 8
   with the reason `open after check <findings>`, `<findings>` being the findings' short names joined by
   `; `, with no comma; its low findings are then listed with the stop list, not marked as awaiting the
   owner. A check round that fails for good outside a cleared stop stops and asks like any failed round
   (step 3); a batched, catch-up or head review is then run again by its own resume rule (the Review
   guard, finalize), while for a per-artifact planning review list the fixes after the cap as unchecked
   under "Decided without you" before you stop; after a cleared stop, the cleared
   stop record stays as it is and the check round runs again on resume.
8. **Stop for the owner.** On a stray write or a fix failed for good (step 6), or a critical or high
   finding open after the check round (step 7), whatever the policy says, undo nothing, retry nothing and
   do not go on. First list the stop list under "Decided without you", where the caller says: one entry
   per critical or high finding of the last round with its state, `fixed by you: <files>` (with the
   commit, at the head), `fixed by the reviewer: <files>` or `open`, a finding you rejected being
   `fixed by the reviewer: <files>` when the reviewer's fix fixed it and otherwise `open`, with your reason
   for rejecting it; the low
   findings you fixed after the cap, as context; the reviewer in use: the chosen
   reviewer, `<session model> (fallback from <cell>)`, or the session's model; and, for
   an `open after check` stop, the check round's critical and high findings; all marked as awaiting the
   owner. A later session gives the check round this list after the clear. The stop of an
   `open after check` raised after a cleared stop lists only the check round's critical and high findings
   and the reviewer in use, since the last round's entries already carry the owner's call. A stop has a
   stop list when its list names the reviewer in use, which no list written before this rule does. Then
   write the caller's stop record with the reason (`stray write <files>`, `fix failed (<reason>)` or
   `open after check <findings>`), tell the owner in the task thread and end the turn. Once the owner has
   appended `, cleared`, go on as the caller says: after a stray-write or `fix failed` stop, when the stop
   has a stop list, that includes the check round (step 7), with the owner's call among its inputs.
9. **Outcome.** The review's outcome is `clean` when it ended on a round with no critical or high finding
   (step 5); `capped` when the cap was reached, you fixed every critical or high finding of the last
   round (none open, no reviewer fix) and the check round found no critical or high finding;
   `fixed after cap` when the reviewer made the fix after the cap (kept by the owner when its stop was
   cleared) and the check round found no critical or high finding; `owner cleared` when the owner cleared
   a stray-write or `fix failed` stop without keeping the reviewer's fix and the check round then found no
   critical or high finding, or cleared an `open after check` stop.

## Apply reviews

The reviews the apply phase's executor runs follow the Review rule, changed as below. Read the run mark
from the session checkout noted in apply's pre-flight step 0a,
`$(git -C <Session checkout> rev-parse --git-dir)/agent-harness/conductor-run.json`, not from the apply
worktree's git dir: a worktree created in step 1 has its own git dir without the mark.

Scope: under 2a (`superpowers:subagent-driven-development`) each task review, each scoped re-review of
the task fix loop, the whole-branch review and every whole-branch re-review; under 2b
(`superpowers:executing-plans`) the whole-branch review and its re-reviews. 2b has no task reviews. When
apply falls back to manual implementation without an executor, the whole-branch review and its loop run
as under 2b. If the Superpowers templates and scripts are missing too, the prompt is the head review's
question applied to the branch, with `git diff <merge base>...HEAD` (or the fix range) given inline, and
the round lines go under "Decided without you" in place of a ledger.

Reviewer: the Review rule's choice, started as a separate child by the host's CLI read-only recipe in
INTEGRATION.md, with the apply worktree as its working directory and the host's longest timeout. Do not
start a reviewer with the in-session subagent tool: on Claude Code it cannot pin a model id, and on
OpenCode it cannot restrict writes. The one exception: when INTEGRATION.md has no CLI recipe for the
session host, a reviewer on the session's own model (the chosen reviewer when it is that model, and the
fallback) is started with the host's in-session subagent tool on that model, trusted; list once per
change under "Decided without you"
`Reviewer for apply: <host> has no CLI recipe; used its subagent tool on <session model>`. A chosen
reviewer on another model still goes by its instance's CLI when installed, else the round has failed
with `cannot start` and the retry and this fallback follow. The executor's Model
Selection, a host routing file or a host's reviewer agent does not choose the reviewer; implementers keep
the executor's Model Selection. Under 2b this child replaces `executing-plans`' self-review: write no
`Final review: self-review (no subagent tool)` line.

Prompt: the executor's own reviewer prompt body (task reviewer, re-review or code reviewer template with
its review package and inputs), without the template's model line and Model Selection advice, plus the
Review rule's request for the final `Verdict:` line and the class mapping below. Always give the review
package path; the reviewer reads the diff from it, as an OpenCode read-only child has no shell for
`git diff`. Classes: Critical, Important and Minor are critical, high and low; a task reviewer's
spec-compliance ❌ counts as at least one high; in a re-review a NOT ADDRESSED finding keeps its original
class and new breakage counts by its own severity; the controller grades "⚠️ Cannot verify" items as the
executor does, a confirmed gap counting as high. The controller counts the classes from the reported
findings by this mapping. When its count differs from the `Verdict:` line, its count decides the loop;
the line still decides whether the round ran.

Failed rounds follow the Review rule. A failed round and its retry count neither toward the Review
rule's cap nor toward the executor's fix-loop cap or breaker. After a failed retry, the rest of that
review (that task's reviews, or the whole-branch review and its re-reviews) runs on the session's own
model, listed with `<step>` `task <N>`, `task <N>-<M>` for tasks the executor reviews as one unit
(`references/batching.md`; its first and last task numbers), or `whole-branch review`. The next task's
review starts from the chosen reviewer again. When the session's own model fails a round and that round's retry,
the apply phase stops and asks, also under 2b on a host that cannot start any child. This stop is added
to the things that stop a running plan in both executors (the "only these" lists of
`subagent-driven-development/SKILL.md` and `executing-plans/SKILL.md`); the executor does not rule it
away.

Task reviews keep the executor's fix loop, its cap and its breaker, with fixes by its implementers. The
Review rule's cap, its rule that you fix or reject each finding and its outcome values do not apply to
them. Only the whole-branch loop counts against the Review rule's cap.

Whole-branch loop: it overrides `final-review.md`'s "exactly one scoped re-review" and "There is no
second fix wave", and `executing-plans`' "Do not dispatch a re-review" and "There is no second fix
pass", and replaces their single fix wave. The whole-branch review is round 1 and each re-review a round;
under 2a the executor's own scoped re-review is round 2. When a round has a critical or high finding, one
fix subagent (2a) or the session (2b) fixes that round's critical and high findings under test-driven
development; under 2a round 1's fixer gets every finding of the whole-branch review, as the executor's
fix wave does. The next round re-reviews the range from the head the last round saw to `HEAD`, under 2a
and 2b with `subagent-driven-development/re-review-prompt.md` and its `scripts/review-package`:
`[BRIEF_FILE]` is `plan.md`, `[REPORT_FILE]` a fix summary the fixer writes into the plan's SDD
workspace (the folder `subagent-driven-development/scripts/sdd-workspace plan.md` prints, in the worktree
and ignored by git; not under `.git/`, which the reviewer may not read), and `[FINDINGS]` every finding
the fixer was given. Any other change to the branch after the whole-branch review, except a commit
touching only this change's folder under `openspec/changes/` (such as `tasks.md` ticks and listings), is
re-reviewed the same way; a change that fixes no finding is reviewed with
`requesting-code-review/code-reviewer.md` over its range. Low findings follow the executor's own
handling: 2a fixes round 1's in its fix wave and ledgers those of later rounds as its fix loop does; 2b
defers them. A fix of a low finding after the last round is re-reviewed like any change, those findings
as `[FINDINGS]`, and counts as a round; one that would need a round beyond the cap is not made. Before
the cap the controller (the 2a controller or the 2b session) leaves no fix unreviewed: each fix is
committed and then re-reviewed as the next round before anything else proceeds. It does not re-grade
downward, park, decline or rule away a critical or high finding; in this loop that replaces the Review
rule's "note why you reject any critical or high one". The executor's re-grading and rulings apply to
low findings and to findings left after the cap.

The loop ends after a round with no critical or high finding, or at the cap, but never before one
re-review of round 1's fix when round 1 has a critical or high finding: with a cap of 1 it then has 2
rounds, and 2 is its effective cap. When round 1 has only low findings the loop ends at round 1; under 2a
its fix wave of those is made only if the effective cap leaves a round to re-review it, else they are
ledgered. Write each round to the executor's ledger (`progress.md` in the plan's SDD workspace) as
`Final: round <R>/<cap>, head <sha7>, <n> critical, <n> high, <n> low`, `<cap>` being the effective cap;
a resumed session continues the loop from the last such line. After the cap change no code: list each
finding still critical or high as `Apply, whole-branch review: open <class>: <finding>` and go on to the
receipt and verify; the head review sees the branch again before ready. Do not write the receipt while a
commit after the whole-branch review is unreviewed, except after the cap and except commits of the verify
loop after the first receipt. The executor's step that deletes the plan's workspace waits until the loop
ends.

Not used in apply: the Review rule's steps 6 to 9 (the writable reviewer fix after the cap with its
stray-write check, the check round, the stop for the owner with its stop list and record, and the
outcome values). Fixes are made by the executor's implementers or fix subagent, or the
session under 2b; apply records no `Reviewer fix` and no outcome line. Code fixed for a verify FAIL
(apply step 4) is not re-reviewed here: verify runs again and the head review covers it.

Listing: under "Decided without you" in this change's `brainstorm.md` in the apply worktree; finalize
copies it into the pull request. An owner's reviewer instruction first given at finalize is listed with
the head review's listings.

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
- Stop record: write `Stopped: <reason> in <artifact>` under "Decided without you" in this change's
  `brainstorm.md`, with the stop list (Review rule, Stop for the owner) as one block directly before it,
  so that a list entry belongs to the `Stopped:` entry that follows it. `<reason>` is
  `stray write <files> by the fix of <finding>`, `fix failed (<reason>) by the fix of <finding>` or
  `open after check <findings>`. `<artifact>` is the artifact under review; for a Batched or catch-up
  review it is `batched review of <files>` or `catch-up review of <files>`, `<files>` being the planning
  files the finding or findings name, else, for a stray write or `fix failed`, the files the fixer
  reported changing, else the planning files under review. A reader takes `<artifact>` from the last
  ` in ` of the line. Once the owner has appended `, cleared`, go on as
  `openspec/schemas/superspec/rules/stop-check.md` says, which also holds the check round that follows a
  cleared stray-write or `fix failed` entry; for a stop cleared within the same session, run the stop
  check at that point.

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
