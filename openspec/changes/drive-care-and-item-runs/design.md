## Context

#187 added the task run (`src/conductor/task-run.mts`) and #188 the tick (`src/conductor/tick.mts`). A task run goes through claim, plan turn, switch and apply turn, writes "Run phase" care, and then loops over three engine calls: wait for checks, read the pull request (`lib/pr.mts`), wait for the merge. When the read finds work, the run pauses with a question. The tick skips planning items and plan items in five places.

What already exists and is reused:
- the turn guard, the hold on a foreign `blocked`, and the result routes (question, waiting, checks, stopped, takeover);
- the run record in the store, with a `waiting` marker that the tick reads;
- the hold signal of the owner table;
- the templates `care.md`, `planning.md`, `close.md`, `refresh.md`, `restart-planning.md` and `restart-close.md`, written by #187 and not used yet.

Facts of the engine (T3 0.1.15) that shape the design:
- `pullRequests.wait` polls about once a minute. It ends on a merge or a close, and with `until: 'checks'` once no check is pending. It reports no comment, review or base change.
- A signal wakes one wait, or is kept for 7 days. The body is replayed after every wait, so step names must be unique and state must come from step results.
- `t3 thread send` queues a message after the running turn. It interrupts nothing.
- While the engine waits for an agent turn it reports the run as `waiting` with the detail `agent <step name>`, not as `running`. This was read in the installed engine; the pilot confirms it on a planning item.
- An answer given on the Workflows page carries `answeredBySession`. An answer sent with `t3 workflow signal` has none, whatever the caller passes.

## Goals / Non-Goals

**Goals:**
- A task run takes a pull request from "ready" to "merged" with a model turn only where the RFC's table names the thread.
- No write to a pull request for a head, claim or board that changed after the read.
- Planning items and plan items use the claim, guard, question and restart code of a task.
- Each decision is a pure function with one test per case.

