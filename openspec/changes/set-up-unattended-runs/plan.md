# Set Up Unattended Runs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** This repository is ready for conductor runs. Its specs pass strict validation, its Superspec copy is at the fork's `main` with the review step, its decision policy has the conductor part, and `conductor-phase-open` is switched on with its rule, while hand sessions are unchanged.

**Architecture:** This is configuration, specs, docs and two test inputs. No shipped tool changes. The spec cleanup is one wording-only commit. The schema comes in through `superspec-setup` update mode as its own commit. The policy, harness config, rule file, pointer block and one docs line form a third commit.

**Tech Stack:** OpenSpec CLI 2.2.0, the `superspec-setup` update blocks (POSIX sh), and the hooked-rules CLI at `.agents/harness/hooked-rules/cli.mjs` (0.7.0).

**Spec:** `openspec/changes/set-up-unattended-runs/` (`brainstorm.md`, `design.md`, `specs/unattended-run-setup/spec.md`, `specs/hooked-rules-delivery/spec.md`). Task file: issue #41.

## Global Constraints

- Config value exactly: `"hooked-rules": {"stops": ["superspec-finalize-pending", "conductor-phase-open"]}`.
- Rule file path exactly `.agents/hooked-rules/repo-conductor-run.md`. Never create `repo-unattended-run.md`.
- Never hand-edit `openspec/schemas/superspec/**`, `.agents/harness/**` or `skills/*/assets/**`. Never hand-edit the pointer block.
- Spec cleanup keeps every sentence, list item and scenario, and the first part keeps the original name. Owner-approved exceptions only: cutting a sentence at clause boundaries, each clause word for word, with each part repeating the original subject and SHALL/MUST phrase verbatim; and one new scenario for a part with none, restating one of its own SHALL sentences. Every use is listed in the PR.
- No `tool.json` bump. No new dependencies.
- Conventional Commits. The PR title starts with `chore:`. The PR body says `Refs #41` with no closing keyword.
- Keep every existing decision-policy row, hooked rule and verify-gate setting.

## Review Focus

- A turn end in a hand-started session (no run mark) must pass. Task 4, Step 4 checks it.
- A rule that lists `conductor-phase-open` while the config doesn't switch it on is an error. Task 4, Step 3 runs `check` after the config change, in that order.
- A clash, a consistency finding or the final diff of the update must reach the owner, not be resolved silently. Task 2, Steps 3 and 5.
- A spec split that drops or rewords a sentence, list item or scenario would change the contract silently. Task 1, Step 4 compares the sorted sentences and scenarios before and after.
- A conductor row reworded on the way in from the template would drift from the skill. Task 3, Step 2 diffs against the template.

---

### Task 0: Branch and baseline

- [ ] **Step 1:** `git branch -m chore/set-up-unattended-runs`. Commit this change folder as `docs(openspec): plan set-up-unattended-runs`.
- [ ] **Step 2:** `test ! -e "$(git rev-parse --git-dir)/agent-harness/conductor-run.json" && echo no-mark`. Expected output: `no-mark`.
- [ ] **Step 3:** Save the baseline outputs to the scratchpad:
  - `openspec schemas --json`;
  - `openspec validate --all` (expected: 26 passed);
  - `openspec validate --all --strict` (expected: 17 failed);
  - `node .agents/harness/hooked-rules/cli.mjs check` (expected: exit 0);
  - `grep commit openspec/schemas/superspec/.superspec-source.yaml` (expected: `1469308f…`);
  - the normative snapshot: for each spec id from `openspec list --specs --json`, write `openspec show <id> --type spec --json` to `<scratchpad>/specs-before/<id>.json`.

### Task 1: Strict specs

**Files:** Modify `openspec/specs/*/spec.md`, the 17 specs that `openspec validate --all --strict --json` lists as failing. Skip the requirement "This repository delivers hooked rules", which this change's delta replaces.

- [ ] **Step 1:** List the targets: `openspec validate --all --strict --json | jq -r '.items[]|select(.valid==false)|.id'`. For each spec, run `openspec validate <id> --type spec --strict` to find the flagged requirements.
- [ ] **Step 2:** Edit one spec at a time. Split a long requirement into `### Requirement: <original name>` plus one or more `### Requirement: <original name>: <aspect>`, each holding its own normative sentences. Move each existing scenario under the part it tests. Where moving text is not enough:
  - a sentence still over the limit is cut only at clause boundaries, each clause word for word. Each part goes in its own requirement and repeats the original subject and SHALL/MUST phrase verbatim (for example "The list SHALL cover:");
  - a part left with no scenario gets exactly one new scenario that restates one of its own SHALL sentences as WHEN/THEN.

  Add each use to `<scratchpad>/cleanup-exceptions.md` (spec, requirement, the cut sentence with its repeated lead-in, or the new scenario). Rerun that spec's strict check until it passes.
