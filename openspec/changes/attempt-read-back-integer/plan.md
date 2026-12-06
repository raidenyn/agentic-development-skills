# Attempt Read-Back Integer Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The conductor prints the board's "Attempt" as a whole number (`attempt=1`, `… attempt 1`) in every jq line of `run-github.md` that prints it, even when GitHub returns `1.0`.

**Architecture:** Only documentation jq changes: three bash fences in `skills/project-conductor/references/run-github.md` wrap `.attempt.number` with `floor`. A new integration test pulls those fences out of the doc, as `judge.test.mts` does, and runs them with `jq` on item JSON written as text, so `1.0` reaches jq unchanged.

**Tech Stack:** jq (1.7+ keeps number literals; 1.8.1 here), Node 26 `node:test`, strict `.mts`.

**Spec:** `openspec/changes/attempt-read-back-integer/specs/conductor-wake/spec.md`, with `design.md` and `brainstorm.md` in the same folder.

## Global Constraints

- Unset "Attempt" prints as today: empty in the item and Restart facts (`attempt=`), `attempt=null` in the Claim read-back (Release write 3 at `run-github.md` ~598 expects it); the launch key's default stays 1.
- `tostring` and `tojson` are not fixes: both keep `1.0`.
- Do not change how "Attempt" is written, stored in `board.json`, or compared (the Judge's numeric comparisons stay as they are).
- Tests are strict `.mts`, use only Node built-ins plus `tests/support/temp.mts`, and start `jq`/`bash` only from `tests/integrations/` (unit tests may not start programs).
- Functions stay under Biome's cognitive complexity 15 and 80 lines.
- Commits follow Conventional Commits, scope `project-conductor`.

## Review Focus

1. **`2.0` from a restart** — restart write 6 sets "Attempt" to `<n>` and reads it back through the Claim read-back, which must print `attempt=2`; the Restart facts must too. Covered by the claim `2.0` test and the restart test.
2. **Unset "Attempt" in the Claim read-back** — Release write 3 clears the field and expects `attempt=null`; `null | floor` would error. The read-back must print `attempt=null` and exit 0. Covered by the claim test with no attempt.
3. **Fixture written through `JSON.stringify`** — turns `1.0` into `1` and the test passes on the broken doc. The tests write the attempt as text and Step 2 of Task 1 shows them failing first.
4. **Fence located by a string the fix changes** — locate each fence by a marker that stays after the fix (below), so the test keeps finding it.
5. **Launch key default** — an unset "Attempt" must still give `… attempt 1`. Covered by the item-facts test with no attempt.

---

### Task 1: Regression test and the jq fix

**Files:**
- Create: `tests/integrations/project-conductor/attempt-print.test.mts`
- Modify: `skills/project-conductor/references/run-github.md` (lines ~514-515, ~779, ~871)

**Interfaces:**
- Consumes: `tempDir()` from `tests/support/temp.mts` (as `judge.test.mts` uses it).
- Produces: nothing other tasks use.

The three fences, each found as the ```` ```bash ```` fence whose body contains a marker that the fix leaves in place:

| Fence | Marker | Input file the fence reads | Placeholders to fill |
|---|---|---|---|
| Item facts (Repair, "The facts of one item") | `"launch-key=` | `<work>/board.json` (an array of items) | `<work>` → temp dir, `<repo>` → `o/r`, `<issue>` → `1` |
| Claim read-back ([Claim](#claim)) | `"assignees=` | `<work>/after-<owner>-<name>-<issue>.json` (an array of one item) | `<owner>-<name>-<issue>` → `o-r-1` first, then `<work>` |
| Restart facts | `<work>/restart-<f>.json` (the only fence holding it; the prose mention does not count) | `<work>/restart-<f>.json` (an array of one item) | `<work>`, `<f>` → `o-r-1`, `<agent>` → `agent-bot` |

Replace `<owner>-<name>-<issue>` as one token before any other placeholder; replace only the placeholders listed for that fence.

- [ ] **Step 1: Write the failing test**

  Helpers in the file:
  - `fenceContaining(doc: string, marker: string): string` — the body of the one bash fence that contains `marker`; throws when none or several do.
  - `itemJson(attempt: string | null): string` — one item as **text**, with `"attempt": {"number": <attempt>}` spliced in literally (`null` gives `"attempt": null`). The item has `id`, `status {name}`, `runPhase {name}`, `runThread {text}`, and `content` with `__typename: "Issue"`, `number: 1`, `state: "OPEN"`, `repository {nameWithOwner: "o/r"}`, `assignees {nodes: [{login: "agent-bot"}]}`, `labels {totalCount: 0, nodes: []}`, `linkedBranches {totalCount: 1, nodes: [{ref: {name: "fix/1-x"}}]}`, `closedByPullRequestsReferences {totalCount: 0, nodes: []}`.
  - `run(fence: string, file: string, json: string): Promise<string>` — writes `[<json>]` to `file` in a temp dir, fills the placeholders, runs the fence with `bash -c`, returns stdout.

  Tests and assertions:
  - `item facts print attempt 1 for 1.0`: output has a line starting `item=` that contains ` attempt=1 ` and a line exactly `launch-key=o/r#1 attempt 1`.
  - `item facts with no attempt`: ` attempt= ` and `launch-key=o/r#1 attempt 1`.
  - `claim read-back prints attempt=1 for 1.0`: some output line starts `attempt=1 run-phase=`.
  - `claim read-back prints attempt=2 for 2.0`: some output line starts `attempt=2 run-phase=` (restart write 6's read-back).
  - `claim read-back with no attempt`: some output line starts `attempt=null run-phase=` (jq exits 0).
  - `restart facts print attempt=2 for 2.0`: some output line starts `attempt=2 run-thread=`.

  Match lines by prefix, never by position.

- [ ] **Step 2: Run it and see it fail**

  Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/project-conductor/attempt-print.test.mts`
  Expected: 5 tests FAIL — `attempt=1.0`, `attempt 1.0`, `attempt=2.0` in the outputs. The two no-attempt cases (item facts, claim read-back) already pass: they pin today's unset behaviour, which the fix must keep.

- [ ] **Step 3: Fix the three fences in `run-github.md`**

  - Item facts: `attempt=\(.attempt.number | if . == null then "" else floor end)` and `attempt \(.attempt.number // 1 | floor)`.
  - Claim read-back: `attempt=\(.attempt.number | if . == null then . else floor end)` (keeps `attempt=null` for Release write 3).
  - Restart facts: `attempt=\(.attempt.number | if . == null then "" else floor end)`.

  Touch nothing else in those fences. Then `grep -rn 'attempt.number' skills/` must show only these forms.

- [ ] **Step 4: Run the test and see it pass**

  Same command as Step 2. Expected: all 6 tests pass. Also run `tests/integrations/project-conductor/judge.test.mts` the same way: still passes.

- [ ] **Step 5: Commit**

  ```bash
  git add tests/integrations/project-conductor/attempt-print.test.mts skills/project-conductor/references/run-github.md
  git commit -m "fix(project-conductor): print the Attempt number as an integer"
  ```

### Task 2: Repository checks

**Files:** none new.

- [ ] **Step 1:** `node scripts/skills.mts validate` — exit 0.
- [ ] **Step 2:** `claude plugin validate .` — exit 0.
- [ ] **Step 3:** `pnpm install --frozen-lockfile && pnpm run check` — exit 0. Fix Biome findings in the new test (complexity, formatting) without raising limits.
- [ ] **Step 4:** Commit any fixes with `fix(project-conductor): …` or `test(project-conductor): …`.
