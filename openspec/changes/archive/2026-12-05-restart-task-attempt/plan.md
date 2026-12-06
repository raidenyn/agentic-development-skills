# Restart a Task Attempt Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the project-conductor a documented, resumable `restart <repo>#<issue> attempt <n>` procedure, and make its Judge drop phase reports from an earlier attempt instead of stopping the task (issue #151).

**Architecture:** Skill text only, plus one integration test. The Judge change is one `jq` line in the documented `judge.jq` of `skills/project-conductor/references/run-github.md`, proven by a test that runs the documented script. The restart is a new `## Restart` section of `run-github.md` built from Claim's existing writes, summarised in `SKILL.md`. The start instruction and `task-run` take the attempt from the instruction.

**Tech Stack:** Markdown skills, `jq`, bash, Node 26 `node:test` (`.mts`, Node built-ins only), Biome.

**Spec:** `openspec/changes/restart-task-attempt/design.md` and `openspec/changes/restart-task-attempt/specs/{conductor-wake,task-run-thread}/spec.md`; `tasks.md` is the checklist.

## Global Constraints

- `SKILL.md` stays under about 500 lines; `skills/task-run/SKILL.md` at most 85 lines (today 77).
- The `project-conductor` description stays at most 1024 characters (today 1020), starts with "Use when", has no `<` or `>`, and keeps every existing trigger.
- No shipped tool changes: no `src/`, no `skills/*/assets/`, no `tool.json` bump.
- Tests: strict `.mts`, Node built-ins only; Biome fails a function over 80 lines or cognitive complexity 15.
- Verify gate: never tick a task or end a turn with a red test.
- Conventional Commits; end commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- English; the repository's plain, short-sentence style of `run-github.md`.

## Review Focus