- [ ] **Step 3:** Purposes: write one sentence each for `node-test-suites`, `skill-distribution-catalogs` and `superspec-ship-proof`, taken from their requirements.
- [ ] **Step 4:** Write the snapshot again to `specs-after/`. With a short `node` script in the scratchpad, for each spec:
  - from each `requirements[].text`, collapse whitespace runs to one space, split on `(?<=[.;:])\s+` and before list-item starts (`- `, `1. `), and strip a trailing `.` or `;`;
  - compare the sorted multiset of all fragments, and separately of `scenarios[].rawText`, before and after;
  - allow only the differences in `cleanup-exceptions.md` (repeated lead-ins, new scenarios);
  - assert that every baseline requirement name still exists.

  Then `openspec validate --all --strict` must fail only on `hooked-rules-delivery`'s "This repository delivers hooked rules".
- [ ] **Step 5:** Commit as `docs(openspec): split long requirements for strict validation`.

### Task 2: Superspec update

**Files:** `openspec/schemas/superspec/**` and `openspec/superspec-updates/<date>-<sha>.md`, both written by the blocks.

**Interfaces:** Produces the stamp `commit` at fork `main` (`d8c3247…` or newer) and the update report path, which the PR cites.

- [ ] **Step 1:** Run `openspec validate --all`. It must pass, or stop.
- [ ] **Step 2:** Run the `update:prepare` and `update:merge` blocks of `skills/superspec-setup/references/update.md` verbatim, each as one `bash <<'BLOCK'` call. Write out `$work` in every later call.
- [ ] **Step 3:** Resolve (§3) and run the consistency check (§4). Keep a local addition and take a fork change. A clash where both sides changed the same rule, a contradiction, a rule stated twice or a consistency finding goes to the owner (in a conductor run: ask in the task thread) and waits.
- [ ] **Step 4:** In this order: run `update:apply`; run the three §6 checks; draft `$work/report.md`; run `update:report`. Run `update:snapshot` only after a check fix the owner approved.
- [ ] **Step 5:** Show the owner the report and `git diff --no-index --ignore-cr-at-eol "$work/ours" openspec/schemas/superspec`, then wait for approval (§8). Stop if it is not approved, and use the undo block.
- [ ] **Step 6:** Commit with the `update:commit` block (message `chore: update the Superspec schema to <short>`). Then check:
  - `grep -c "Separate review:" openspec/schemas/superspec/schema.yaml` is greater than 0 (6 at `d8c3247`);
  - `grep -n "Head review" openspec/schemas/superspec/schema.yaml` matches;
  - `openspec validate --all` passes;
  - `openspec schemas --json` lists `superspec` with `source: project`.

### Task 3: Decision policy

**Files:** Modify `openspec/decision-policy.md`.

- [ ] **Step 1:** After the line "A specific row wins over \"An open design choice\": that row covers only a choice no other row names.", insert these two lines, copied from the template:

```
A conductor run is a session whose worktree has the run mark `<git dir>/agent-harness/conductor-run.json`;
the rows that start "In a conductor run" apply only there.
```

  Before the `| No row fits | Ask |` row, insert the four `| In a conductor run: … |` rows from `skills/superspec-setup/references/decision-policy.md`, byte for byte.
- [ ] **Step 2:** Run `diff skills/superspec-setup/references/decision-policy.md openspec/decision-policy.md`. Expected: no output. Any line left over must be a repository-only row.
- [ ] **Step 3:** Run `git diff openspec/decision-policy.md`. Expected: only `+` lines, with no `-` line.

### Task 4: Conductor stop

**Files:** Modify `.agents/harness.json`, `AGENTS.md` (the generated block), `tests/integrations/hooked-rules/delivery.test.mts:1604-1627` and `skills/agent-harness-hooked-rules/SKILL.md:268`. Create `.agents/hooked-rules/repo-conductor-run.md`.

