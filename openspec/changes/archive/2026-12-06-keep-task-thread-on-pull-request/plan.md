# Keep the Task Thread on Its Pull Request Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** In a conductor run, the task thread cares for its pull request from arming until merge or close: it sends one care report and holds one `until: "merged"` watch, fixes within a bound of 5 per root cause, and the conductor records "Run phase" `care`.

**Architecture:** This is a change to skill text and its fence tests. No shipped tool changes.
- The conductor's `skills/project-conductor/references/run-github.md` gains documented `jq` and `bash` fences: the half-done check with `<phase>`, the Switch decision fence, the Care write, and the `phase-unknown.txt` check. The integration tests extract and run them.
- `task-run` gains `references/care-github.md` with the care protocol, and short pointers in `SKILL.md`.
- The decision policy gains one row in both copies.

**Tech Stack:** Markdown skills; `jq`, `gh` and bash fences; Node 24 `node:test` integration tests in strict `.mts`; Biome.

**Spec:** `openspec/changes/keep-task-thread-on-pull-request/design.md` and `specs/` (task-run-thread, conductor-wake, superspec-onboarding); `tasks.md` in the same folder.

## Global Constraints

- `skills/task-run/SKILL.md` stays at most 85 lines (`tests/integrations/hooked-rules/delivery.test.mts`), keeps its Waiting phrases, and says only when to hand off.
- A skill `description` starts with "Use when", is at most 1024 characters, and has no `<` or `>`. Never add `version` to `.claude-plugin/marketplace.json`.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand. No `tool.json` bump: no shipped tool changes.
- Biome: a function has a cognitive complexity of at most 15 and at most 80 lines. Never suppress or raise a limit.
- Do not change existing tests to make them pass. `attempt-print.test.mts` needs exactly one bash fence each to contain `"assignees=`, `"launch-key=` and `end)"' <work>/board.json`; new fences must not repeat them.
- Use Conventional Commits; every commit ends with the session's attribution line.
- Tasks map to `tasks.md` ids, which the `apply:` block ticks:
  - Task 1 → 1.1;
  - Tasks 2–4 → 1.2 and 2.1–2.6;
  - Task 5 → 3.1–3.2;
  - Task 6 → 4.1–4.5;
  - Task 7 → 4.6–4.8;
  - Task 8 → 5.1–5.2.
- `care-github.md` points to the schema's finalize rules and restates none of them (SF single source).
- Verbatim values:
  - care report: `phase-done <repo>#<issue> attempt=<n> phase=implement seq=2 head=<sha>`;
  - watch: `until: "merged"`;
  - bound: 5;
  - entry line forms: `Care: attempt <n>, arming <sha> on <UTC time>.`, `…; handed off.`, `…; handed off; watched.`, `…; handed off; watched and reported.`, `…; ended by the owner.`, `Care: attempt <n>; ended by the owner.`;
  - ledger line: `- attempt <n>, <root cause>: <sha> …`, and after an owner's go-on `- attempt <n>, <root cause> (go-on <k>): …`.

## Review Focus

1. **CRLF in a thread message.** The half-done fence must still match an apply message whose lines end in `\r`, as today's `rtrimstr("\r")` does. Test in Task 2.
2. **A later phase that matches.** A `closeout` report, `seq` 3, on "Run phase" `closeout` must get `report-only not handled in M1`, not a stop. Test in Task 3.
3. **No `phase-unknown.txt` yet.** A wake with no failed write must answer `answer` for every item, with no error. Test in Task 4.
4. **Stop with no read-back in the wake.** The Stop phase falls back to the board read's "Run phase". Test in Task 3.
5. **The policy row copied with backslashes.** The row must hold plain backticks, never `` \` ``. Test in Task 5.

---

## Task 1: Judge cases for implement reports

**Files:**
- Modify: `tests/integrations/project-conductor/judge.test.mts`

**Interfaces:**
- Consumes: the existing `judgeBlock(doc)` and the case runner in that file.
- Produces: nothing new.

- [ ] **Step 1:** Add three cases to the existing parameterised runner (extend `Case` with `runPhase`, `phase` and `seq` when it lacks them), each for an implement report from the "Run thread" for the current "Attempt":
  - "Run phase" `implement`, `seq` 2 → route `check`;
  - `care`, `seq` 2 → `handled`;
  - `implement`, `seq` 1 → `check`.
- [ ] **Step 2:** Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/project-conductor/judge.test.mts`. Expected: PASS. The cases pin today's ranks.
- [ ] **Step 3:** Commit: `test(project-conductor): pin the Judge routes of implement reports`.