**Non-Goals:**
- Onboarding, moving a live board, or removing the old conductor (#190).
- Changing the fix bound, the head review or the ready gate. They stay in the thread.
- Interrupting a running planning turn to deliver a refresh.

## Decisions

### D1. Layout

| File | Content |
|---|---|
| `src/conductor/turns.mts` (new) | What every phase shares, moved unchanged out of `task-run.mts`: the state helpers, the turn guard loop, the turn, the result routes, the question route, the takeover |
| `src/conductor/care-run.mts` (new) | The care loop: rounds, care turns, care writes, waits |
| `src/conductor/item-run.mts` (new) | What differs in an item run: its first brief and the check of its `done` |
| `src/conductor/task-run.mts` | Claim, plan, switch, apply, restart; calls the two above |
| `lib/pr.mts` | Reads only: the care read and its decoding |
| `lib/care.mts` (new) | `decideCare` and the guarded care writes |
| `lib/coverage.mts` (new) | Whether a head is covered |
| `lib/refresh.mts` (new) | The tick's refresh |

The move into `turns.mts` is its own commit with no behaviour change, so that the existing tests prove it. Without the move, `care-run.mts` and `item-run.mts` would import `task-run.mts`, which imports them.

### D2. The care loop

After an accepted implement `done` and the write of "Run phase" care, the run repeats rounds. Round `n` is one step `care-<n>` that reads everything and calls `decideCare(read, state)`, then one action:

| Action | When (first match) | What follows |
|---|---|---|
| `merged` | The pull request is merged | Read the issue, end `completed` |
| `closed` | Closed without a merge | End `stopped`, code `pr-closed` |
| `auto-off` | Auto-merge is on and the head is not covered | Write, then the next round |
| `turn` | An open case whose key is not handled | Care turn (D4) |
| `checks` | A required check is running or has no result yet | The checks wait below |
| `update` | Behind and otherwise ready, and this head and base tip were not tried | Write, then the next round after at most 2 minutes |
| `arm` | Auto-merge is off, the head is covered and not tried, not a draft, mergeable, checks passed or none, no case open | Write, then the next round |
| `reviewer` | Not tried in this run, no request and no review | Write, then the next round |
| `wait` | Otherwise | Wait on `<run id>/care`: 24 hours, or 2 minutes while `mergeable` is `UNKNOWN` |

**The checks wait.** The engine's wait knows only checks that GitHub already lists. It returns at once when a required check has not been reported, so it must not be the only wait. The run therefore uses `prWait` until checks, at most 10 minutes, only when `gh pr checks` lists a pending required check and no `prWait` for this head returned before its limit with a check still pending. A wait that ran its full 10 minutes is simply repeated. Otherwise it waits on `<run id>/care`: 2 minutes for the first five such waits of a head, 24 hours after that, with the tick's signal as the wake. So no path starts a new round without a wait, and a check that never reports costs one round per tick.

**Otherwise ready** means all of: not a draft; `mergeable` is `MERGEABLE`; required checks passed or none; `reviewDecision` is `APPROVED` or empty; `mergeStateStatus` is not `BLOCKED`, `DIRTY` or `DRAFT`; the head is covered; no case is open (D4).

State is kept in the run and rebuilt by replay: the keys handled, the heads tried for arming, the head and base pairs tried for an update, whether the reviewer was asked, and the notices sent. The loop starts with the head of the implement `done` as tried when the first round finds it covered, also in a restarted run: that phase ends only when auto-merge is armed or cannot be armed, so an unarmed head was tried. A head leaves the tried set when the run turns auto-merge off for it, and when a care turn began with auto-merge on and the next round finds it off on the same head: the thread turned it off before a push it did not make. When the owner turns it off between two turns, the head stays tried and the run leaves it off. It needs no store entry, because only this run uses it. A restarted attempt starts with empty state and the cut-off of its own launch, as today.

**The read** is one `gh pr view` (state, draft, mergeable, merge state, review decision, head, base name, auto-merge, body, comments, reviews, review requests), `gh pr checks --required`, the inline comments, the permission of each new author, the compare API for `behind_by` and the base tip, and D3's git work only when the body does not name the head. A failed read throws, so the engine retries the step and then pauses the run, as for every other step.

**Wake.** The round's step `care-<n>` writes the marker for what follows into the run record: `waiting: { kind: 'checks', pr }` before a `prWait`, and `waiting: { kind: 'care', pr }` in every other case but a care turn, whose guard step removes it. The care loop's waits pass no marker to the engine, so nothing clears it when a wait returns: it stays until the next round has read the pull request. The engine writes and clears the marker of every other marked wait in recorded steps too, so a replay writes nothing. Before the question about auto-merge the marker is removed. In Reconcile every tick sends that channel a signal, when the run is `running` or `waiting` and not queued. A restarted run queued for its repeated proof is already awake: it gets no signal, and a trusted merge does not cancel it. A paused run gets none, and no exemption from the owner table, because a signal cannot resume it. It is sent after a fresh read that the board still names this server and the record still holds the marker. A tick started by a webhook does the same, so a merge or an issue close wakes the run at once. A signal that arrives after the run left the wait is kept by the engine and costs one extra round. So a run that was just woken, or that just armed and merged at once, is signalled and not cancelled by the next tick.

The wait on checks is limited to 10 minutes, so comments are found as often as by the tick. The delay from the last check to the next round is measured on the pilot. If it is judged too slow, `check_run` and `check_suite` with action `completed` are added to the webhook filter, the hook registration and its check, with a `conductor-triggers` delta.

Considered: `pullRequests.act` for the writes. Rejected because it takes no expected head, so a push between the read and the write could not be refused by GitHub. Considered: keeping a fingerprint in the tick. Rejected in the brainstorm (Alternative C).

### D3. Coverage

`covered(head)` is true when a `Head review:` line of the body names the head, by the parser `lib/pr.mts` has today. Otherwise the run fetches the base and the branch in the project folder into private refs `refs/project-conductor/<run id>/{base,head}`, deleted in the same step, and walks back from the head:
1. A commit named by a line: covered.
2. A commit with two parents whose second is an ancestor of the base tip, and for which `git merge-tree --write-tree <p1> <p2>` exits 0 and prints the merge's own tree: go on with the first parent.
3. Anything else: not covered.

The walk ends after 50 commits as not covered. A body with a `Head review stopped` line without `, cleared` is never covered. The rule is the merge half of `head-review-coverage` › "exempt commits". The other half, commits that change only `openspec/changes/`, is left out on purpose: the RFC names only the clean merge.

The code is written again in `lib/coverage.mts` and not imported from `src/hooked-rules/`: the conductor is installed outside the repository and gets no shared files, and that module judges a whole pull request and not one head.

### D4. Cases and the care turn

`careCases` returns cases with these keys:

| Kind | Key | Condition |
|---|---|---|
| `check` | `check@<head>/<name>/<completedAt>` | A required check failed or was cancelled; `head-review` is left out while the head is not covered |
| `conflict` | `conflict@<head>/<base tip>` | `mergeable` is `CONFLICTING` |
| `comment` | `comment/<id>`, `review/<id>`, `inline/<id>` | Made after the cut-off by an account with write access that is not the agent; a review with state `APPROVED` and an empty body is left out |
| `draft` | `draft@<head>` | Draft, the required checks passed, and no conflict |
| `unreviewed` | `unreviewed@<head>` | Not covered, not a draft, the required checks passed, and no conflict |

The first two and the last two kinds are **state cases**: they are open as long as the condition holds, also after a turn handled them. A `comment` case is an **event case**: it is closed once a turn that got it returned `done`. So an addressed comment blocks neither an update nor arming, and gives no notice.

**The required checks** are read as the ready gate of finalize reads them. The names the base requires come from `repos/<repo>/branches/<base>` (its protection) and `repos/<repo>/rules/branches/<base>` (its rulesets), and the results from `gh pr checks --required`. A required name with no result yet counts as pending, so a head pushed a moment ago is never read as "no checks". `head-review` is left out of both lists while the head is not covered. The class `passed` includes a base that requires nothing. When a care turn made the head covered, the old failure of `head-review` stays on GitHub until the edit of the body has run the check again. So a failed `head-review` that completed before the last care turn ended counts as pending for the first five checks waits after that turn, and as a failed check after that.

A `draft` or `unreviewed` key counts as handled only after two turns, because a first turn can find the gate closed again, for example by a new comment. Every other key is handled by one.

One turn gets all unhandled cases of a round. `care.md` holds them as quoted data: the kind, the check's name and link, or the remark's link. The text of a comment is not put into the brief; the thread reads it on GitHub and applies its own trust rules.

The turn uses the existing guard and routes with the phase `care`:
- **Model:** the thread keeps the model it has. The guard resolves the `implement` cell for the command character only. Neither an ordinary nor a restarted run ends because the board's implement cell changed during care.
- **`done`** needs a 40-character head and names the phase `care`. The keys of that turn count as handled. The head does not count as tried.
- **Stuck** judges only Run phase `plan` and `implement`, as today, so an item in care is never restarted automatically. A care turn that fails ends the run stopped with a notice, and the owner restarts it.
- **Arming:** in care only the run arms. The thread turns auto-merge off before its first push and never turns it on. It returns `done` after the `Head review:` line, or after its push when the ready gate does not hold yet. The run then waits for the checks, gives the next turn if the new head is not covered, and arms when the head is covered and the checks passed. A turn therefore never waits for checks only to arm.
- **`question`, `waiting`, `stopped`** are routed as in implement. Their follow-up turns stay in the phase `care`, and the keys count as handled at the `done`.

When a state case with a handled key is still open in a later round and nothing else is to do, the run sends the board thread one notice per key and goes on waiting. This replaces the care pause.

**The worktree.** After a branch update the thread's worktree is behind. `care.md` says so, and `workflow-run.md` gives the commands: `git fetch origin <branch>`, then `git merge --ff-only origin/<branch>` when the worktree has no commit of its own, else `git rebase --rebase-merges origin/<branch>`. Only local-only commits are replayed, so no pushed commit changes. A rebase that conflicts is aborted and returned as a `question`. An integration test runs exactly these commands, taken from the reference, on a real repository.

### D5. Care writes

Every care write is one step with the same four parts: guard, fresh read, write, read back.

1. **Guard.** The turn guard's claim check without a brief: the board names this server, the claim fields hold, no foreign `blocked`, no takeover (D6). A hold waits on `<run id>/hold` and then starts a new round. A failed guard stops the run, and a merge found by it settles.
2. **Fresh read.** The head is still the round's head and the write's own condition still holds. Otherwise the step answers `changed`, nothing is written, and the next round decides again.
3. **Write:**

| Write | Call | Refused by GitHub when the head moved |
|---|---|---|
| Update | `gh api -X PUT repos/<repo>/pulls/<n>/update-branch -f expected_head_sha=<head>` | Yes (422) |
| Arm | `gh pr merge <n> --repo <repo> --auto --<method> --match-head-commit <head>` | Yes |
| Auto-merge off | `gh pr merge <n> --repo <repo> --disable-auto` | Not needed: off is safe for any head |
| Reviewer | `gh pr edit <n> --repo <repo> --add-reviewer <repository owner>` | Not needed |

4. **Read back.** Arm and off read `state` and `autoMergeRequest` again. The printed state decides, never the exit code.

The outcome of a write is a value: `done`, `changed`, or `refused` with the redacted reason. After an update answered 422 the step reads the head again: a moved head is `changed`, the same head is `refused`, for example for a conflict or a branch that is no longer behind. Any other failed update, an arm whose read back shows off, and a failed reviewer request (the owner is an organization or the author) are `refused`. Every update, arm and reviewer request that was sent counts as tried, whatever its outcome, so no write is repeated for the same head and base tip. An accepted update arrives a little later; the next round reads it. Auto-merge that cannot be turned off after a second try is the one refusal that needs the owner at once: the run asks, as `care-github.md` does today, with the choices `go on` and `stop`. `go on` starts a new round, which reads the pull request again and makes one more pair of tries when auto-merge is still on.

The merge method is squash, else merge, else rebase, by what the repository allows. `gh pr merge --auto` merges at once when nothing is missing any more; the next round then finds the merge. This is how finalize arms today.

### D6. Takeover

The guard of every turn and every care write also refuses when this attempt is taken over: the run record holds `takeover` or `ownerCancel`, or the issue holds a takeover comment of the agent for this claim. For an ordinary run the comment must name this run, so one of an earlier run of attempt 1 counts for nothing, as in the tick. For a restart run it must be for its attempt and not in `takeoversSeen`. The write of the takeover comment itself is exempt. The run then ends `stopped` with code `takeover` and gives no turn. The one turn that records the owner's "take over" is exempt, as it is from the hold. A launched restart's first guard that finds only its own recorded take over also skips the hold, and the take over is recorded before the question label is released, so a replay finishes the record-only turn instead of holding on the run's own label. A failed read of the comments fails the step, so an unread takeover is never read as none.

This closes the case "a run entered again after an interruption": a paused run that is resumed passes the guard before its next care write, whose guard is in the write's own step, and before its next turn. One window stays, known from #187: when the run stopped between a guard step that passed and the turn it guards, the replay uses that pass. It stays as it is: a guard with a fresh name would run again for every earlier turn at each replay. The pull request's takeover proof names this window.

### D7. Item runs

`phaseAdmission` admits Phase Planning and plan markers and names their kind. The kind is kept in the claim facts as the optional `item: 'planning' | 'close'`, so a resumed or restarted run knows it. Facts without the field are a task's.

- **Questions:** the route is unchanged, but the question text of an item run goes uncut into the issue comment and the ask, where a task's is cut to 500 characters: the owner agrees to the exact closing entry, and a restarted close run finds its entry in that comment. A question over 60,000 characters, about what a GitHub comment holds, is an invalid result. The board thread's notice stays short. The comment names the phase `plan`, the one a restart resumes in.
- **Claim, holds:** unchanged. The branch is `chore/<n>-<slug>`.
- **Model:** the phase `item` resolves the `plan` cell.
- **Guard:** unchanged, with one exception for a close run. The guard refuses an issue whose body changed since the look, but a close run replaces its plan item's body before it closes the milestone, and may have to ask after that. So for `item: 'close'` a changed body passes when every edit after the recorded one was made by the agent, none is deleted and the edit list is complete. When the body had no edit at the look, GitHub adds an entry for the original text with the issue's author; that oldest entry is left out of the check. An edit by anyone else still stops the run. Tasks and planning items keep the strict rule.
- **First brief:** `planning.md` or `close.md`, on the plan model. The review sentence is in `planning.md` only.
- **`done`:** `{"kind":"done","phase":"item"}`; a head is ignored. The run reads the issue. Closed, for any reason, ends the run `completed`. Open ends it `stopped` with code `check-failed`.
- **Thread.** "Run thread" is written after the first turn has returned, and an item run often closes its issue in that turn. Today that write needs an open issue, and so do steps 12 to 14 of a restart. In an item run these four writes ("Run thread", the completion comment and the label decision, and the check of the thread before them) also pass with the issue closed. Then Status is not compared, because the board may set it to Done on a close; every other field is. The result is routed after them, so a `done` reaches its check, a restart's own `blocked` is removed, and Settle finds the thread. A close run's body exception holds for these guards too. The tests: a first turn that closes the issue, for attempt 1 and for attempt 2, with Status changed to Done; and a restarted close run that asks after its body write.
- **No switch, no "Run phase" write, no pull request.** A `waiting` for `checks` is an ordinary wait.
- **Restart:** only in "Run phase" `plan` or empty. Any other phase is refused before any write with "an item run resumes only in plan, not <phase>". The brief holds `restart-planning.md` or `restart-close.md` as its restart paragraph.
- **Tick:** the skips in Start, Repair, Stuck and the owner's restart command go, and so does the list of skipped items in the status. A Ready Outline is still not started.

**Owner table, row 1.** Two exceptions:
- A run whose own trusted pull request merged and whose record shows the wait `care` is signalled and not cancelled, as the `checks` and `merge` waits are left alone today.
- An item run whose issue is closed is not cancelled while it works: its status is `running`, or `waiting` with a detail that starts with `agent `. A detail that starts with `queue ` counts too for a restarted run whose proof was stored (`isRestart` and `claim: 'complete'`): it proves itself again inside the pool after its first turn, before its record names the thread. If it was not launched yet, that proof refuses the closed issue itself. It closes the issue itself, then records its hand-off and returns `done`. The detail decides and not the record, because an ask and a wait on `<run id>/turn-<t>` leave no marker there. When it waits for an answer, a hold or a signal, it is cancelled with `settled`, as today. The tests cover an agent turn, an ask, a turn wait and a hold.

### D8. The owner's yes for a close

The question route calls a question a consent question when the first line of its text starts with `Close question:` and the run is a close run. For such a question:
- The ask's title says that only an answer on the Workflows page counts.
- The choice `answer` with an `answeredBySession` goes on as today.
- The choice `answer` without one posts no answer comment, changes no label and gives no turn. The board thread gets one notice, and the run asks again as `ask-<n>-<k>`, with `k` from 2.
- `take over` and a withdrawn question are handled as today, from every route.

The answer message of every run gets the line `Answered on the Workflows page: yes` or `no`. `close-run.md` step 4 accepts a yes in a workflow run only with `yes`. So a question whose first line the thread got wrong cannot close a milestone either. Step 7, which reads the issue after a restart, stays safe, because an answer that did not count is never posted as the answer.

### D9. Refresh

When the run gives its first plan brief, the guard step writes the board's cell into the run record as `told: '<cell or none>'`. A restart makes its first guard again on each replay; once its thread is launched, that guard does not write `told`, accepts the closed issue of an item run, settles a merged pull request in every resume phase, and compares no model after the apply turn has returned. The step that checks a plan `done` or an item `done` removes it. In a new phase between Stuck and Start, the tick sends the refresh for an item when all of these hold on a fresh read:
- the item is open, claimed, in "Run phase" `plan`, without a `blocked` other than its restart's own, its current attempt has an unfinished run, and Stuck did not judge it dead;
- its open run's record holds `told`, and that differs from the board's `model.review` as written, or `none`;
- the thread is titled with the launch key, not archived, has an active run or background work, and no pending request. It is the one "Run thread" names. During the first turn that field is still empty, and Stuck answers `unknown`; then it is the one live thread that Repair's exact launch-key search finds. Several matches or a failed search send nothing. A test covers the first planning turn with an empty "Run thread".

It first sets `refreshing: 'sending'` in the record, only while `told` is still there. Then it renders `refresh.md` and sends it with `t3 thread send <id> -`. A successful send queues the message behind a running turn, which `t3 thread show` does not show until the turn ends, so the send itself counts as sent: the tick sets `refreshing: 'sent'` and writes the new cell to `told`, only while `told` is still there. The mark `sent` needs only the mark `sending`, so a plan that ended in between does not make the switch wait. A failed send removes `sending`. If the write of `told` fails, the next tick sends the same message again, which changes nothing in the thread. A refused or failed step ends the refresh for that item only.

`told` is in the record because `t3 thread show` returns only the latest messages, and a long planning turn pushes the start instruction out of them.

**Effect.** A running planning turn keeps its reviewer to its end. The message then gets a turn of its own, which only updates the run mark and the `Reviewer:` listing and returns no result. The next planning turn, after an answer or a wait, uses the new cell. If the planning turn was the last one, the mark's hand-off is `step-done` and the thread changes nothing; the apply instruction carries the new cell, read at the start of that phase as today. The pilot records this.

**The switch.** The extra turn could still run when the run starts the switcher, which then would configure a working thread. So the step that removes `told` also reads `refreshing`. When it is set, the run waits until it reads `sent` and the thread is idle before the first switch attempt, with the 30 looks of one minute that the switch uses today (steps `idle-0-<i>`), and goes on to the switch when they are used up. Both sides change the record atomically, so either the run sees `refreshing`, or the tick no longer finds `told` and sends nothing.

A workflow thread accepts the refresh by its form and by its `Run:` and `Launch key:` lines, whatever role the host shows, like the fresh-session message. It can only change the reviewer.

### D10. Writes and their guards

| Write | Guard | Refused when |
|---|---|---|
| Branch update, arm, auto-merge off, reviewer | D5 | The claim, the board's server, the label, a takeover or the head changed |
| Care signal (tick) | Board names this server, run open, record still `care` | Any of them changed |
| Refresh message and the new `told` (tick) | D9's fresh read | Any of its conditions changed |
| Notice of an open case, notice of an answer that did not count | Board names this server; once per key by the notice entry | The board changed, or the notice was sent |

### D11. Skill texts

- `workflow-run.md`: new sections Care turns, Item runs and Refresh. "No report and no watch" names the care turn. The kinds of `done` get `care` and `item`.
- `care-github.md` and `SKILL.md`: the clean-merge exception, written once under "A covered head" and referred to from each place of the proposal's first list. It holds for a run of the old conductor too. What such a thread must not do is unchanged.
- `item-run.md` and `close-run.md`: how each step ends in a workflow run.
- `milestone-breakdown` and `task-publishing`: in a workflow run the yes is the answer message with `Answered on the Workflows page: yes`.
- `board-thread.md`: for a close question, send the owner to the Workflows page. `cli.mjs answer` refuses an answer to such a question with the same pointer; `--take-over` stays allowed.

## Risks / Trade-offs

- [A pull request that stays open for weeks adds about 144 rounds a day to the journal] → The pilot records the journal's size and the time one wake takes after a day. The care markers are written in recorded steps, so a replay repeats no store write. If it matters, Alternative C can reduce the rounds later with no contract change.
- [`mergeStateStatus` reads `BLOCKED` for a branch that is behind in a strict repository, so no update is made] → The pilot sets "require branches to be up to date" for this proof and records the state GitHub reports. The design treats `BLOCKED` as closed, so the error is a missing update and never a wrong one.
- [Two ticks signal the same wait] → The second signal is kept and costs one more round.
- [The thread and the run write to the same pull request at once] → The run writes only between turns, and a refresh turn writes nothing to GitHub.
- [A comment that arrives during a care turn is handled by that turn and again by the next one] → The second turn finds nothing to do. This costs a turn and misses nothing.
- [An owner turns auto-merge off by hand for a head the run armed] → The head counts as tried, so the run leaves it off.
- [A required check never reports] → The run takes one round per tick, so merges and comments are still found and nothing spins. The check is the owner's to fix, as today.

## Migration Plan

1. Merge needs the pilot proofs. For them, end the pilot board's open runs, then install with `node skills/project-conductor/assets/conductor/cli.mjs install`, which refuses while a run is unfinished.
2. Raise the task workflow's version to 3 and the tick's to 2, since both bodies change.
3. Records written before this change have no `told` and no `item`: no refresh is sent for them, and they count as tasks.
4. Rollback: install the previous build the same way. Records with the new optional fields stay readable, because the old code ignores them.

Live boards are run by the old conductor and are not touched.

## Open Questions

None blocks the specs. The pilot answers four of the RFC's: reviews as a wake for care, write actions on a pull request, the delay after checks, and refresh during a planning turn.