- [ ] **Step 1:** In `.agents/harness.json`, set the `hooked-rules` value to the Global Constraints config. Leave the other keys unchanged.
- [ ] **Step 2:** Create the rule file with exactly:

```markdown
---
pointer: "In a conductor run, hand off the phase before you stop; see task-run."
stops: ["conductor-phase-open"]
---

This worktree is a conductor run. Before you end the turn, finish the phase by the schema, or record the hand-off in the run mark as `task-run` says.
```

- [ ] **Step 3:** Run `node .agents/harness/hooked-rules/cli.mjs pointers`, then `… check` and `… pointers --check`. Expected: all exit 0, and `AGENTS.md` gains the one line `- In a conductor run, hand off the phase before you stop; see task-run. — .agents/hooked-rules/repo-conductor-run.md`.
- [ ] **Step 4:** Hand-session proof:
  - Task 0, Step 2 still prints `no-mark`.
  - This session's next turn end is not blocked by a "Conductor run …" line.
  - The no-mark unit test in `src/hooked-rules/lib/run-mark.test.mts` and the conductor tests in `tests/integrations/hooked-rules/worktree.test.mts` ("blocks once", the sibling-worktree test, the FIFO fail-open test) stay green.
  - Note all of this in the PR.
- [ ] **Step 5:** In `tests/integrations/hooked-rules/delivery.test.mts`, the tests "this repository's rules load and its harness command matches build and update" and "the repository push rule applies only to a real git push" call `loadRules(repoRoot, { stops: ['superspec-finalize-pending'] })`. Run them first: they fail with `repo-conductor-run.md: stop predicate "conductor-phase-open" is not switched on`. Replace the literal with the `stops` read from `JSON.parse(readFileSync(join(repoRoot, '.agents/harness.json'), 'utf8'))['hooked-rules'].stops`, keeping every assertion. In the first test add:

```ts
const conductor = rules.find((rule: any) => rule.name === 'repo-conductor-run.md');
assert.ok(conductor, 'repo-conductor-run.md loads');
assert.deepEqual(conductor.stops, ['conductor-phase-open']);
assert.deepEqual(conductor.skills, []);
```

  Change the comment's "This repository delivers hooked rules" to "Hooked rules installed in this repository". Run only that file with `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/delivery.test.mts`; expect it to pass.
- [ ] **Step 6:** In `skills/agent-harness-hooked-rules/SKILL.md`, change "`.agents/hooked-rules/repo-conductor-run.md`; this repository does not install it:" to "`.agents/hooked-rules/repo-conductor-run.md`, as this repository does:".

### Task 5: Contract check and full checks

- [ ] **Step 1:** Read `openspec/design/archive/2026-11-unattended-task-runs/adr-decide-by-policy-and-ask-in-the-thread.md` and the SF RFC's `#policy-template` section. Build a table with the columns ADR row, place in `openspec/decision-policy.md` (the row's text) or SF placement, and reason. Every ADR row needs a line. Save it for the PR body.
- [ ] **Step 2:** Run `pnpm install --frozen-lockfile`, `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate --all --strict` and `pnpm run check`. Expected: all pass, except that strict fails on exactly one item: `hooked-rules-delivery`'s "This repository delivers hooked rules". Strict reads main specs without the deltas, and the archive removes that requirement.
- [ ] **Step 3:** Prove the post-archive state before verify runs:
  - `cp -r openspec <scratchpad>/archive-probe/openspec`, then `git init` that folder;
  - run `openspec archive set-up-unattended-runs -y` there, then `openspec validate --all --strict`;
  - expect `hooked-rules-delivery` to get +4 added, −1 removed, `unattended-run-setup` to be created with its Purpose, and no failed item.

  Save the output. Verify records the in-repo strict failure as expected until the archive, with this output as evidence.
- [ ] **Step 4:** Commit `chore: switch on conductor runs in this repository`. The body says `Refs #41` and ends with the attribution line.
## Finalize notes

- After finalize's archive step, run `openspec validate --all --strict` and expect no failed item. The new `unattended-run-setup` spec takes its Purpose from the delta. This output is the PR's evidence for "Set up".
- The PR proposes a follow-up task: run `openspec validate --all --strict` in `scripts/verify.mts` and CI, so the specs stay strict.
- The PR body lists `cleanup-exceptions.md`, the update report, the ADR shape table, the hand-session proof and the owner answers in `brainstorm.md`.
