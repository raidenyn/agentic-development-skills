# Ask the owner in the task thread — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In a conductor run, a policy "Ask" goes to the task's T3 thread, is mirrored on the issue with `blocked`, sets the run mark to `waiting`, and frees the conductor slot. The policy template carries the conductor-only rows.

**Architecture:** This changes skill text only, plus one integration test. The template gains generic rows that apply only when the run mark exists. `task-run` owns the handshake commands, and the conductor's Slots jq drops `blocked` items from in use.

**Tech Stack:** Markdown skills, `jq`, `gh`, Node test runner (`.mts`).

**Spec:** `openspec/changes/ask-owner-in-task-thread/` — `design.md`, `specs/task-run-thread/spec.md`, `specs/conductor-wake/spec.md`, `specs/superspec-onboarding/spec.md`, `brainstorm.md` (Key Decisions).

## Global Constraints

- Question comment: the first line is exactly `Question from the task thread.`, the second `Resume in phase: <plan|implement>.`
- Answer comment: the first line is exactly `Answer from the task thread.`
- Conductor stop comments start with `Run stopped by the conductor.`
- Label: `blocked`, color `B60205`, description `Waiting for the owner`, compared lower-cased.
- Run mark: `$(git rev-parse --git-dir)/agent-harness/conductor-run.json`; `handoff` ∈ `null | plan-reported | waiting | pr-armed`; `question` is `null` or text.
- Brainstorm section heading: `## Questions to the owner`.
- No existing policy row changes. No `src/` change, no tool bump, no new dependency. Do not edit this repository's `openspec/decision-policy.md`.
- Already-set marker line in a question comment: exactly `Label blocked was already set.`
- English, Conventional Commits (`docs:` / `feat:` / `test:`), ending with the executing session's attribution line.

## Review Focus

1. A conductor `blocked` around the question, set after it or already there before it: the label must stay. 3.4 pins both with sample comments JSON.
2. A labels overflow on an in-use item: it must still count as in use. 2.1's overflow fixture changes `a/x#2`, and 2.3 asserts in use 2.
3. The label `Blocked` in a different case must still be found by Slots and by the ask's already-set check. The fixture and the 3.4 label read use `Blocked`.
4. A mark write when the mark file is missing (a hand-started session): the handshake applies only in a conductor run, so the ask section says to skip the handshake and ask plainly when no mark exists. 3.4's case (f) checks the `test -f` guard.
5. An existing policy row edited by accident: 1.1's test keeps the old phrase assertions, and 1.2 diffs the template to show only additions.

---

### Task 1: Decision policy template rows

**Files:**
- Modify: `skills/superspec-setup/references/decision-policy.md`
- Test: `tests/integrations/superspec-setup/reminder.test.mts` (the test that reads `POLICY`, around line 160)
- Create: `openspec/changes/ask-owner-in-task-thread/evidence/onboard-policy.txt`

- [ ] **Step 1 (1.1):** In the existing policy test, add these phrases to the asserted list: `conductor run`, `conductor-run.json`, `there is no size stop`, `task's T3 thread`, `other than Ask in the PR thread`, `blocked`, `frees its slot`, `home devices`, `parked`, `no timeout counts as consent`. Keep every existing phrase. Change the row-count assertion (line ~174) from `10` to `14`, with the message "the fourteen decision rows, plus a header and separator". This is a required update because rows are added: the PR reports it. Also assert that the last line starting with `|` includes `No row fits`, and that exactly 4 lines start with `| In a conductor run`.
- [ ] **Step 2:** Run `node --test tests/integrations/superspec-setup/reminder.test.mts`. Expected: FAIL on `conductor run`.
- [ ] **Step 3 (1.2):** Add to the preamble one sentence: "A conductor run is a session whose worktree has the run mark `<git dir>/agent-harness/conductor-run.json`; the rows that start "In a conductor run" apply only there." Insert only these four data rows (not the header and separator shown here) before the "No row fits" row:

  | Situation | Action |
  |---|---|
  | In a conductor run: work beyond the task's size | Continue; there is no size stop |
  | In a conductor run: a row's action is Ask, other than Ask in the PR thread | Ask in the task's T3 thread as `task-run` says; the question and the answer are copied to the issue and to the change's brainstorm file, the issue carries `blocked` while the run waits, and the waiting run frees its slot |
  | In a conductor run: a criterion needs a real device or account | Try the home devices; if that fails, park the task: ask with the reason "parked" |
  | In a conductor run: a question has no answer yet | Keep waiting; no timeout counts as consent |