1. A report from the old thread with the **current** attempt (a thread that was never restarted) must still be `stop foreign-sender`, not dropped — test case "current attempt from another thread".
2. An attempt-1 report while the item is `blocked` must be `earlier-attempt`, not `blocked` (it must not be kept to stop the item after the restart) — test case "earlier attempt while blocked".
3. A **later** attempt (`attempt=3` with "Attempt" 2) must still stop as `stop wrong-attempt` — test case.
4. A resume of a restart that already recorded its new thread must not interrupt or archive that thread — covered by the `## Restart` text of Task 4 (write 3's rule) and its spec scenario; checked in Task 4 step 3.
5. Claim's text must keep literal `attempt 1` while the Start template takes `<attempt>` — checked in Task 2 step 3 by grep.

---

### Task 1: Judge route `earlier-attempt` with its test (tasks 1.1)

**Files:**
- Create: `tests/integrations/project-conductor/judge.test.mts`
- Modify: `skills/project-conductor/references/run-github.md` (the `judge.jq` heredoc in `### Judge`, ~line 935–980)

**Interfaces:**
- Consumes: the `### Judge` section's bash fence: the heredoc between `cat > <work>/judge.jq <<'EOF'` and `EOF`, and the two-line `jq -r --arg agent <agent> … > <work>/judged.tsv` command; the `### Collect` fence's `reports.jq` heredoc and its `jq … -f <work>/reports.jq …` line.
- Produces: helpers `judgeBlock(doc: string): string` (the whole Judge fence body), `reportsJq(doc: string): string`, and `route(c: Case): Promise<string>` returning the first column of `judged.tsv` for one report.

- [ ] **Step 1: Write the test.** Model on `launch-line.test.mts`: read the doc, extract the fences by their marker lines, write fixtures to `tempDir()`, replace `<work>`, `<agent>` (`agent-bot`), `<conductor id>` (`conductor`) and `<trigger>` (`m0`, an id no fixture message has, so collection depends on `claims.json`) placeholders, run with `execFile('bash', ['-c', script])`. Fixtures per design D8: one board item `o/r#1` assigned to `agent-bot`, "Attempt" 2, "Run thread" `thread-new`, "Run phase" `plan`, one linked branch `fix/1-x`, labels per case; `claims.json` `{"o/r#1": "2026-12-01T00:00:00Z"}`; `filter.txt` `o/r#1 skip taken:assignee`; `stops.json` `[]`; empty `unreadable.txt`; `reports.json` built by running the documented `reports.jq` on an inbox of one `user_message` with `senderThreadId`, `messageId` `m1`, `position` 1, `updatedAt` `2026-12-02T00:00:00Z` and the case's line `phase-done o/r#1 attempt=<a> phase=plan seq=1 head=<40×a>`. One `test()` per row of:

| name | sender | attempt | blocked | expected |
|---|---|---|---|---|
| earlier attempt from the old thread | `thread-old` | 1 | no | `earlier-attempt` |
| earlier attempt while blocked | `thread-old` | 1 | yes | `earlier-attempt` |
| earlier attempt from the Run thread | `thread-new` | 1 | no | `earlier-attempt` |
| later attempt | `thread-new` | 3 | no | `stop wrong-attempt` |
| current attempt from another thread | `thread-old` | 2 | no | `stop foreign-sender` |
| current attempt from the Run thread | `thread-new` | 2 | no | `check` |
| report older than a restart (`updatedAt` `2026-11-30T00:00:00Z`) | `thread-old` | 1 | no | `` (no line in `judged.tsv`) |

Plus `test('documented judge block is found')` asserting the block holds `judge.jq` and `judged.tsv`.

- [ ] **Step 2: Run it and see it fail.** Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/project-conductor/judge.test.mts` (as `pnpm run test:integration` runs it). Expected: the three `earlier-attempt` rows FAIL (they print `stop foreign-sender`, `blocked`, `stop wrong-attempt`); the other five pass.

- [ ] **Step 3: Add the route.** In `judge.jq`'s `route`, right after the `report-only incomplete-claim` line:

```jq
    elif .attempt < ($i.attempt | val) then "earlier-attempt"
```

- [ ] **Step 4: Run it and see it pass.** Same command. Expected: all 8 tests pass. Then `pnpm exec biome check tests/integrations/project-conductor/judge.test.mts` passes.

- [ ] **Step 5: Commit.** `git add tests/integrations/project-conductor/judge.test.mts skills/project-conductor/references/run-github.md && git commit -m "fix(project-conductor): drop phase reports from an earlier attempt" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 2: Judge, Switch, Stop and Start text (tasks 1.2, 1.3, 2.1)

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (`### Judge` steps and routes table, `## Switch` table row 2, `## Stop` table, `### Start` template)
- Modify: `skills/project-conductor/SKILL.md` (Advance steps 2–3, Wake report)

**Interfaces:**
- Consumes: the route name `earlier-attempt` from Task 1.
- Produces: the Start template placeholders `<attempt>` and `<restart sentences>`, used by Task 4.

- [ ] **Step 1: Judge text.** Step 4 becomes "…and the reports from the "Run thread" with a later attempt."; add after it: "A report for an earlier attempt than "Attempt" is `earlier-attempt`, whatever its sender and labels: it is never kept, superseded or stopped." Routes table: new row `earlier-attempt` | "A report for an earlier attempt than "Attempt". One report line, nothing else."; the `blocked` row adds "An earlier-attempt report is never kept." Switch row 2: "…or its attempt is later than "Attempt"…". Stop table: case "wrong attempt" renamed "later attempt", reason text unchanged.
- [ ] **Step 2: SKILL.md Advance.** Step 2: "…route the rest; a report from an earlier attempt is dropped as `earlier-attempt`." Answer 2: "a foreign sender or a later attempt". Add above the answer list: "`earlier-attempt`: a report from an earlier attempt; nothing is written or sent." Wake report: add `earlier-attempt` to the Report answers values.
- [ ] **Step 3: Start template.** Replace `attempt 1` (launch key), `Attempt: 1` and `attempt=1` with `<attempt>`; put `<restart sentences>` at the start of the "Load the task-run skill…" line, so an empty value leaves no extra blank line. Change "Sent as the `message` of the launch in [Claim](#claim):" to "…in [Claim](#claim) and [Restart](#restart):". In the Instructions intro, define `<attempt>` (1 for Claim, `<n>` for Restart) and `<restart sentences>` (empty for attempt 1; for 2 or more the design D5 paragraph verbatim, then a blank line). Check: `grep -n "attempt 1" skills/project-conductor/references/run-github.md` still shows Look before claiming and Claim write 6; `awk '/^### Start/,/^### Apply/' skills/project-conductor/references/run-github.md | grep -c "<attempt>"` prints 3.
- [ ] **Step 4: Verify.** `pnpm run test:integration` passes; `node scripts/skills.mts validate` passes.
- [ ] **Step 5: Commit.** `git commit -am "docs(project-conductor): later attempts stop, start instruction takes the attempt" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 3: task-run for a restarted attempt (task 2.2)

**Files:**
- Modify: `skills/task-run/SKILL.md` (field table, Rules, Phase report example, Hand-offs › Start)

- [ ] **Step 1: Edit** per design D6: `Attempt` row "The attempt of this run, from 1; the report line carries it."; report JSON `attempt=<Attempt>`; One branch "…with no upstream on attempt 1; from attempt 2 it may have one."; One task, one pull request "…An open pull request of the branch that closes the issue is that pull request: update it, open no other."; Start hand-off: "On attempt 2 or more, after the branch check and before writing the mark, `git status --porcelain` must print nothing, else stop plainly: the worktree holds uncommitted changes of an earlier attempt. Continue in a change folder the branch already adds; never add a second."
- [ ] **Step 2: Verify.** `wc -l skills/task-run/SKILL.md` ≤ 85; `node scripts/skills.mts validate` passes.
- [ ] **Step 3: Commit.** `git commit -am "docs(task-run): carry the attempt and continue a restarted attempt" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 4: The Restart procedure (tasks 3.1–3.4)

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (new `## Restart` after `## Claim`, anchor `#restart`)
- Modify: `skills/project-conductor/SKILL.md` (description, procedures line, new `## Restart a task` after `## Check the triggers`)

**Interfaces:**
- Consumes: Preflight, Ready filter, `reread`, Claim › Writes commands and field ids, Look before claiming's search, The label `blocked`, the Start template with `<attempt>`/`<restart sentences>` (Task 2).

- [ ] **Step 1: Confirm the T3 schemas** of `t3_worktree_list`, `t3_thread_interrupt`, `t3_thread_organize`, `t3_thread_launch`, `t3_thread_read`, `t3_project_read` against design D4's parameters; stop and report a mismatch.
- [ ] **Step 2: Write `## Restart` › Command, preflight and preconditions** (design D1–D2; the branch is the claimed branch by the Judge's rule, so an open pull request's head counts): the command form, the preflight list, the Ready filter verdict, fresh vs resume, "a restart comment for `<n>` means resume", the "not restartable" and `maxAttempts` stops with owner steps.
- [ ] **Step 3: Write › Writes 1–9** exactly in design D4's order and text: label; restart comment (`--body-file`) and the three-command comments read under `set -o pipefail` (a failed read stops); write 3 as 3.1 find the worktree (`t3_worktree_list` `threadId`/`refKind` `local`/`query`; on no old thread or `thread_not_found`, `t3_project_read` root + `git -C <root> worktree list --porcelain`), 3.2 `t3_thread_interrupt` `stop: true` then `t3_thread_organize` `archive` (`thread_not_found` is done), 3.3 `git -C <worktreePath> status --porcelain` clean check; unassign, clear "Run thread", "Attempt" `<n>`, "Run phase" plan, Status, assign. Resume, by "Attempt" (design D4 Resume): at `<n>` − 1 run writes 3, 4, 5, 9 as fresh; at `<n>` skip the clean check and write 4, skip write 5 when "Run thread" names the new thread, run write 9 only when unassigned. Read back the stop with Switch step 4's idle fields, waiting at most 5 minutes, then stop unarchived. A live "Run thread" with another title is left alone and stops the restart before the clean check with its owner step. Stop the old thread only when `t3_thread_read` gives it an earlier launch key of this issue as title. Fall back to git also when no ref with a `worktreePath` equals the branch; stop when the match is the main checkout.
- [ ] **Step 4: Write › Writes 10–14, stops and report**: branch kept (read back its remote ref; a 404 with no worktree stops with the owner step) or linked as Claim write 5; search the new launch key (reuse, or stop on error/full page/several); launch with `existing_worktree` + `worktreePath` or Claim's strategy, `clientRequestId` the launch key, the start instruction with `<attempt>` `<n>` and the restart paragraph, and the owner step `git worktree remove <path>` for a branch checked out elsewhere; "Run thread"; the `Run restart complete.` comment; remove `blocked` unless an agent `Question from the task thread.` comment newer than the claim time has no newer `Answer from the task thread.`; the finish case (completion comment, `blocked`, "Attempt" `<n>`, "Run thread" the comment's `Thread:`, no newer stop, no unanswered question newer than the claim time) runs only this write; a kept label gets the owner step "after answering, run the same command, or remove `blocked`"; the `## Restart` report template.
- [ ] **Step 5: SKILL.md.** In the procedures line (line 10), "four procedures" becomes "five procedures" and gains **Restart a task**; add `## Restart a task` (about 10 lines: who runs it, the command, preconditions, the lock, the order in one line each group, resume, link `references/run-github.md#restart`); rewrite the description to name "restart a claimed task as a new attempt (for example `restart owner/name#7 attempt 2`; no `<` or `>` in the description)" within 1024 characters by shortening the onboarding sentence. Check: `wc -l` < 500.
- [ ] **Step 6: Verify.** `node scripts/skills.mts validate` (0 errors), `claude plugin validate .`.
- [ ] **Step 7: Commit.** `git commit -am "feat(project-conductor): restart a task as a new attempt" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 5: Checks (task 4.1)

- [ ] **Step 1:** `pnpm install --frozen-lockfile` if needed, then `openspec validate restart-task-attempt --strict`, `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`. Expected: all pass. Fix and commit anything that fails.
- [ ] **Step 2:** Tick tasks 1.1–4.1 in `tasks.md` as each passes; then write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
