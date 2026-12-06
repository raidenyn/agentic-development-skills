# Restart a Dead or Stuck Thread Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** A conductor wake restarts a task whose thread died or got stuck, once per attempt and within `maxAttempts`, and every restart resumes in the item's "Run phase".

**Architecture:** The product is skill text. `skills/project-conductor/references/run-github.md` holds documented `bash` and `jq` fences that the conductor runs. The integration tests extract those fences from the document and run them on fixtures with a stub `gh`. The design writes every new fence out: copy it verbatim, then write the prose around it.

**Tech Stack:** Markdown, `bash`, `jq`, `gh`; strict TypeScript tests (`.mts`) with `node:test` on Node 26; Biome.

**Spec:** `design.md` (D1 to D9) and `specs/` of this change folder, `openspec/changes/restart-dead-or-stuck-thread/`. Read both before Task 1.

## Global Constraints

- `DOC` is `skills/project-conductor/references/run-github.md`. `TEST` is `tests/integrations/project-conductor/restart-recovery.test.mts`.
- Copy a fence from the design verbatim, with two exceptions: the design's heredoc word `JQ` is written `EOF`, as in the rest of `DOC`, and `<f>` stays `<f>` only in sections that define it. Restart defines `<f>` as `<owner>-<name>-<issue>`; Automatic restart and Stuck must define it the same way.
- A heredoc's closing `EOF` starts at column 0, so a fence with a heredoc is never indented under a list item.
- No new Settings key, run field, label or dependency. Reasons hold no single quote and no full stop at the end.
- `skills/task-run/SKILL.md` has at most 85 lines, `skills/project-conductor/SKILL.md` at most 500, and its description at most 1024 characters with no `<` or `>` (today 1022: shorten it).
- Functions in tests: cognitive complexity at most 15, at most 80 lines. Never raise or suppress a limit.
- Never change an existing test's assertions. Commits follow Conventional Commits, with the session's attribution trailer.
- `node --test <file>` below is short for `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>`.

## Review Focus

1. A planned thread that waits for its switch after an outage: answered by Advance, never restarted (Task 6, skip fence).
2. A change that is already archived on the branch: found, and named without its date (Task 2).
3. A board "Attempt" that GitHub returns as `1.0`: the gate prints `restart 2`, never `2.0` (Task 4).
4. A pull request body with CRLF line ends that holds the `ended by the owner` line (Task 4).
5. Two repositories with the same issue number: `o/r#7` in `dead.txt` or `restarted.txt` does not match `o/r#77` or `p/r#7` (Task 5).

---

## Task 1: Shared fence helper (tasks.md 1.1)

**Files:**
- Create: `tests/support/doc-fence.mts`
- Modify: `tests/integrations/project-conductor/switch-care.test.mts`

**Interfaces, produced:**
- `fenceStartingWith(doc: string, first: string, lang?: string): string`, `first` being a regular expression source and `lang` defaulting to `bash`
- `runFence(script: string, fill: Record<string, string>, files: Record<string, string>): Promise<FenceRun>` and `interface FenceRun { code: number; out: string; ghCalls: string[]; dir: string }`
- `DOC: string`, the absolute path of `run-github.md`

- [ ] **Step 1:** Move `DOC`, `fenceStartingWith`, `FenceRun`, `PLACEHOLDER`, `ghStub`, `bash` and `runFence` unchanged to `doc-fence.mts`. Export the four of the interface and add `lang`. Import them in `switch-care.test.mts`.
- [ ] **Step 2:** Run `node --test tests/integrations/project-conductor/switch-care.test.mts`. Expected: the same tests as before pass.
- [ ] **Step 3:** Run `pnpm run typecheck` and `pnpm run lint`. Expected: no finding.
- [ ] **Step 4:** Commit: `test(project-conductor): share the documented fence helper`.

## Task 2: Resume phase, head and change folder (tasks.md 2.1, 2.2, 2.4)

**Files:**
- Create: `TEST`
- Modify: `DOC` › Restart (intro, Restart preflight, Restart preconditions), Act step 3, Instructions, Apply

**Interfaces, produced:** a section `### Resume phase` (`#resume-phase`) in Restart, after Restart preflight, whose fences print `plan | implement | care | stop <reason>`, the folder lines, `<change>` and `<change folder>`. Tasks 3, 4 and 6 link to it.

