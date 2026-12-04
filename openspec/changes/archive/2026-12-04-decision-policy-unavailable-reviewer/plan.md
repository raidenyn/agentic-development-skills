# Unavailable-Reviewer Policy Row Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Install the fork's Review rule at `749ba1c` in this repository's Superspec copy and add one decision-policy row that points to it.

**Architecture:** Two independent pieces of work, done in order. First, `superspec-setup` update mode brings `openspec/schemas/superspec/` from fork commit `d8c3247` to `749ba1c`. At that commit the review rule lives in `rules/review.md`; `schema.yaml` delegates to it. Then one pointer row goes into the policy template and, worded the same, into this repository's policy. A test that counts the template's rows changes first.

**Task ticking:** tick each `tasks.md` item when its plan step is done (1.1–1.5 in Task 1, 2.1–2.5 in Task 2, 3.1–3.3 in Task 3), not all at the end.

**Tech Stack:** Markdown, OpenSpec CLI, `skills/superspec-setup/references/update.md` shell blocks, Node 26 `node:test` (`.mts`).

**Spec:** `openspec/changes/decision-policy-unavailable-reviewer/` — `design.md`, `specs/superspec-onboarding/spec.md`, `specs/unattended-run-setup/spec.md`, `tasks.md`.

## Global Constraints

- Fork commit to install: `749ba1c482da108572b6cc341ab8a36570e4eaf4`. Stop and ask if fork `main` differs.
- The stamped copy changes only through `superspec-setup` update mode; never edit `openspec/schemas/superspec/` by hand.
- Row text, used byte for byte in both policy files:
  `| A review round or the writable fix after the cap fails, or that fix makes a stray write, while its reviewer is not on the session's own model (a child that cannot start counts as failing) | Follow the schema's "Review rule"; it decides the retry, the fallback and the listing. Every stop of that rule that waits for the owner, a stray write and the writable fix's "stop as on a stray write" included, is an Ask under this policy. This row does not cover a round or fix whose reviewer is already on the session's own model: follow the schema's rule there too, its stops being Asks the same way |`