## Task 2: Half-done check with a phase

**Files:**
- Create: `tests/integrations/project-conductor/switch-care.test.mts`
- Modify: `skills/project-conductor/references/run-github.md` (Switch table row 1, Switch step 1's fence, Act step 3's read-back)

**Interfaces:**
- Produces in `switch-care.test.mts`, for the later tasks that add their cases to this file:
  - `fenceStartingWith(doc: string, first: string): string`, copied from `judge.test.mts`. `first` is a regex source, so callers escape `.`, `[`, `]`, `(`, `)`, `|` and `$`.
  - `runFence(script: string, fill: Record<string,string>, files: Record<string,string>): Promise<{code: number, out: string, ghCalls: string[], dir: string}>`. It makes a `tempDir()`, writes `files` into it, and replaces each placeholder key of `fill` (`<work>` included) in `script`. It puts a stub `gh` first on `PATH`, so no test can reach the real `gh`. The stub logs its arguments to `gh.log`, which becomes `ghCalls`, and answers from `files['gh-answer.json']` when present. Then it runs the script with `bash -e`. `dir` is the temp folder, so a test can read files the script wrote, such as `<work>/stop-<owner>-<name>-<issue>.md`; `runFence` does not remove it, and each test removes it in its own `finally`. Any placeholder left unfilled throws before the run.
  - Fence starts that later tasks use, escaped:
    - half-done: `jq -s 'add' <work>/thread-`;
    - fragments: `cat > <work>/fragments\\.graphql`;
    - reread: `cat > <work>/reread\\.graphql`, which also defines `reread()`;
    - Claim's state print: `jq -r '\\.\\[0\\] \\| "assignees=`;
    - Stop: `gh issue edit <issue> --repo <repo> --add-label blocked\\nprintf 'Run stopped`, whose first match is Stop's own fence, ahead of Stop without a report's.
    - Care: `field=\\$\\(jq -r '\\.fields\\[\\]`;
    - phase-unknown: `grep -qxF '<item id>' <work>/phase-unknown\\.txt`;
    - The items in a run: `set -o pipefail\\n: > <work>/unreadable\\.txt`.
  - The decision fence, the Care fence and the `phase-unknown` fence are unindented fences in `run-github.md` (the decision fence under `### 2.`), with `EOF` at column 0, so `fenceStartingWith` finds them.
- Produces in `run-github.md`: the step 1 fence now takes `--arg phase <phase>`.
  - `implement`: it matches a `user_message` from `$me` whose lines hold `Launch key: <key>` and `Phase: implement`, with any `Head:`.
  - Any other phase: it matches `Launch key: <key>` and `Head: <head>`, as today.

- [ ] **Step 1:** Write the tests `half-done matches an implement report by its Phase line`.
  - An implement report finds a message with `Launch key:`, `Phase: implement` and `Head: <other>` → exit 0, `true`.
  - The start message alone (`Launch key:` with no `Phase:` line) → `false`.
  - A plan report against `Head: <other>` → `false`; against its own head → `true`.
  - The same matches with `\r\n` line ends (Review Focus 1).
  Fill `<conductor id>`, `<repo>`, `<issue>`, `<attempt>`, `<head>`, `<phase>`, `<owner>`, `<name>` and `<work>`. The thread JSON goes in as `thread-<owner>-<name>-<issue>-1.json`.