- [ ] **Step 1:** Write the failing tests in `TEST`, one table per fence, each case with its own `runFence` folder removed in `finally`:

  | Fence | Input | Expected output |
  |---|---|---|
  | resume phase | Run phase `null`; `plan` | `plan` |
  | | `implement`, no pull request | `implement` |
  | | `implement`, one `OPEN`; `care`, one `OPEN` and one `CLOSED` | `implement`; `care` |
  | | `implement`, #5 `CLOSED` | `stop no pull request of feat/x is open: #5 closed` |
  | | `care`, #5 `MERGED` | `stop no pull request of feat/x is open: #5 merged` |
  | | `care`, only a cross-repository `OPEN` one | `stop Run phase is care, but feat/x has no pull request` |
  | | `implement`, branch empty | `stop Run phase is implement, but the item has no claimed branch` |
  | | `closeout` | `stop Run phase closeout cannot be resumed` |
  | folders | head adds `openspec/changes/add-widget` with a `specs` folder in it | `add-widget` |
  | | head adds `openspec/changes/archive/2026-12-06-add-widget`, base holds `openspec/changes/archive/2026-01-01-old` | `archive/2026-12-06-add-widget` |
  | | head adds two folders | both, sorted |
  | | head adds none | empty |
  | names | `add-widget` | `add-widget`, `openspec/changes/add-widget/` |
  | | `archive/2026-12-06-add-widget` | `add-widget`, `openspec/changes/archive/2026-12-06-add-widget/` |

  Also: the `text` fence of Apply (`fenceStartingWith(doc, '<c>openspec-apply-change', 'text')`) holds the line `Change folder: <change folder>`.
- [ ] **Step 2:** Run `node --test TEST`. Expected: FAIL with `block not found`.
- [ ] **Step 3:** Add `### Resume phase` to `DOC` with the fences and the rules of design D4, the owner step included: the pull requests read, the phase fence, the head, the two trees, the folders and the names. Say that nothing of it is read when "Run thread" already names the new thread, and that a wake treats a failed read as `unknown`.
- [ ] **Step 4:** Change the text around it:
  - the Restart intro: the owner's command or [Automatic restart](#automatic-restart) in a wake starts it; every restart resumes in the item's "Run phase"; to plan again, the owner sets "Run phase" to `plan` first, while the change is not archived;
  - Restart preflight: Models for the role of the resume phase;
  - Restart preconditions: "The model of the resume phase resolves", and "Resume phase prints no `stop`, and in `implement` and `care` there is a head and exactly one change folder". Both apply to fresh and resume runs that may still launch;
  - Models' first paragraph: "plan for Start, implement for Advance, and for a restart the role of its [resume phase](#resume-phase)";
  - the Apply text: `Change folder: <change folder>`; its introduction and Instructions: Switch fills it with `openspec/changes/<change>/` and the report's `head`, Restart with the Resume phase's folder and head and `<attempt>` `<n>`; Act step 3 names `<change folder>`.
- [ ] **Step 5:** Run `node --test TEST`. Expected: PASS. Run the other tests of `tests/integrations/project-conductor/`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(project-conductor): find the phase and change folder a restart resumes in`.

## Task 3: Restart writes (tasks.md 2.3)

**Files:**
- Modify: `DOC` › Restart writes, Restart report
- Test: `TEST`

**Interfaces, consumed:** `#resume-phase` of Task 2. **Produced:** `<reason>` of write 2, one of `dead`, `stuck`, `error`, `owner`.