- Row place: right after the row starting `| A procedural question from a framework skill`, before the first row starting `| In a conductor run`. `| No row fits | Ask |` stays last.
- Owner gates (never procedural; outside a conductor run ask in the session, inside one in the task's T3 thread): `main` moved, a section 3 clash or `contradiction`, a section 4 finding, a section 6 failed check or `unapproved change`, the section 8 approval.
- Commit messages follow Conventional Commits.

## Review Focus

- Fork `main` moved past `749ba1c` between planning and apply → stop before the merge block (Task 1 Step 2).
- A reader meets a reviewer on the session's own model that fails its first round → the row sends them to the schema, not to "No row fits" (the closing clause; checked by the phrase in Task 2 Step 1).
- The row lands among the conductor rows or after "No row fits" → placement assertion in Task 2 Step 1.
- The two policy files drift apart → `diff` in Task 2 Step 5.
- The rule moved from `schema.yaml` to `rules/review.md`, and the schema folder gains shared rule files → Task 1 Step 6 checks the rule file and the report's 7 rows.

---

### Task 1: Update the schema copy to fork `749ba1c`

**Files:**
- Modify (by update mode only): `openspec/schemas/superspec/schema.yaml`, `INTEGRATION.md`, `README.md`, `templates/brainstorm.md`, `.superspec-source.yaml`
- Create (by update mode): `openspec/schemas/superspec/rules/question-boundary.md`, `rules/review.md`, `rules/stop-check.md`, `openspec/superspec-updates/<YYYY-MM-DD>-749ba1c.md`

**Interfaces:**
- Consumes: the stamp `commit: d8c324730ce59f65ec248b004b0e5e521bb71dd4`.
- Produces: a schema copy whose `rules/review.md` holds the retry-then-fallback rule; Task 2's row points to it.

- [ ] **Step 1: Confirm the folder is clean.** Run `git status --porcelain --ignored -- openspec/schemas/superspec`. Expected: no output.
- [ ] **Step 2: Prepare (update.md section 1).** Run section 1's `openspec validate --all` check first (expected `0 failed`; stop if not), then the prepare block as written. Compare its `theirs:` line with `749ba1c482da108572b6cc341ab8a36570e4eaf4`. If they differ: delete `$work`, stop, and ask the owner (gate "`main` moved").
- [ ] **Step 3: Merge, Resolve, Consistency check (sections 2–4).** Expected: `from-fork` for `INTEGRATION.md`, `README.md`, `schema.yaml`, `rules/question-boundary.md`, `rules/review.md`, `rules/stop-check.md` and `templates/brainstorm.md`; `unchanged` for the other 8 templates; no consistency finding. Anything else: stop and ask the owner, writing nothing for it first.
- [ ] **Step 4: Apply and Checks (sections 5–6).** Expected: every check passes. A failed check or an `unapproved change` is an owner gate.
- [ ] **Step 5: Report (section 7).** In the report draft, add under the header:
  `- Fork PRs: raidenyn/superspec#5 (review-model-unavailable), raidenyn/superspec#6 (contain-opencode-writable-fix), raidenyn/superspec#7 (batch-artifact-review)`
  (a deliberate addition to the section 7 header, so the report names the fork PRs it installs) and give each "taken from the fork" row a one-line summary of what the file gained: `rules/review.md` and its retry/fallback, stray-write stop and Review guard; `rules/stop-check.md`; `rules/question-boundary.md`; `schema.yaml`'s delegation to the rule files; `templates/brainstorm.md`'s Review mode; `INTEGRATION.md`'s reviewer references; `README.md`'s review notes, in the style of `openspec/superspec-updates/2026-12-03-d8c3247.md`.
- [ ] **Step 6: Check the result.**
  - `sed -n 's/^commit: //p' openspec/schemas/superspec/.superspec-source.yaml` → `749ba1c482da108572b6cc341ab8a36570e4eaf4`
  - the report has the `Fork PRs:` line and 7 "taken from the fork" rows
  - `git grep -n "decide by the policy" -- openspec/schemas/superspec` prints nothing (exit 1 expected)
  - `grep -c "Retry a failed round once" openspec/schemas/superspec/rules/review.md` prints `1`
  - `grep -q "## Review rule" openspec/schemas/superspec/rules/review.md` passes
  - `openspec schema validate superspec` passes
- [ ] **Step 7: Owner gate (section 8).** Run the two section 8 review commands, show the owner their output and the report, and wait for approval. The section 7 report block already records the report's hash; if the report changes after it, show it again and rerun that block before approval.
- [ ] **Step 8: Commit.** Run the section 8 commit block (it stages only the schema folder and the report; its message is `chore: update the Superspec schema to 749ba1c`).

### Task 2: Add the unavailable-reviewer row (test first)

**Files:**
- Test: `tests/integrations/superspec-setup/reminder.test.mts` (test "policy template has the required rows", ~lines 159–189)
- Modify: `skills/superspec-setup/references/decision-policy.md`
- Modify: `openspec/decision-policy.md`

**Interfaces:**
- Consumes: Task 1's schema copy (the rule the row points to).
- Produces: nothing later tasks call.

- [ ] **Step 1: Write the failing test.** In "policy template has the required rows":
  - add to the phrases list: `'a child that cannot start counts as failing'`, `"whose reviewer is already on the session's own model"`, `'is an Ask under this policy'`, `'or that fix makes a stray write'`, `'Review rule'`;
  - change `assert.equal(rows.length - 2, 15, 'the fifteen decision rows, plus a header and separator')` to `16` / `'the sixteen decision rows, plus a header and separator'`;
  - add after the conductor-rows assertion:

```ts
const at = (prefix: string) => rows.findIndex((row) => row.startsWith(prefix));
const reviewerRow = rows.findIndex((row) => row.includes('a child that cannot start counts as failing'));
assert.equal(
  reviewerRow,
  at('| A procedural question from a framework skill') + 1,
  'the reviewer row follows the procedural row',
);
assert.ok(reviewerRow < at('| In a conductor run'), 'the reviewer row comes before the conductor rows');
```

- [ ] **Step 2: Run it to see it fail.** `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/superspec-setup/reminder.test.mts`. Expected: "policy template has the required rows" FAILS on the missing phrase.
- [ ] **Step 3: Add the row to the template.** Insert the Global Constraints row text as its own line in `skills/superspec-setup/references/decision-policy.md`, after the `| A procedural question from a framework skill` row.
- [ ] **Step 4: Add the same row to the repository's policy.** Same line, same place, in `openspec/decision-policy.md`.
- [ ] **Step 5: Verify.**
  - `diff openspec/decision-policy.md skills/superspec-setup/references/decision-policy.md` → no output
  - `git diff --numstat -- openspec/decision-policy.md skills/superspec-setup/references/decision-policy.md` → `1	0	<path>` for each file
  - `tail -1 openspec/decision-policy.md` and `tail -1 skills/superspec-setup/references/decision-policy.md` → `| No row fits | Ask |` for both
  - `grep -c '^| In a conductor run' skills/superspec-setup/references/decision-policy.md` → `5`
  - `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/superspec-setup/reminder.test.mts` → "policy template has the required rows" PASSES
- [ ] **Step 6: Commit.**

```bash
git add tests/integrations/superspec-setup/reminder.test.mts skills/superspec-setup/references/decision-policy.md openspec/decision-policy.md
git commit -m "docs(superspec-setup): point the unavailable-reviewer case to the schema rule"
```

### Task 3: Repository checks

**Files:** none changed unless a check fails.

- [ ] **Step 1:** `openspec validate decision-policy-unavailable-reviewer --strict` → valid; `openspec validate --all` → `0 failed`. `openspec validate --all --strict` already fails before this change on `spec/board-onboarding` (a requirement over 500 characters); that is an unrelated failing check: retry twice, then report it in the PR.
- [ ] **Step 2:** `node scripts/skills.mts validate` and `claude plugin validate .` → both pass.
- [ ] **Step 3:** `pnpm install --frozen-lockfile && pnpm run check` → passes. An unrelated failing check: retry twice, then fix or report it in the PR (decision policy).
- [ ] **Step 4:** Write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
