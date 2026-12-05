# Harness Contract Unattended Acknowledge Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** Stop running the harness event contract guard on every edit, and give a conductor run a
defined place to tell the owner what a contract change may break (issue #150).

**Architecture:** `scripts/affected.mts` `staticChecks` adds `CONTRACT_CHECK` only in `full` mode; the
full verify run, `pnpm run check` and CI keep the guard. The hooked rule and the contract README gain the
conductor-run path. The guard script and every fingerprinted file stay unchanged, so no `acknowledge`.

**Tech Stack:** Node 26 `.mts` repo scripts, `node:test`, Biome, Markdown hooked rules.

**Spec:** `openspec/changes/harness-contract-unattended-acknowledge/specs/harness-event-contract/spec.md`,
`design.md` in the same folder.

## Global Constraints

- Do not edit `scripts/harness-contract.mts`, `contracts/harness-events/contract.json`, anything under
  `contracts/harness-events/examples/`, `acknowledged.json`, the contract tests or their fixtures.
  `node scripts/harness-contract.mts check` must pass with the current `acknowledged.json`.
- Functions stay within Biome's cognitive complexity 15 and 80 lines; never raise a limit.
- Commits follow Conventional Commits.
- Keep the rule's frontmatter (`pointer`, `gates`) byte-identical: the pointer is mirrored in `AGENTS.md`
  and checked by `POINTERS`.

## Review Focus

- An edit of `contracts/harness-events/README.md` (not fingerprinted) must still plan the contract unit
  test but no guard — Task 1 test.
- Full mode for a guard or contract-test path must still plan `CONTRACT_CHECK`; a full run for a path
  under `contracts/harness-events/` still returns `null` (every check) — Task 1 test.
- An edit of `src/shared/lib/harness-contract.test.mts` (a contract file and a test) must still run that
  test through normal selection — Task 1 test.
- `scripts/verify.test.mts` assertions on `fullUnits`/`NEVER_RECORDED` must keep passing unchanged — Task
  1 Step 4.
- The rule text in a non-conductor session must still say to tell the user — Task 2 review by reading.
- The spec's "Unattended acknowledgement" scenarios are proved by reading the rule; the hooked-rules
  gate's delivery of the rule is unchanged and stays covered by the existing scenario.

---

### Task 1: Guard off the edit plan

**Files:**
- Modify: `scripts/affected.mts` (`staticChecks`, the comment above `CONTRACT_FILES`)
- Test: `scripts/affected.test.mts` (the three contract tests near line 289)

**Interfaces:**
- Consumes: `planChecks(paths: string[], mode: 'edit' | 'full', root: string): string[][] | null`,
  `CONTRACT_CHECK`, `UNIT`, `hasCheck` (existing test helpers).
- Produces: none for later tasks.

- [ ] **Step 1: Rewrite the contract tests**

Replace the three tests "a contract guard or contract test change runs the contract check", "an edit
under contracts/harness-events runs the guard and its unit test" and "a contract README is unknown in
full mode and runs the guard on edit" with:

```ts
test('an edit of the guard or a contract test does not run the contract check', () => {
  assert.ok(!hasCheck(planChecks(['scripts/harness-contract.mts'], 'edit', root), CONTRACT_CHECK));
  assert.ok(!hasCheck(planChecks(['tests/integrations/verify-gate/contract.test.mts'], 'edit', root), CONTRACT_CHECK));
  const unit = planChecks(['src/shared/lib/harness-contract.test.mts'], 'edit', root);
  assert.ok(!hasCheck(unit, CONTRACT_CHECK));
  assert.ok(hasCheck(unit, UNIT(['src/shared/lib/harness-contract.test.mts'])));
});

test('a full run for the guard or a contract test runs the contract check', () => {
  assert.ok(hasCheck(planChecks(['scripts/harness-contract.mts'], 'full', root), CONTRACT_CHECK));
  assert.ok(hasCheck(planChecks(['tests/integrations/verify-gate/contract.test.mts'], 'full', root), CONTRACT_CHECK));
});

test('an edit under contracts/harness-events runs the contract unit test but not the guard', () => {
  for (const file of ['contracts/harness-events/contract.json', 'contracts/harness-events/README.md']) {
    const plan = planChecks([file], 'edit', root);
    assert.ok(!hasCheck(plan, CONTRACT_CHECK), file);
    assert.ok(hasCheck(plan, UNIT(['src/shared/lib/harness-contract.test.mts'])), file);
    assert.equal(planChecks([file], 'full', root), null, file);
  }
});
```

The fixture map (near line 77) has no `src/shared/lib/harness-contract.test.mts`. Add
`'src/shared/lib/harness-contract.test.mts': 'export const x = 1;\n'` next to
`scripts/harness-contract.mts`, and add that path, in sorted position, to `ALL_UNIT` (near line 101),
which lists every fixture unit test. Do not add the integration contract test to the fixture: the
assertions on that path hold without it, as they do today.

- [ ] **Step 2: Run them and see the edit cases fail**

Run: `node scripts/unit-tests.mts scripts/affected.test.mts`
Expected: FAIL on the `!hasCheck(..., CONTRACT_CHECK)` assertions of the edit tests; the full-run test
passes.

- [ ] **Step 3: Plan the guard in full mode only**

In `staticChecks`, add `CONTRACT_CHECK` only when `mode === 'full'` and a path `isContractFile`; keep
`if (contractEdit) add(checks, [...UNIT_RUNNER, CONTRACT_TEST])`. Update the comment above
`CONTRACT_FILES` to: the guard runs in full runs (turn end, ticked task), never on an edit; an edit under
the contract folder runs the contract unit test.

- [ ] **Step 4: Run the planner and verify tests**

Run: `node scripts/unit-tests.mts scripts/affected.test.mts scripts/verify.test.mts`
Expected: PASS. Then `pnpm exec biome check scripts/affected.mts scripts/affected.test.mts`: no errors.

- [ ] **Step 5: Commit**

```bash
git add scripts/affected.mts scripts/affected.test.mts
git commit -m "fix(verify): run the harness contract guard at turn end, not on edits"
```

### Task 2: Rule and README

**Files:**
- Modify: `.agents/hooked-rules/repo-harness-event-contract.md` (body only)
- Modify: `contracts/harness-events/README.md` ("Changing the contract")

**Interfaces:**
- Consumes: Task 1's behaviour (where the check runs).
- Produces: none.

- [ ] **Step 1: Add the conductor-run paragraph to the rule**

After the paragraph with the `acknowledge` command, add a paragraph that says, in the rule's voice:
in a conductor run (the run mark `<git dir>/agent-harness/conductor-run.json` exists) nobody is there to
tell; write what the change may break under "Decided without you" in the change's `brainstorm.md`, which
reaches the pull request body (and in the PR body itself when the pull request already exists), and pass
the same text as `--note`. Acknowledge when a full verify run (turn end or a ticked task) blocks on the
guard, not after each edit; acknowledge again only if the contract changes after that, and then replace
the earlier "Decided without you" entry so one current entry matches the latest `--note`. A change that needs a raised `eventVersion` is not backward
compatible: stop by `openspec/decision-policy.md`.

- [ ] **Step 2: Replace the rule's last line**

Replace "`check` runs in `pnpm run check`, in PR CI and in the verify command, so an unacknowledged change
fails all three." with: `check` runs in the verify command at turn end and on ticked tasks (so before a
push), in `pnpm run check` and in PR CI; edits do not run it, so an unacknowledged change fails at the
next ticked task or turn end.

- [ ] **Step 3: Update the README**

In `contracts/harness-events/README.md` "Changing the contract", change "so the diff shows what the user
was told" to "so the diff shows what the user was told, or in a conductor run what the pull request
tells the owner", then add a short form: in a conductor run the note goes under "Decided without you"
and into `--note`, with the rest in `.agents/hooked-rules/repo-harness-event-contract.md`; and one
sentence on where `check` runs, as in Step 2.

- [ ] **Step 4: Check the pointers and the guard**

Run: `node .agents/harness/verify-gate/cli.mjs run`
Expected: exit 0; `node scripts/harness-contract.mts check` exits 0 with no output and no new
acknowledgement.

- [ ] **Step 5: Commit**

```bash
git add .agents/hooked-rules/repo-harness-event-contract.md contracts/harness-events/README.md
git commit -m "docs(harness-contract): give acknowledge an unattended path in conductor runs"
```

### Task 3: Checks

- [ ] **Step 1:** Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`.
  Expected: all exit 0; `node scripts/harness-contract.mts check` inside `pnpm run check` prints nothing.