- [ ] **Step 1:** Failing test: the fence that starts `printf 'Run restarted by the conductor.`, filled with `<n>` 2, `<old thread, or none>` `thread-1` and `<reason>` `stuck`, writes exactly `Run restarted by the conductor.\nAttempt: 2\nPrevious thread: thread-1\nReason: stuck\n` to `restart-<f>.md`, and calls `gh issue comment`. A second test feeds that body to the "old thread" fence of Restart preconditions. Expected: `thread-1`. The write 2 fence is indented under its list item today: if `fenceStartingWith` does not match it, move it out to column 0.
- [ ] **Step 2:** Run it. Expected: FAIL, no `Reason:` line.
- [ ] **Step 3:** Change the writes as design D6 says: write 2 (the fourth line; `owner` for the command), write 3 step 2 (`unwatch_pull_request` before the archive, a failure only reported), write 3 step 3 (the remote head in `implement` and `care`, with its owner step), write 7 (title "Run phase"; kept, set to `plan` only when empty; read back the resume phase), write 10 (in `implement` and `care` it reads the head and the folder whenever a launch may follow, also on a resume at "Attempt" `<n>`, and a 404 then stops, worktree or not; when "Run thread" already names the new thread, nothing is read and a 404 does not stop), write 11 (`modelSelection` and `message` by the resume phase: plan model and [Start](#start), or implement model and [Apply](#apply)). Writes that this section lists as skipped on a resume stay so.
- [ ] **Step 4:** Add `Reason: <dead | stuck | error | owner>` and `Phase: <plan | implement | care>` after `Mode:` in the `## Restart` report, and say that a restart in a wake prints no such report: the wake report lists it.
- [ ] **Step 5:** Run `node --test TEST`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(project-conductor): resume a restart in the recorded phase`.

## Task 4: Dead threads and the gate (tasks.md 3.1, 3.2)

**Files:**
- Modify: `DOC` › Repair (Decide), Settle step 1, Stop without a report; new section `## Automatic restart` right after `## Restart`
- Test: `TEST`

**Interfaces, produced:** `## Automatic restart` (`#automatic-restart`), which takes a why, a reason and a Step. Its gate prints `restart <n>`, `stop <reason>` or `owner <text>`.

- [ ] **Step 1:** Failing tests. "Run thread" fence, with launch key `o/r#7 attempt 1` and id `thread-1`:

  | Answer | Expected |
  |---|---|
  | live, title is the key | `ok` |
  | `{"error": "thread_not_found"}` | `dead Run thread thread-1 is missing` |
  | archived, title is the key | `dead Run thread thread-1 is archived` |
  | archived, title `x` | `stopped Run thread thread-1 is titled x, not o/r#7 attempt 1` |
  | `{"error": "timeout"}` | `unknown timeout` |

  Gate fence, with why `W`, agent `bot` assigned and `maxAttempts` 2 unless the row says otherwise:

  | Facts | Expected |
  |---|---|
  | "Attempt" `1.0`, no comment | `restart 2` |
  | "Attempt" 2, restart and completion comments for 2 | `stop W; attempts used up: 2 of 2` |
  | the same, `maxAttempts` 3 | `restart 3` |
  | "Attempt" 1, restart comment for 2 | `stop W; attempt 2 was already started, run: restart o/r#7 attempt 2` |
  | "Attempt" 2, restart comment for 2, no completion | `stop W; the restart to attempt 2 did not finish, run: restart o/r#7 attempt 2` |
  | "Attempt" empty | `stop W; not restartable: Attempt is empty` |
  | "Attempt" 1, `bot` not assigned | `stop W; not restartable: bot is not assigned` |
  | body with CRLF and `Care: attempt 1; ended by the owner.` | `owner the owner took the pull request over` |
  | "Attempt" 2, completion for 2, `maxAttempts` 3, body with the attempt 1 line only | `restart 3` |

  The fixture "Attempt" is spliced in as text, as `attempt-print.test.mts` does, so that `1.0` stays `1.0`.
- [ ] **Step 2:** Run them. Expected: FAIL with `block not found`.
- [ ] **Step 3:** In Repair › Decide, add the "Run thread" fence with the rows 6, 6a, 10 and 12 of design D2, and the action `restarted`. Change Settle step 1's remark to "(Repair handles an open item for it)". Say in Repair that a dead item needs the settings block, and is only reported without it.
- [ ] **Step 4:** Add `## Automatic restart` with the seven steps of design D5 in order, the once-per-attempt rule and the failure rule (`blocked` stays; `failed` with the completed writes and the command). Step `Restart` joins `Repair` and `Settle` in Stop without a report, its comment text included.
- [ ] **Step 5:** Run `node --test TEST`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(project-conductor): restart a dead thread in the wake`.

## Task 5: Advance and Slots see the restart (tasks.md 3.3)

**Files:**
- Modify: `DOC` › Repair (intro), Automatic restart, Judge (the paragraph "Answer the lines one at a time"), Switch (intro), Slots
- Test: `TEST`

**Interfaces, produced:** `<work>/dead.txt` and `<work>/restarted.txt`, one `<repo>#<issue>` per line.

- [ ] **Step 1:** Failing tests. Dead check for `o/r#7`: a list with `o/r#7` prints `dead`; one with only `o/r#77` and `p/r#7`, and an empty one, print `answer`. Slots count on a board of `o/r#7` and `o/r#9`: `#7` assigned and listed in `restarted.txt` counts 1; `#7` `blocked`, unassigned, without "Run thread" and listed counts 1; the same not listed counts 0; `#7` `blocked` and assigned, not listed, counts 0; `restarted.txt` with `o/r#77` adds nothing.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Repair's intro empties both files first (`: > <work>/dead.txt; : > <work>/restarted.txt`). Decide appends each dead item to `dead.txt` before the gate, and the gate's last step appends to `restarted.txt` before write 1. Add the dead check to Judge and Switch before the `phase-unknown` check, with the answer `report-only`, "its thread is gone". Replace the Slots fence's count with design D1's, keeping its second command (the candidates) as it is.
- [ ] **Step 4:** Run the tests of `tests/integrations/project-conductor/`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(project-conductor): keep dead and restarted items out of Advance and Slots`.

## Task 6: Stuck threads (tasks.md 4.1)

**Files:**
- Modify: `DOC`, new section `## Stuck` right after Switch's last step (`### 6. Care`) and before `## Stop`
- Test: `TEST`

**Interfaces, consumed:** `#automatic-restart` (reason `stuck` or `error`, Step `Restart`). **Produced:** `## Stuck` (`#stuck`) and `<work>/stuck.tsv`.

- [ ] **Step 1:** Failing tests. Skip fence for `o/r#7`: no line prints `judge`; a line `check` prints `skip report check`; `report-only unreadable` prints `skip report report-only unreadable`; only `handled`, `recorded`, `superseded` and `earlier-attempt` lines print `judge`; a `check` line of `o/r#77` prints `judge`; `o/r#7` in `unreadable.txt` prints `skip unreadable`. Stuck fence with `<reconcileMinutes>` 30: the fence takes `now` from `date -u +%s`, so a fixture time is `Date.now()` minus the minutes of the row:

  | Thread | Phase | Output starts with |
  |---|---|---|
  | `running`, `activeRunId` set, 300 minutes | implement | `ok running` |
  | idle, `pendingRequestCount` 1, 300 minutes | implement | `ok pending request` |
  | idle, `requestIds` of one, 300 minutes | implement | `ok pending request` |
  | idle, 300 minutes | care | `ok Run phase care` |
  | idle, 59 minutes | implement | `ok idle since` |
  | idle, 61 minutes | implement and plan | `stuck Run thread thread-1 is unchanged since` |
  | idle, 61 minutes, `thread.updatedAt` now | implement | `stuck` |
  | idle, newest item 61 minutes, newest run completed 10 minutes ago | implement | `ok idle since` |
  | newest run `failed` 1 minute ago | plan | `error the newest turn of Run thread thread-1 failed` |
  | newest run `failed`, 1 pending request | plan | `ok pending request` |
  | newest run `interrupted`, 10 minutes | implement | `ok idle since` |
  | idle, one background task, 300 minutes | implement | `ok background work` |
- [ ] **Step 2:** Run them. Expected: FAIL with `block not found`.
- [ ] **Step 3:** Write `## Stuck` from design D3: when the step does not run, the scope, the skip fence, the look, the two T3 reads (saved whole), the stuck fence, the hand-over to [Automatic restart](#automatic-restart), and `stuck.tsv` with its actions. Say that the owner who removes `blocked` from a long idle item should tell its thread to go on first.
- [ ] **Step 4:** Run `node --test TEST`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(project-conductor): restart a stuck thread in the wake`.

## Task 7: Skills and README (tasks.md 5.1, 5.2)

**Files:**
- Modify: `skills/project-conductor/SKILL.md`, `skills/task-run/SKILL.md`, `README.md`, `DOC` (Preflight's list of steps)

- [ ] **Step 1:** `skills/project-conductor/SKILL.md`:
  - description: name the restart of dead and stuck threads in the sentence "A wake repairs half-made claims, …", and shorten elsewhere to stay within 1024 characters, keeping every trigger (webhook, timer, phase report, manual wake, "check the triggers", "register the webhook for owner/name", the restart command);
  - the wake: five steps; the order of design D1; sections `### 4. Stuck` and `### 5. Start`, with their links changed;
  - Repair step 3: the dead rows and the gate in one bullet each; Advance step 3: the dead check first; Start step 2: restarted items count as in use; Before the steps 7: the resume phase's model;
  - Restart a task: started by the command or in a wake, resumes in "Run phase", `Reason:`, writes 3, 7 and 11, and how to plan again;
  - wake report: `### Restarted` and `### Stuck` after Settled, as design D8 words them, the action `restarted` under Repaired, and "When nothing was repaired, restarted or settled, …".
- [ ] **Step 2:** `skills/task-run/SKILL.md`: the `Head` and `Change folder` meanings and the Apply sentence of design D7.
- [ ] **Step 3:** `README.md`, the `project-conductor` row: "repairs half-made claims, restarts dead and stuck threads in their phase, settles …".
- [ ] **Step 4:** Check: `wc -l skills/task-run/SKILL.md` prints at most 85 and `wc -l skills/project-conductor/SKILL.md` at most 500; `grep -n '#4-start' -r skills` prints nothing; `grep -rnE 'never (runs )?as part of a wake|four steps' skills/project-conductor` prints nothing that is now wrong; `node scripts/skills.mts validate` and `claude plugin validate .` pass.
- [ ] **Step 5:** Commit: `docs(project-conductor): describe the restart of dead and stuck threads`.

## Task 8: Whole check (tasks.md 6.1)

- [ ] **Step 1:** Check each `](#…)` link of `DOC` and both `SKILL.md` files against the headings (GitHub's anchor form), and each `references/run-github.md#…` link too. Expected: every one resolves.
- [ ] **Step 2:** Run `pnpm install --frozen-lockfile` if `node_modules` is missing, then `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .`. Expected: all pass. An unrelated failing check follows `openspec/decision-policy.md`.
- [ ] **Step 3:** Read every scenario of `specs/conductor-wake/spec.md` and `specs/task-run-thread/spec.md` against the changed text, and fix what differs. Commit fixes as `fix(project-conductor): …`.