- [ ] **Step 2:** Run the file. Expected: FAIL, because the fence has no `$phase`.
- [ ] **Step 3:** Edit step 1's fence to add `--arg phase <phase>` with the two branches above. Do the same for row 1 of the Switch table. Act step 3's read-back passes `--arg phase plan`. After `true`, write "Run phase" implement and read it back, for a plan report and for an implement report alike. If either fails, append `<item id>` to `<work>/phase-unknown.txt` and end the item for this wake. Only for an implement report, a successful read-back goes on: the same report is judged again from step 2 against "Run phase" implement.
- [ ] **Step 4:** Run the file. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(project-conductor): find the apply message for an implement report`.

## Task 3: Switch decision fence and Stop's phase

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (Switch table, Switch intro, steps 2–3, Stop)
- Test: `tests/integrations/project-conductor/switch-care.test.mts`

**Interfaces:**
- Consumes: `fenceStartingWith`, `runFence` (Task 2).
- Produces the decision fence in Switch steps 2–3. It is design §6's `jq -n` fence in `<work>/next.jq`, and its reasons are the Stop table's. Write it as:

  ```bash
  cat > <work>/next.jq <<'EOF'
  def place: {"plan": 1, "implement": 2, "closeout": 3, "care": 4}[.];
  if ($phase | place) > ($run_phase | place) then "stop phase \($phase) is later than Run phase \($run_phase)"
  elif $seq != ($phase | place) then "stop seq=\($seq), but phase \($phase) expects seq=\($phase | place)"
  elif $remote == "" then "read-head"
  elif $head != $remote then "stop head \($head) is not the remote head \($remote) of \($branch)"
  elif $phase == "plan" then "wait"
  elif $phase == "implement" then "care"
  else "report-only not handled in M1" end
  EOF
  jq -nr --arg phase <phase> --arg run_phase '<Run phase>' --argjson seq <seq> --arg head <head> \
    --arg remote '<remote head or empty>' --arg branch <branch> -f <work>/next.jq
  ```

  Step 2 runs it with `remote` empty. Step 3 runs it again only after `gh api` printed the remote head. The 404 stop ("<branch> has no remote head") and the other-failure `report-only` stay in step 3's prose, before the second run.
- The Stop section defines `<Run phase>` as the item's "Run phase" last read back in this wake, else the board read's value.

- [ ] **Step 1:** Write the tests `decision fence first run`, `decision fence second run` and `stop records the read-back phase`. Extract the fence with `fenceStartingWith(doc, 'cat > <work>/next\\.jq')`.
  - First run (`remote` empty):
    - implement, `seq` 1, on implement → `stop seq=1, but phase implement expects seq=2`;
    - a report of phase `care` on "Run phase" implement → `stop phase care is later than Run phase implement` (an implement report on `care` never reaches the fence; the Judge gives it `handled`);
    - implement, `seq` 2, on implement → `read-head`;
    - closeout, `seq` 3, on closeout → `read-head`.
  - Second run:
    - implement with a moved head → `stop head <head> is not the remote head <remote> of <branch>`;
    - implement match → `care`;
    - plan match → `wait`;
    - plan head mismatch → the head stop;
    - closeout, `seq` 3, on closeout, head matching → `report-only not handled in M1` (Review Focus 2).
  - Stop: run Stop's fence with `runFence`, so the stub `gh` takes the label and comment calls.
    - With `<Run phase>` filled as `implement` (read back after `finish-switch`), the comment file `path.join(dir, 'stop-o-n-7.md')` holds `Resume in phase: implement.`
    - With nothing read back, `<Run phase>` is filled from the board read (`plan`), and the comment file holds `Resume in phase: plan.` (Review Focus 4).
- [ ] **Step 2:** Run the file. Expected: FAIL: the decision fence is not found.
- [ ] **Step 3:** Write the fence in steps 2–3 and route the Switch table to it:
  - `care` becomes answer 5, after `act`; `not-idle` is 6, the mismatch `stop` 7, and `report-only` 8;
  - the intro's "answers 2, 3 and 7" becomes "answers 2, 3 and 8";
  - row `report-only` reads "a matching report for a phase after implement".

  Change Stop's `<Run phase>` definition as above.
- [ ] **Step 4:** Run the file and `judge.test.mts` and `attempt-print.test.mts`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(project-conductor): decide Switch steps 2 and 3 in a fence`.

