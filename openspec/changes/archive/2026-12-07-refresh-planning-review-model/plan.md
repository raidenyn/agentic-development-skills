# Refresh the Review Model of a Planning Run: Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** A wake tells a working run in planning when the board's `model.review` changed, and the run uses the new reviewer from its next round on.

**Architecture:** A wake step Refresh after Stuck reads the run thread's own messages, decides with one `jq` fence and sends one message with `t3_thread_send`. `task-run` gets a section that handles the message: it updates `reviewModel` in the run mark and lists the new reviewer.

**Tech Stack:** Markdown skills, `bash` and `jq` fences, strict TypeScript tests on `node:test`.

**Spec:** `openspec/changes/refresh-planning-review-model/` (`design.md`, `specs/conductor-wake/spec.md`, `specs/task-run-thread/spec.md`)

## Global Constraints

- Never edit `skills/*/assets/` or `.agents/harness/`; this change touches no shipped tool, so no `tool.json` bump.
- Never edit `openspec/schemas/superspec/` or `openspec/decision-policy.md`.
- `openspec/specs/` changes only at archive, from the delta specs.
- The wake never resolves the review cell: it is copied as written.
- Keep the numbers and anchors of the wake's steps (`#4-stuck`, `#5-start`, `#6-parked`): other pages link to them.
- Conventional Commits; each commit message ends with the session's attribution line.
- In the code blocks below, a block that itself holds fences is wrapped in four backticks; copy its content only.

## Review Focus

- The owner changes the cell and changes it back: the newest message decides, not any message (test "changed back").
- Two pages of messages with the newest one on page 1: the newest by `position` decides (test "two pages").
- A cell with a quote or another shell character: the cell is read from `settings.json` by `jq`, never put in the command (test "a cell with shell characters").
- `attempt 1` and `attempt 10`: the launch key line is compared whole (test "another attempt").
- A CRLF message: the `\r` is trimmed (test "CRLF").

---

## Task 1: Review refresh in `task-run` (tasks.md 1.1)

**Files:**
- Modify: `skills/task-run/SKILL.md` (a new section between `## Run mark` and `## Ask the owner`)
- Modify: `skills/task-run/references/run-mark.md`
- Modify: `skills/task-run/references/care-github.md` (Routing, "Told apart." and "Its own run.")
- Test: `tests/integrations/project-conductor/refresh.test.mts` (created here)

**Interfaces:**
- Consumes: `fenceStartingWith(doc, first, lang?)` and `runFence(script, fill, files, options?)` of `tests/support/doc-fence.mts`; `first` is a string used as the source of a regular expression, so escape `$`, `(` and the like.
- Produces: the section name `Review refresh` (anchor `#review-refresh`), which Task 2's message names, and the test file Task 2 extends.

- [ ] **Step 1: Write the failing test.** Create the test file. It reads `skills/task-run/references/run-mark.md`, takes the `bash` fence that starts with `refreshed=`, and runs it with `runFence` on a git repository made in `options.prepare` with `git init -q`, the fixture mark written to `.git/agent-harness/conductor-run.json`. Fill `<Review model>`. The mark before:

```ts
const MARK = {
  issue: 'https://github.com/o/r/issues/7',
  launchKey: 'o/r#7 attempt 1',
  attempt: 1,
  conductorThread: 'conductor',
  phase: 'plan',
  reviewModel: 'a/b#high',
  reviewRounds: 5,
  handoff: null,
  question: null,
};
```

Tests and assertions:
  - `the refresh command changes only reviewModel`: with `c/d#low`, the mark deep-equals `{ ...MARK, reviewModel: 'c/d#low' }`.
  - `the refresh command writes null for none`: with `none`, it deep-equals `{ ...MARK, reviewModel: null }`.
  - `the refresh command keeps a waiting run waiting`: with `handoff: 'waiting'` and `question: 'Which?'` in the mark, both are unchanged and `reviewModel` is the new cell.
  - `the refresh command keeps the mark of an implement phase and of a reported plan`: with `phase: 'implement'`, and with `handoff: 'plan-reported'`, the exit code is not 0 and the file's bytes are unchanged.

