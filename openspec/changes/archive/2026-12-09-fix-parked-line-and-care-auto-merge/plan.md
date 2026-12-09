# Parked Line and Care Auto-Merge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The conductor sees a parked question with or without its final full stop, and in care auto-merge is off while the head is not reviewed.

**Architecture:** Skill text and its documented shell fences only. One jq filter in `run-github.md` changes; one new fence and rule go into `care-github.md`. Integration tests extract the fences and run them with a stub `gh` (`tests/support/doc-fence.mts`).

**Tech Stack:** Markdown skills, bash, jq, Node 26 `node:test`, strict `.mts`.

**Spec:** `specs/conductor-wake/spec.md`, `specs/task-run-thread/spec.md` and `design.md` in this folder.

## Global Constraints

- Do not edit `openspec/schemas/superspec/` (a stamped copy of the fork).
- A parked line with a real reason that is accepted today is still accepted.
- The pull request stays ready in care; `until: "checks"` is never used there.
- The phrases that `tests/integrations/project-conductor/restart-recovery.test.mts` matches in `care-github.md` and in `skills/task-run/SKILL.md` stay.
- Commits follow Conventional Commits.

## Review Focus

1. **A quoted `Parked:` line lower in a plain question**: still not parked (existing test).
2. **`Parked: .` or no reason**: not parked (Task 1).
3. **`--disable-auto` fails but auto-merge is already off**: the read-back says `OPEN off`, go on (Task 2).
4. **The read-back itself fails**: prints no state, so it counts as failed (Task 2).
5. **The pull request merged while it was being turned off**: prints `MERGED`, the run's work ends (Task 2).

---

### Task 1: Parked line (tasks 1.1 to 1.3)

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (Parked › Read, `parked.jq`), `skills/project-conductor/SKILL.md` (step "Read the parked items"), `skills/task-run/references/ask-owner-github.md` (Park, step 2)
- Test: `tests/integrations/project-conductor/parked.test.mts`

- [ ] **Step 1: Write the failing tests**

  ```ts
  test('a parked line without its final full stop is listed as with it', async () => {
    const open = { ...Q1, body: Q1.body.replace('reachable.', 'reachable') };
    const run = await wake({ items: [TWO[0]], comments: [[open]] });
    assert.equal(run.list, '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n');
    assert.equal(run.decision, 'send 101');
  });
  ```

  Add to `NOT_PARKED`: `a parked line with only a full stop` (`parked(1, '')`) and `a parked line with no reason` (fourth line `Parked: `).

- [ ] **Step 2: Run and see the first test fail**

  Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/project-conductor/parked.test.mts`
  Expected: only the new "without its final full stop" test fails, with an empty list.

- [ ] **Step 3: Change `parked.jq`**

  Select with `test("^Parked: .*[^. ]")`; the reason is `($line | ltrimstr("Parked: ") | sub("[. ]+$"; ""))`.
  In the Read paragraph and in `SKILL.md`, say after `Parked: <reason>.` that the line counts with or without the final full stop.

- [ ] **Step 4: Reword Park step 2**

  The text after the template: `<reason>` is one line that says what is missing and what was tried, and the line ends with a full stop. Then a `text` block with two whole lines:

  ```text
  Parked: the T-Watch does not answer on the home PC.
  Parked: the criterion needs an Android phone, and this host has no homepc skill.
  ```

  Keep the sentences that the conductor reads this line and that a pull request number comes after it. The words "no full stop at its end" go.

- [ ] **Step 5: Run the test file again**: all pass. Commit `fix(project-conductor): accept a parked line without its final full stop`.

### Task 2: Auto-merge off for an unreviewed head (tasks 2.1 and 2.2)

**Files:**
- Modify: `skills/task-run/references/care-github.md` (Routing › Route 4, A care turn), `skills/task-run/SKILL.md` (Apply), `openspec/design/archive/2026-11-unattended-task-runs/adr-archive-before-review-and-watch-from-the-thread.md`
- Create: `tests/integrations/task-run/care-auto-merge.test.mts`

- [ ] **Step 1: Write the failing test**

  It reads `care-github.md`, takes the fence that starts with `gh pr merge <n> --disable-auto`, and runs it with `runFence`, `<n>` filled with `5` and `errexit: false`. The stub does not run `--jq`, so its second answer is what `gh` would print; a third test runs the fence's own jq expression with real `jq`.

  - The calls are `pr merge 5 --disable-auto`, then one that starts `pr view 5 --json state,autoMergeRequest`.
  - With the first call failing (`code: 1`) and the second answering `OPEN off`, the output is `OPEN off`: the read-back decides.
  - The jq expression prints `OPEN off` for `{"state":"OPEN","autoMergeRequest":null}`, `OPEN on` for an object there, and `MERGED off` for a merged pull request.

  Text tests, as `restart-recovery.test.mts` does for these files:
  - In "A care turn", the auto-merge check comes before `**Step 9's guard.**`.
  - The check comes before the `Head review stopped` guard in three more places: route 4's "No line" bullet, its "`arming <sha>` only" bullet, and `SKILL.md` › Apply.
  - The "`arming <sha>` only" bullet and Apply say that items 1 to 4 run before the hand-off, name the merged-at-once case, and allow the bare-line wait only when nothing is left to fix.

- [ ] **Step 2: Run and see it fail** with "block not found" and the missing text.

- [ ] **Step 3: Write the rule in `care-github.md`**

  Replace the paragraph `**Ready.**` with `**Ready, and auto-merge off for an unreviewed head.**`: design D2 and D3, with this fence:

  ```bash
  gh pr merge <n> --disable-auto
  gh pr view <n> --json state,autoMergeRequest --jq '"\(.state) \(if .autoMergeRequest == null then "off" else "on" end)"'
  ```

  It keeps the sentence about step 9's draft-only clauses, now ending "the PR stays ready and auto-merge stays off". A line before item 1 says that the turn first makes the auto-merge check, and item 1 says "before any other care write". Item 2 says that auto-merge goes off before its pushes; item 4 says that it goes on here and is read back.

  Route 4 ("No line" and "`arming <sha>` only") and `SKILL.md` › Apply: the five steps of design D2, "Resume routes", written once in `care-github.md` under route 4 as "**Before the hand-off.**" and named in both bullets and in Apply, each before its stop guard. The "Open and unarmed" sentence stays and goes on: items 1 to 4, not only the Auto-merge rule. `SKILL.md` is at its 85-line limit: edit the Apply paragraph in place. An answer that ends care ("take over", "end care") says in the thread when auto-merge is off.

- [ ] **Step 4: Add the two ADR notes** (design D4), in the ADR's own "Superseded by" form: under the disarm option and under the consequence "Auto-merge stays armed through a later push".

- [ ] **Step 5: Run** the new test file and `restart-recovery.test.mts`: all pass. Commit `fix(task-run): turn auto-merge off while a care fix is not reviewed`.

### Task 3: Repository checks (task 3.1)

- [ ] **Step 1:** `node scripts/skills.mts validate` and `claude plugin validate .` exit 0.
- [ ] **Step 2:** `pnpm run check` exits 0. Commit any fix.