- [ ] **Step 4:** Run the test again. Expected: PASS. `git diff skills/superspec-setup/references/decision-policy.md` shows only added lines, or one changed preamble line.
- [ ] **Step 5 (1.3):** Make a throwaway directory under the scratchpad, `mkdir -p openspec`, run onboard Step 6's block from `skills/superspec-setup/SKILL.md` with `<skill>` set to this repository's `skills/superspec-setup`, then `grep -n 'conductor run' openspec/decision-policy.md`. Then run `grep -c '^| In a conductor run' openspec/decision-policy.md` and `grep '^|' openspec/decision-policy.md | tail -1`. Save the commands and output to `evidence/onboard-policy.txt`. Expected: `wrote: openspec/decision-policy.md`, `4`, and the `No row fits` row.
- [ ] **Step 6:** Commit: `feat(superspec-setup): add conductor-run rows to the decision policy template`.

### Task 2: Slots skip `blocked` items

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` › `### Slots`; `skills/project-conductor/SKILL.md` (the Slots step, around line 347)
- Create: `openspec/changes/ask-owner-in-task-thread/evidence/board-slots.json`, `evidence/board-slots-overflow.json`, `evidence/repos-slots.json`, `evidence/slots-output.txt`

**Interfaces:** Consumes the `board.json` item shape, copied from `openspec/changes/archive/2026-11-26-conductor-owns-the-board/evidence/fixtures/board-repair.json`.

- [ ] **Step 1 (2.1):** Write `board-slots.json` in the board-repair fixture's shape, with these open, unarchived Issue items, each with a task key as the body's first line (`<!-- task: s/m/<n> -->`), trusted author `raidenyn-shadow`, and no blockers:
  - `a/x#1`: assigned to `raidenyn-shadow`, has a Run thread, Status "In progress", no labels;
  - `a/x#2`: assigned, has a Run thread, Status "In progress", label `Blocked`;
  - `a/x#3`: Status "Ready", unassigned, no Run thread: the candidate.
  
  Also write:
  - `board-slots-overflow.json`: the same items, except that `a/x#2` has `labels.totalCount` 2 and only a `bug` node returned, so the read cannot show whether it is blocked;
  - `repos-slots.json`, modelled on the archive's `repos-two.json`, giving `a/x` one project id.