- [ ] **Step 2: Run it and see it fail.** Run `node --test tests/integrations/project-conductor/refresh.test.mts`. Expected: FAIL, `block not found: refreshed=`.

- [ ] **Step 3: Add the command to `run-mark.md`,** after the "Record a hand-off with:" fence:

````markdown
Record a [review refresh](../SKILL.md#review-refresh) with this command, in phase `plan` only. It changes `reviewModel` and nothing else, and it fails, leaving the mark as it is, in another phase or once the plan is reported:

```bash
refreshed='<Review model>'; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"
jq --arg model "$refreshed" 'if .phase != "plan" or .handoff == "plan-reported" then error("no refresh in this phase") else . end
  | .reviewModel = (if $model == "none" then null else $model end)' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```
````

Change its `reviewModel` bullet to: "`reviewModel`: the `Review model` cell of the instruction, or of a later refresh message, as written, `null` for `none`."

- [ ] **Step 4: Add the section to `SKILL.md`,** between Run mark and Ask the owner:

```markdown
## Review refresh

When the board's review model changes while a run is in planning, the conductor sends a **refresh message**: its first line names this section, and its lines are `Launch key:`, `Phase: plan` and `Review model:`. It is neither an instruction to start nor the owner's answer.

Act on it only when its `Launch key` equals the mark's `launchKey`, the mark's `phase` is `plan` and the phase report is not sent. Otherwise change nothing; when the plan is reported, end the turn. A message that arrives before this run's mark is written is handled right after the mark is written. Then:

1. While a reviewer or fixer you started still runs, let it finish first: end the turn again when it runs in the background. Do steps 2 and 3 before the next round starts and before the phase report.
2. Set `reviewModel` with the refresh command of [run-mark.md](references/run-mark.md), in its own foreground shell call.
3. The sentence `Use <cell> for review.` on its first line is a newer conductor sentence for the `planning reviews` (Rules › Reviewer). List it under "Decided without you" of the change's `brainstorm.md` (once that file exists) as a new `Reviewer:` line. For `Review model: none`, list `Reviewer: default for planning reviews (owner instruction: "Review model: none")`. A reviewer the owner named in the thread still wins: then list nothing for the reviews it covers.
4. Go on with the work the message interrupted. The next review round runs on the new reviewer, also in a review that has begun or runs on its fallback; completed rounds still count. Do not restart planning and send no report. A mark that is `waiting` stays `waiting`: run no answer handshake, and end the turn.
```

In the same file, the `Review model` row of the fields table stays as it is.

- [ ] **Step 5: Change `care-github.md`, Routing.** In "Told apart.", the exception becomes: "unless it is a start or apply instruction, which follows Hand-offs, or a refresh message, which follows [Review refresh](../SKILL.md#review-refresh)". In "Its own run.", "A start or apply instruction is never routed" becomes "A start or apply instruction or a refresh message is never routed".

- [ ] **Step 6: Run the test.** Run `node --test tests/integrations/project-conductor/refresh.test.mts`. Expected: PASS, 4 tests.

- [ ] **Step 7: Commit.** Tick 1.1 in `tasks.md`, then:

```bash
git add skills/task-run tests/integrations/project-conductor/refresh.test.mts openspec/changes/refresh-planning-review-model/tasks.md
git commit -m "feat(task-run): take a new review model during planning"
```

## Task 2: The Refresh step in `run-github.md` (tasks.md 2.1)

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (a section `## Refresh` between `## Stuck` and `## Parked`; `### Refresh message` at the end of `## Instructions`)
- Test: `tests/integrations/project-conductor/refresh.test.mts`

**Interfaces:**
- Consumes: `DOC`, `fenceStartingWith`, `runFence`; the section name `Review refresh` from Task 1; `<work>/settings.json` (`.model.review`) and `<work>/stuck.tsv` of the wake.
- Produces: the section anchor `#refresh`, the message anchor `#refresh-message`, the file `<work>/refresh.tsv` with the actions `same`, `sent`, `wait`, `unknown` and `failed`.

- [ ] **Step 1: Write the failing tests.** Add to the test file a helper `refresh(c)` that takes the fence starting with `cat > <work>/refresh.jq <<'EOF'`, fills `<f>` `o-r-7`, `<conductor id>` `conductor` and `<launch key>` `o/r#7 attempt 1`, and writes `settings.json` as `{"model":{"review":<c.review>}}` and each page as `refresh-o-r-7-<k>.json`, `{thread, items}`. The default thread is `{title: 'o/r#7 attempt 1', archived: false, pendingRequestCount: 0, activeRunId: 'run-1', pendingBackgroundTasks: []}`. The default message is from sender `conductor`, at position 0, and holds `Launch key: o/r#7 attempt 1` and `Review model: a/b#high`. The board's default cell is `c/d#low`. Each case asserts the whole trimmed output:

| Case | Output |
|---|---|
| a changed cell | `send a/b#high -> c/d#low` |
| the same cell | `same a/b#high` |
| a refresh message at position 9 with `c/d#low` | `same c/d#low` |
| changed back: told `a/b#high`, then `c/d#low`; the board has `a/b#high` | `send c/d#low -> a/b#high` |
| two pages: page 1 holds position 120 with `c/d#low`, page 2 position 0 | `same c/d#low` |
| no `model.review` line (`null`) | `send a/b#high -> none` |
| `model.review: none`, told `none` | `same none` |
| a cell with shell characters, `x/y'$(id)#low` | `send a/b#high -> x/y'$(id)#low` |
| CRLF line ends in the message | `send a/b#high -> c/d#low` |
| no active run, one background task | `send a/b#high -> c/d#low` |
| no active run, no background task | `wait the thread is not working` |
| one pending request | `wait pending request` |
| an archived thread, and one with another title | `wait the thread is archived or renamed` |
| the newest conductor message is an apply instruction (`Phase: implement`) | `wait the apply instruction was sent` |
| the message is from another thread, or from no thread | `unknown no instruction with a review model found` |
| another attempt: the message holds `Launch key: o/r#7 attempt 10` | `unknown no instruction with a review model found` |

Add two tests of the message text, the `text` fence that starts with `The board's review model changed`:
  - `the refresh message is not an instruction`: it has no line starting with `Head:`, no line `Phase: implement`, no `phase-done`, and its first character is neither `/` nor `$`.
  - `a filled refresh message is found by the fence`: fill `<start review sentence>` with ` Use c/d#low for review.`, `<launch key>` and `<model.review cell, or none>`; the first line ends with `Use c/d#low for review.`, and as the newest message of the thread it gives `same c/d#low`.

- [ ] **Step 2: Run them and see them fail.** Run `node --test tests/integrations/project-conductor/refresh.test.mts`. Expected: FAIL, `block not found`.

- [ ] **Step 3: Add the section `## Refresh`** between Stuck and Parked:

````markdown
## Refresh

Refresh tells a run that is still in planning when the board's `model.review` changed. It runs right after [Stuck](#stuck) and before Start, on each item whose line in `<work>/stuck.tsv` is `ok` and whose "Run phase", last read back in this wake, is `plan`. It does not run when Stuck did not run. It writes nothing on GitHub, and it never resolves the review cell. Anchor: `#refresh`.

Every line of Refresh goes to `<work>/refresh.tsv`, one per item, as `<repo>#<issue>\t<action>\t<detail>`, with the actions `same`, `sent`, `wait`, `unknown` and `failed`. `<f>` is `<owner>-<name>-<issue>`, and `<launch key>` is `<repo>#<issue> attempt <Attempt>`. Take the items one at a time.

**The read.** Call `t3_thread_read` with `threadId` the "Run thread", `view` `"messages"`, `limit` 100, `runLimit` 50 and `maxCharsPerItem` 20000. Save the whole answer to `<work>/refresh-<f>-1.json`. When it holds no message of the conductor with the line `Launch key: <launch key>` and a `Review model:` line, and `earlierPosition` is not null, read the next page with `beforePosition` set to it into `<work>/refresh-<f>-2.json`, and so on. A failed read is `failed`, with the error.

**The decision.** The newest message of the conductor with the launch key and a `Review model:` line holds the cell the run was told last: the [start instruction](#start) or a later [refresh message](#refresh-message). The fence prints one line:

```bash
cat > <work>/refresh.jq <<'EOF'
def cell: if . == null or . == "" then "none" else . end;
($settings[0].model.review | cell) as $new
| .[0].thread as $t
| ([.[].items[]? | select(.type == "user_message" and .senderThreadId == $me)
    | {position, lines: ((.text // "") | split("\n") | map(rtrimstr("\r")))}
    | select(.lines | index("Launch key: \($key)") != null)
    | .told = ([.lines[] | select(startswith("Review model: ")) | ltrimstr("Review model: ")] | first)
    | select(.told != null)] | max_by(.position)) as $last
| if $t.archived == true or $t.title != $key then "wait the thread is archived or renamed"
  elif $last == null then "unknown no instruction with a review model found"
  elif ($last.lines | index("Phase: implement")) != null then "wait the apply instruction was sent"
  elif $last.told == $new then "same \($new)"
  elif $t.pendingRequestCount > 0 then "wait pending request"
  elif $t.activeRunId == null and ($t.pendingBackgroundTasks | length) == 0 then "wait the thread is not working"
  else "send \($last.told) -> \($new)" end
EOF
jq -rs --arg me '<conductor id>' --arg key '<launch key>' --slurpfile settings <work>/settings.json \
  -f <work>/refresh.jq <work>/refresh-<f>-*.json
```

- `same`, `wait` and `unknown` send nothing; the rest of the line is the detail. A `wait` item is looked at again at the next wake. A thread that is not working has reported its plan, and then the [apply instruction](#apply) carries the new cell, or it has stopped, and then a message would only reset the time [Stuck](#stuck) measures.
- `send`: call `t3_thread_send` with the [refresh message](#refresh-message). Mode `auto` reaches the running turn; `queue` would wait until planning is over. `freshContext` is left out on purpose, since the run keeps its context:

```json
{"threadId": "<run thread>", "message": "<the refresh message>", "mode": "auto"}
```

**The read-back.** Remove `<work>/refresh-<f>-*.json`, read again and run the fence again: the line must be `same` with the new cell. Then the item is `sent`, with `<old cell> -> <new cell>` and the thread id. A failed send or another line is `failed`, with the error or the line. The next wake looks again, and a second message with the same cell changes nothing in the thread.

The wake's report lists every line of `refresh.tsv`, or why the step did not run.
````

- [ ] **Step 4: Add `### Refresh message`** at the end of `## Instructions`:

````markdown
### Refresh message

Sent with `t3_thread_send` in [Refresh](#refresh), in mode `auto` without a fresh context. `<launch key>` is `<repo>#<issue> attempt <Attempt>`:

```text
The board's review model changed while this run is in planning: follow Review refresh of the task-run skill.<start review sentence>

Launch key: <launch key>
Phase: plan
Review model: <model.review cell, or none>
```

It starts with no command, and it holds no `Head:` and no `Phase: implement` line, so [Switch](#switch) never takes it for the apply instruction.
````

- [ ] **Step 5: Name Refresh where `run-github.md` lists the steps.** In Preflight's first sentence ("before Repair, Settle, Advance, Stuck and Start") and its "An identity failure" and "A wake-wide gap" bullets, add Refresh after Stuck. In [Read again](#read-again), the settings block's "Every `gap` line" sentence and the "No `board read` line" sentence, leave the text: Refresh does not run without Stuck.

- [ ] **Step 6: Run the tests.** Run `node --test tests/integrations/project-conductor/*.test.mts`. Expected: PASS.

- [ ] **Step 7: Commit.** Tick 2.1, then:

```bash
git add skills/project-conductor/references/run-github.md tests/integrations/project-conductor/refresh.test.mts openspec/changes/refresh-planning-review-model/tasks.md
git commit -m "feat(project-conductor): tell a planning run about a new review model"
```

## Task 3: Refresh in the conductor's `SKILL.md` (tasks.md 2.2)

**Files:**
- Modify: `skills/project-conductor/SKILL.md`

**Interfaces:**
- Consumes: the anchors `#refresh` and `#refresh-message` and the actions of `<work>/refresh.tsv` from Task 2.
- Produces: nothing later tasks use.

- [ ] **Step 1: The order.** In Run one wake, item 5 becomes: "[Advance](#3-advance), then [Stuck](#4-stuck), with the restarts of stuck threads, then [Refresh](#after-stuck), then [Start](#5-start). None runs when the settings block has a gap; Stuck is also skipped when Advance did not run, Refresh when Stuck did not run, and Start at the end of the board." "One wake runs six steps once" stays: Refresh is the part After Stuck.

- [ ] **Step 2: The part After Stuck,** between `### 4. Stuck` and `### 5. Start`:

```markdown
### After Stuck

Reference: [Refresh](references/run-github.md#refresh) and [Refresh message](references/run-github.md#refresh-message). Spec: Refresh the review model of a planning run; Refresh only a working thread; Refresh message.

Refresh tells a run that is still in planning when the board's `model.review` changed. It runs on each item that Stuck left `ok` in "Run phase" `plan`, and not when Stuck did not run.

1. **Compare.** Read the run thread's messages. The newest one from this conductor with the item's launch key and a `Review model:` line holds the cell the run was told last. The [fence](references/run-github.md#refresh) compares it with the board's cell, as written, `none` when there is no such line.
2. **Send.** Only on `send`, and so only to a thread that is working: one [refresh message](references/run-github.md#refresh-message) with `t3_thread_send` in mode `auto`, read back. `same`, `wait` and `unknown` send nothing.

Every line goes to `<work>/refresh.tsv`. The step writes nothing on GitHub and resolves no model.
```

- [ ] **Step 3: The wake report.** After the `### Stuck` list of the template add:

```markdown
### Review model refreshed
- <repo>#<issue>: <same | sent | wait | unknown | failed>, <detail: for sent the old and the new cell and the thread id>
```

In the bullets below the template, after the sentence on Stuck: "Under Review model refreshed, list every line of `<work>/refresh.tsv`, or why the step did not run; its `same` lines may be left out, with their number." In the last bullet ("Nothing to do in this wake."), add "no refresh message was sent" to the conditions.

- [ ] **Step 4: The end of the board.** Refresh also runs there. In After Settle, item 2, "Advance and Stuck still run" becomes "Advance, Stuck and Refresh still run", and "the triggers are disabled after Stuck" becomes "the triggers are disabled after Refresh". In After Start, item 1, "after Advance and Stuck" becomes "after Advance, Stuck and Refresh". The frontmatter `description` stays: it is near its 1024 character limit, and no new message triggers the skill.

- [ ] **Step 5: Check the links and the size.** Run `node scripts/skills.mts validate` and `wc -l skills/project-conductor/SKILL.md`. Expected: valid, about 500 lines (487 before this task; a few over is accepted). Run `grep -n "^### After Stuck\|#after-stuck" skills/project-conductor/SKILL.md`: the heading and the link of step 1.

- [ ] **Step 6: Commit.** Tick 2.2, then:

```bash
git add skills/project-conductor/SKILL.md openspec/changes/refresh-planning-review-model/tasks.md
git commit -m "feat(project-conductor): run Refresh after Stuck in a wake"
```

## Task 4: README and the full check (tasks.md 3.1, 3.2)

**Files:**
- Modify: `README.md` (the rows `project-conductor` and `task-run`)

- [ ] **Step 1: The rows.** In the `project-conductor` row, after "switches a planned thread to the implement model,", add "tells a planning run when the review model changed,". In the `task-run` row, after "phase report,", add "a review model changed during planning,".

- [ ] **Step 2: Run the checks.** Run `pnpm install --frozen-lockfile`, `pnpm run check`, `node scripts/skills.mts validate`, `claude plugin validate .` and `openspec validate refresh-planning-review-model`. Expected: each exits 0. Fix what they report.

- [ ] **Step 3: Commit.** Tick 3.1 and 3.2, then:

```bash
git add README.md openspec/changes/refresh-planning-review-model/tasks.md
git commit -m "docs: name the review model refresh in the skills table"
```