## Task 4: Care write, phase-unknown and the conductor's SKILL.md

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (a new `### 6. Care` step under Switch, Advance's one-at-a-time rule, Instructions), `skills/project-conductor/SKILL.md` (Advance step 3 and item 7, Wake report)
- Test: `tests/integrations/project-conductor/switch-care.test.mts`

**Interfaces:**
- Consumes: `runFence`, `fenceStartingWith`; `reread()` and Claim's state print in `run-github.md`.
- Produces:
  - **The Care fence**, an unindented fence under `### 6. Care`, which starts with `field=$(jq -r '.fields[]`.
    - It reads `<run phase field>` and `<care>` from `<work>/fields.json` into the shell variables `field` and `care` (Act step 4 prints them for placeholders; this fence captures them instead).
    - It writes with `gh project item-edit --id <item id> --project-id <project id> --field-id "$field" --single-select-option-id "$care"`.
    - It calls `reread <owner> <name> <issue> <work>/after-<owner>-<name>-<issue>.json`.
    - It checks the value itself with `jq -e '.[0].runPhase.name == "care"' <work>/after-<owner>-<name>-<issue>.json`.
    - Any failure of those three commands appends `<item id>` to `<work>/phase-unknown.txt` and prints `care-failed`; success prints `care-written`. Claim's state print stays where it is and is not repeated.
  - **The reset:** `: > <work>/phase-unknown.txt`, added on the line after `: > <work>/unreadable.txt` in "The items in a run". So every wake starts with an empty list, and a reused `<work>` folder carries none over.
  - **The `phase-unknown` fence**, unindented under `### 6. Care`: `grep -qxF '<item id>' <work>/phase-unknown.txt 2>/dev/null && echo phase-unknown || echo answer`.

- [ ] **Step 1:** Write the tests:
  - `care write sends item-edit and reads care back`:
    - the script is the fragments fence and the reread fence, then the Care fence, then Claim's state print;
    - the fills are `<work>`, `<item id>` `I1`, `<project id>` `P1`, `<owner>` `o`, `<name>` `n` and `<issue>` `7`;
    - `gh-answer.json` is `{"data":{"repository":{"issue":{"assignees":{"nodes":[]},"linkedBranches":{"nodes":[]},"projectItems":{"totalCount":1,"nodes":[{"id":"I1","project":{"id":"P1"},"runPhase":{"name":"care"}}]}}}}}`, with no `errors`;
    - `fields.json` has a "Run phase" field with a `care` option `OPT_CARE`;
    - assert that `ghCalls` holds `project item-edit` with `--single-select-option-id OPT_CARE`, and that the output holds `care-written` and `run-phase=care`. A second case has the stub answer `runPhase` `implement`: the output is `care-failed`, and `phase-unknown.txt` lists the item.
  - `phase-unknown answers a listed item`:
    - a listed item → `phase-unknown`, and `ghCalls` is empty (no stop comment);
    - another item → `answer`;
    - no file → `answer` (Review Focus 3);
    - a stale file: "The items in a run" fence holds `: > <work>/phase-unknown.txt` right after `: > <work>/unreadable.txt`, a text check on the extracted fence.

    The "no stop comment" half is proved by Advance's text, which runs this check before any answer. The fence test does not cover it.
- [ ] **Step 2:** Run. Expected: FAIL: the fences are not found.
- [ ] **Step 3:** Write the Care step with both fences. A failed write or read-back is reported with the answer `care` and the failed write, and the report is judged again next wake. In Advance's one-at-a-time rule, run the `phase-unknown` fence before every answer, before `earlier-attempt`. Act step 4's write appends nothing. In Instructions, the apply instruction's `Launch key:`, `Phase:` and `Head:` lines keep the exact form Switch looks up: `Head:` for a plan report, `Phase: implement` for an implement report.
- [ ] **Step 4:** Edit `skills/project-conductor/SKILL.md`:
  - Advance step 3's order: 1 finish-switch, 2 stop, 3 handled, 4 act, 5 care, 6 not-idle, 7 stop, 8 report-only.
  - Add the `phase-unknown` pre-check beside `earlier-attempt`.
  - Item 1 gains: "for an implement report, the same report is then judged again in this wake against "Run phase" implement".
  - Item 8 (today's item 7) reads "a matching report for a phase after implement".
  - Wake report answers: `care` with the thread id; `phase-unknown` with the failed answer; both answers for `finish-switch` then `care`.
- [ ] **Step 5:** Run `pnpm run test:integration`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(project-conductor): answer a matching care report with care`.

## Task 5: Bounded-fixing policy row

**Files:**
- Modify: `tests/integrations/superspec-setup/reminder.test.mts`, `skills/superspec-setup/references/decision-policy.md`, `openspec/decision-policy.md`

**Interfaces:** none.

- [ ] **Step 1:** In `reminder.test.mts`, change the counts to 17 rows and 6 conductor rows. Assert the row text "a required check still fails after 5 fix attempts for the same root cause, counted across pushes for the run". Assert that the template's table rows equal those of `openspec/decision-policy.md` and that neither table contains `` \` `` (Review Focus 5).
- [ ] **Step 2:** Run that file. Expected: FAIL (16 rows).
- [ ] **Step 3:** Copy the row from design §5's fenced block, after the existing conductor rows and before "No row fits", into both files.
- [ ] **Step 4:** Run that file. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(superspec-setup): add the bounded-fixing row for conductor runs`.

## Task 6: care-github.md

**Files:**
- Create: `skills/task-run/references/care-github.md`

**Interfaces:**
- Produces the section anchors that Task 7 links to: `#care-entry`, `#failures-in-the-entry-turn`, `#routing`, `#a-care-turn`, `#fix-attempts`.

- [ ] **Step 1:** Write **Care entry** from design §2:
  - the line forms (Global Constraints);
  - the PR lookup: `gh pr list --repo <repo> --head <branch> --state all --json number,state,isDraft,isCrossRepository,closingIssuesReferences,body`.
    - Keep only the PRs that are not cross-repository and whose closing references hold the task's issue.
    - The one open match is the task's PR.
    - A merged or closed PR counts only with `Care: attempt <n>,` or `Care: attempt <n>;`.
    - A failure is retried once; a second failure, or several open matches, asks the owner.
  - the `## Conductor run` section, created at the end of the body when missing, written with `gh pr view <n> --json body` and `gh pr edit <n> --body-file`;
  - the arming sha from `gh pr view <n> --json headRefOid`, with the line written right before the arming call;
  - hand-off, watch, report (the `t3_thread_send` JSON of the Phase report with the care line), completion.
- [ ] **Step 2:** Write **Failures in the entry turn** from design §2:
  - the per-step answers;
  - the watch is idempotent;
  - the send lookup with `t3_thread_read`: `threadId` `<Conductor thread>`, `view: "activity"`, `limit` 100, `runLimit` 50, `maxCharsPerItem` 20000, paging back to the arming time, and the thread's own id from `t3_thread_configure`;
  - "end care" only before any send;
  - the end is written before the handshake;
  - a question records the PR number and what the turn did and saw, including whether a send was made;
  - the answer makes only the allowed calls, in order.
- [ ] **Step 3:** Write **Routing** from design "Routing a turn":
  - the message classes and the `launchKey` title check (`t3_thread_read` `limit` 1);
  - step 0 with the end-care exception, and the route-3 go-on with no handshake;
  - routes 1–4 and the route-3 note text;
  - the hand-off at the end of a turn;
  - the stop-hook hold after route 1;
  - a re-sent apply instruction follows the line.
- [ ] **Step 4:** Write **A care turn** from design §3:
  - items 1–4 as pointers to schema step 9 and the step 11 rules by name;
  - the care-only rules from design §3 item 3:
    - the `Head review:` line is written right after a plain fast-forward push;
    - after a pull-and-merge push, no line is written, a cleared `Head review stopped` line that the push resumed is removed, and the turn goes back to item 2 for the merged head;
  - the `head-review` check exception;
  - the no-op wake;
  - rereading `finalize` in `openspec/schemas/superspec/schema.yaml`;
  - "the PR stays ready and auto-merge stays as it is".
- [ ] **Step 5:** Write **Fix attempts** from design §4:
  - the ledger, and what is and is not listed;
  - the count per root cause on the newest line (`git merge-base --is-ancestor` against `origin/<branch>`);
  - the bound before a fix and before a push;
  - "go on" and "take over".
- [ ] **Step 6:** Check that no paragraph restates a schema rule's content (it names the rule instead), and that every Global Constraints form appears verbatim. Commit: `feat(task-run): add the care protocol for a conductor run's pull request`.

## Task 7: task-run SKILL.md, marketplace, README and ask-owner

**Files:**
- Modify: `skills/task-run/SKILL.md`, `.claude-plugin/marketplace.json` (the `task-run` entry's `description`), `README.md` (the `task-run` row, only if it names triggers), `skills/task-run/references/ask-owner-github.md` (Ask step 6, Answer steps 5 and 6)

**Interfaces:**
- Consumes: the anchors from Task 6.

- [ ] **Step 1:** In `SKILL.md`, make these edits:
  - **Description:** add "…, or a pull request wake or an owner's answer in a task thread whose worktree has the conductor run mark". Use the same text in `marketplace.json`.
  - **Rules › Only the report line…:** "the two report lines" (plan and care).
  - **Rules › Waiting:** add "in care, never call `watch_pull_request` with `until: "checks"`".
  - **Hand-offs › Apply:** replace "record `pr-armed` and end the turn. No phase report." with the care entry by `references/care-github.md`. Add the fix-count and arming-line pointers, and say that a re-sent apply instruction follows the line's route.
  - **Hand-offs › Care:** a new paragraph pointing to Routing and A care turn. It covers `pr-armed` restored after an answer on an open PR, and route 1 and ending care.
- [ ] **Step 2:** In `ask-owner-github.md`:
  - Ask step 6 and Answer step 5 write to "the change's `brainstorm.md`, the archived one once archived". From the arming line on, the entry is committed locally and pushed only with the next fix.
  - A question in the entry or in care records the PR number in its comment and its entry.
  - Answer step 6: in care, go on by `care-github.md#routing`.
- [ ] **Step 3:** Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/delivery.test.mts` and `node scripts/skills.mts validate`. Expected: PASS, with `SKILL.md` at most 85 lines (`wc -l`).
- [ ] **Step 4:** Read the three task-run files against every ADDED and MODIFIED scenario of `specs/task-run-thread/spec.md`, including "Hand-started sessions do not report care". Fix the gaps, then read them again.
- [ ] **Step 5:** Commit: `feat(task-run): keep the task thread on its pull request in a conductor run`.

## Task 8: Checks and PR notes

**Files:** none new.

- [ ] **Step 1:** Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`. Expected: all pass. Fix the code or text, never an existing test.
- [ ] **Step 2:** Draft the PR body notes:
  - each acceptance criterion with its evidence (spec scenarios plus the instruction text; the Judge and Switch-care fixtures; `reminder.test.mts`; the hand-started scenario; the three checks);
  - the #44 risks: a stale head after a same-turn fix push; `care` after take-over; care ended before the report; the old thread's watch after a restart;
  - the real-run evidence left to #165.