- [ ] **Step 2:** Run `filter.jq` (copied from run-github.md › Ready filter) on `board-slots.json` with `--slurpfile repos repos-slots.json`. Expected: `a/x#3 start` among the lines. Run the current in-use jq with `--arg agent raidenyn-shadow`. Expected: `2`. This is the failing baseline.
- [ ] **Step 3 (2.2):** In the in-use jq, insert this literal line just before `] | length`, matching the idiom of Repair scope:
  `| select((.content.labels.totalCount == (.content.labels.nodes | length) and any(.content.labels.nodes[]; (.name | ascii_downcase) == "blocked")) | not)`
  Add the rule sentence: "An issue labelled `blocked` is not in use, whoever added the label: it waits for the owner. An issue whose labels overflow their page stays in use." Add one sentence giving the expected result on the fixture, named by file name only (`board-slots.json` of this change's evidence), since archiving moves the folder.
- [ ] **Step 4 (2.3):** With `maxParallel=2`, compute `free=$((maxParallel - in_use))` and list the candidates with the Slots `grep … | sort` line on the filter output. Expected: in use `1`, free `1`, and first candidate `a/x#3`, which is claimed. On the overflow fixture: in use `2`, free `0`. Save the commands and outputs to `evidence/slots-output.txt`.
- [ ] **Step 5 (2.4):** In `SKILL.md`'s Slots step, add: "An item labelled `blocked` is not in use."
- [ ] **Step 6:** Commit: `feat(project-conductor): free the slot of an item labelled blocked`.

### Task 3: `task-run` ask handshake

**Files:**
- Modify: `skills/task-run/SKILL.md` (Rules; Run mark; new `## Ask the owner` section after Run mark)
- Create: `openspec/changes/ask-owner-in-task-thread/evidence/handshake-commands.txt`

**Interfaces:** Consumes the run mark from #38 (`handoff`, `question`). Produces the comment first lines in Global Constraints, which M3 and M4 will read.

- [ ] **Step 1 (3.1), Ask:** Write `## Ask the owner`. Spec: "Ask the owner in the task thread". It applies when the mark exists (`test -f "$mark"`) and the policy says ask. Without a mark, ask in the thread plainly. Steps, in order:
  1. Read the labels: `gh issue view <issue> --repo <repo> --json labels --jq '[.labels[].name | ascii_downcase] | index("blocked") != null'`. `true` means already set. A failed read counts as `true`, the safe side.
  2. Write the comment file with `printf 'Question from the task thread.\nResume in phase: %s.\n%s\n%s\n'`. The third line is `Label blocked was already set.` when step 1 printed `true`, and is empty otherwise. Then the question. Post it with `gh issue comment <issue> --repo <repo> --body-file`. When the post fails, say so in the thread and skip steps 3 and 4 (no label without the question); still write the mark, starting its `question` text with `(not posted to the issue) `, and ask.
  3. Run the label lookup and create, copied from run-github.md › The label `blocked`, with a `mktemp -d` directory in place of `<work>`; a 404 is `HTTP 404` in the `.err` file. On a failure other than 404, say so in the thread and skip step 4.
  4. `gh issue edit --add-label blocked`, skipped when step 3's lookup or create failed. A failed add is reported in the thread, and the run goes on.
  5. Write the mark: `jq --arg q '<short question>' '.handoff = "waiting" | .question = $q'`, using the same tmp-and-mv pattern as the hand-off command.
  6. Append a `### <YYYY-MM-DD>: <title>` entry under `## Questions to the owner` in the change's `brainstorm.md`. When no change folder exists yet (a reconcile question), write it there right after the change is created.
  7. Ask in the thread with the options, their consequences and a recommendation.
  8. End the turn with no phase report. No timeout is consent.
- [ ] **Step 2 (3.2), Answer:** Spec: "Go on after the owner's answer". Steps:
  1. Post `Answer from the task thread.` with the answer quoted (`> ` lines).
  2. When the mark's `question` starts with `(not posted to the issue) ` (Ask step 2 failed), skip steps 2 and 3 and leave the labels alone. Otherwise run this, which prints `remove` or `keep`:
     `gh api repos/<repo>/issues/<issue>/comments --paginate | jq -rs --arg a <agent> '[.[][] | select(.user.login == $a) | (.body | gsub("\r";"")) as $b | select($b | startswith("Run stopped by the conductor.") or startswith("Question from the task thread.")) | {at: .created_at, b: $b}] | sort_by(.at) | (last // {b: ""}).b as $b | if ($b | startswith("Question from the task thread.")) and ($b | split("\n") | index("Label blocked was already set.") == null) then "remove" else "keep" end'`
     Here `<agent>` is `gh api user --jq .login`. A failed `gh` or `jq` counts as `keep`.
  3. On `remove`, run `gh issue edit --remove-label blocked`; a failed removal is reported in the thread, and the run goes on. On `keep`, leave the label and tell the owner: "`blocked` was already set, or could not be read, when the question was asked, or a conductor stop came later; remove it yourself if no conductor stop holds the issue." When the comments read itself failed, say that instead.
  4. Reset the mark: `jq '.handoff = null | .question = null'`.
  5. Add the answer to the brainstorm entry.
  6. Go on at once in the mark's phase, without waiting for a slot.
- [ ] **Step 3 (3.3):** In Rules:
  - "Stop for the owner in this thread": a policy ask follows Ask the owner. Other stops (worktree, reconcile, follow-up failure) record no hand-off, as now.
  - "Only the report line, and the follow-up": rename it to "…, the follow-up and the question", and add the label `blocked` of Ask the owner as the second exception.
  
  In Run mark: `handoff` adds `waiting` while asking; `question` is the short question while waiting, otherwise `null`. Add the spec name "Ask the owner in the task thread" to the Spec lists of the Start and Apply instructions.
- [ ] **Step 4 (3.4):** In the scratchpad, write a temp mark like #38's, then run the mark-write jq of Ask step 5 and the reset jq of Answer step 4, and `cat` after each. Run the Answer step 2 jq on these sample comment pages, each a JSON array of `{user:{login}, created_at, body}`:
  - (a) a stop at 10:00, then a question at 11:00. Expected: `remove`.
  - (b) a question at 10:00, then a stop at 11:00. Expected: `keep`.
  - (c) a stop at 10:00, then a question at 11:00 that holds `Label blocked was already set.`. Expected: `keep`.
  - (d) case (a) with CRLF bodies. Expected: `remove`.
  - (e) no marker comments. Expected: `keep`.
  - (f) no mark file: `test -f "$mark"` is false, so the handshake is skipped.
  
  Also run the Ask step 1 label read on `{"labels":[{"name":"Blocked"}]}`. Expected: `true`.
  
  Save the commands and outputs to `evidence/handshake-commands.txt`.
- [ ] **Step 5:** Commit: `feat(task-run): ask the owner in the task thread and mirror it on the issue`.

### Task 4: Checks and the manual run

**Files:** Create `openspec/changes/ask-owner-in-task-thread/evidence/manual-ask-run.md`.

- [ ] **Step 1 (4.1):** Run `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate ask-owner-in-task-thread` and `pnpm run check`. Expected: all exit 0. On an unrelated failure, retry twice, then fix or report it per the policy.
- [ ] **Step 2 (4.2):** In `raidenyn-shadow/task-run-scratch`, or another scratch repository the agent can write to, open a scratch issue. Write a run mark in a scratch worktree, run Ask the owner's commands with a sample question, answer it, and run the answer steps. Record each command, the issue's comments and labels after each half, and the mark after each half in `evidence/manual-ask-run.md`. For "the turn ends without being held", cite the #38 test in `src/hooked-rules/conductor-stop.test.mts` that loops over `waiting`, and run it: `node --test src/hooked-rules/conductor-stop.test.mts`. Then close the scratch issue.
- [ ] **Step 3:** Commit: `docs(openspec): record evidence for ask-owner-in-task-thread`.
