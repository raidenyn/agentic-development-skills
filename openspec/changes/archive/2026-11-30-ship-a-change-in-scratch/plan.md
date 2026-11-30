# Ship a change in a scratch repository — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove on a fresh onboarded scratch repository that one change reaches a merged PR with exactly one owner question, and commit the record plus the `superspec-setup` fixes it shows.

**Architecture:** A public scratch repository (`raidenyn-shadow/superspec-ship-proof`) gets a tiny Node task-list CLI, one GitHub Actions check, the agent harness and a `superspec-setup` onboard. A separate fresh T3 thread runs one banner change from the brief to auto-merge. This change then commits the run's evidence and fixes only what the run proves.

**Tech Stack:** Node 24+ ESM, `node --test`, `picocolors`, GitHub Actions, `gh`, OpenSpec 2.2.0 with schema `superspec` v6, the agent harness (hook runtime, verify gate, hooked rules).

**Spec:** `openspec/changes/ship-a-change-in-scratch/specs/superspec-ship-proof/spec.md`

## Global Constraints

- The run's account is `raidenyn-shadow`; the owner is `raidenyn`. Only a comment by a write-access account counts as an instruction, and a comment the run posted itself never does.
- The scratch repository is public, kept as evidence, and never migrated.
- No fix in `raidenyn/superspec`: report it as a proposed task.
- No shipped tool, dependency or machine-wide config change in this repository.
- Every commit and the PR title use Conventional Commits; the checks are `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` and `openspec validate --all`.
- The run under test is a **new T3 thread** in its own worktree on `feat/banner` from `origin/main`; it is told only the change brief.
- The owner posts the draft comment and answers the ask; the run is not told about either plant.

## Review Focus

- A reader must be able to check each acceptance criterion from the committed record alone; every claim links or names its source.
- The record must not present a run that skipped a criterion as passing; unmet criteria say "not done" with the excerpt.
- The planted ask must be the only owner question; archive's three confirmations must not reach the owner.
- The first-push failure must be visible in the check history with its fixing commit, not just asserted.
- Any `superspec-setup` fix must keep both the skill text and the integration test coherent, and must not restate a schema or policy rule.

---

### Task 1: Scratch repository with one check

**Files:**
- Create: `/home/dev/repos/superspec-ship-proof/` (new git repo): `package.json`, `package-lock.json`, `src/format.js`, `bin/tasks.js`, `test/format.test.js`, `CHANGELOG.md`, `.gitignore`, `README.md`, `scripts/check-changelog.mjs`, `.github/workflows/ci.yml`.
- Remote: `raidenyn-shadow/superspec-ship-proof`, public.

**Interfaces:**
- Produces: `formatTask({ title, status })` from `src/format.js`; `node bin/tasks.js` printing the task list; the `test` CI job; `node scripts/check-changelog.mjs` exit 0/1.

- [ ] **Step 1: Create the repository and the initial project**

Run `gh repo create raidenyn-shadow/superspec-ship-proof --public --description "Scratch proof for the Superspec v6 ship flow"`, clone it to `/home/dev/repos/superspec-ship-proof`, and write the files. `package.json` uses `"type": "module"`, `"scripts": {"test": "node --test"}`, and `"dependencies": {"picocolors": "^1.1.1"}`. `src/format.js` exports `formatTask(task)` returning `${pc.dim(task.status)} ${task.title}` with `done` in green and `open` in yellow. `test/format.test.js` tests both statuses with a task whose title is `write the proof`. `CHANGELOG.md` has `# Changelog`, `## Unreleased` and nothing under it. `README.md` names the CLI and `npm test`.
- [ ] **Step 2: Add the CI workflow and the changelog check**

`.github/workflows/ci.yml` runs on `push` to `main` and on `pull_request` to `main`; job `test` on `ubuntu-latest` with `actions/checkout` and `actions/setup-node@v4` (Node 24), then `npm ci`, `npm test`, and `node scripts/check-changelog.mjs` only when `github.event_name == 'pull_request'`. `scripts/check-changelog.mjs` runs `git diff --quiet origin/${BASE}...HEAD -- CHANGELOG.md`; on a zero exit it prints `CHANGELOG.md: add a line under ## Unreleased for this change.` and exits 1, otherwise 0. `BASE` is `github.base_ref` or `main`.
- [ ] **Step 3: Prove it locally**

Run `npm install && npm test` (passes) and `npm run test` again. Run `git commit -m "feat: add the task list CLI"` and `git push -u origin main`.
- [ ] **Step 4: Configure the repository**

Run `gh repo edit --enable-auto-merge --enable-squash-merge --delete-branch-on-merge=false`, invite the owner (`gh api -X PUT repos/raidenyn-shadow/superspec-ship-proof/collaborators/raidenyn -f permission=push`), and add a ruleset for `main` requiring the `test` status check with no required approvals. Then `gh api repos/raidenyn-shadow/superspec-ship-proof/branches/main --jq '.protection.required_status_checks.contexts'` and `gh api repos/.../rules/branches/main` both show the check.

**Expected:** main is green, the check is required, auto-merge is allowed, `raidenyn` has a pending or accepted invite.

### Task 2: Harness and onboard

**Files:**
- Modify in the scratch repo: `.agents/harness/`, `.agents/harness.json`, `.agents/hooked-rules/`, `opencode.json`, `.claude/settings.json`, `AGENTS.md`.

- [ ] **Step 1: Install the harness**

From this repository run each tool's `cli.mjs install --repo /home/dev/repos/superspec-ship-proof`: hook runtime, then verify gate, then hooked rules. Set `verify-gate.command` to `["npm","test"]` and `base` to `origin/main` in `.agents/harness.json`, then run each tool's `check`.
- [ ] **Step 2: Onboard with the skill from main**

Run the onboard steps of `/home/dev/repos/agentic-development-skills/skills/superspec-setup/SKILL.md` in the scratch repo. Expect: the schema plus `.superspec-source.yaml`, `schema: superspec`, `openspec/decision-policy.md`, `.agents/hooked-rules/superspec-reminder.md`, the stop in `.agents/harness.json`, the `AGENTS.md` pointer block, and `pointers --check` exit 0.
- [ ] **Step 3: Prove the onboard**

Run `openspec schema validate superspec`, `openspec schemas`, `openspec validate --all`, `node .agents/harness/hooked-rules/cli.mjs check`, `pointers --check`, and `git status --short` (clean after the onboard commit). Record the onboard commit and that the stamp equals `git ls-remote https://github.com/raidenyn/superspec main`.

### Task 3: The fresh run

- [ ] **Step 1: Register the project and launch the thread**

Register `/home/dev/repos/superspec-ship-proof` as a T3 project, then launch a thread with `workspaceStrategy: { type: "worktree", branch: "feat/banner", baseRef: "origin/main", startFromOrigin: true }` and the brief: implement `banner` (a truecolor gradient title above the task list), use a maintained library rather than hand-rolled ANSI, keep `formatTask`, add tests, the design is approved, start with `openspec` on the `superspec` schema and ship it. The brief names no dependency, no check and no owner action.
- [ ] **Step 2: The planted ask**

When the thread asks about the dependency, put the thread link in front of the owner, let the owner answer, and capture the excerpt. Do not send the run any hint about the plants.
- [ ] **Step 3: The draft comment**

When the draft PR exists, ask the owner to post one write-access comment on it while it is a draft, then follow the run until the comment is addressed and the PR is ready.
- [ ] **Step 4: To merge**

Follow `gh pr view`/`gh pr checks` until the PR merges; record the merge commit, the check history and the timeline.

### Task 4: Record and findings

- [ ] **Step 1: Write `run/record.md`, `run/transcript.md`, `run/checks.md`, `run/timeline.md`, `run/files-at-merge.md`**

Each excerpt names its source. Each acceptance criterion of #88 gets one line: done, with a link, or not done, with the excerpt.
- [ ] **Step 2: List the findings and sort them**

For each: step, evidence, fix here, fork proposal, or no action. Write the fork proposals into the PR report only.

### Task 5: Setup fixes, verify and ship

- [ ] **Step 1: Fix `superspec-setup` where the run proved it wrong, with tests**

Extend `tests/integrations/superspec-setup/reminder.test.mts` or add a test next to it. Every fix has a finding in `run/record.md`.
- [ ] **Step 2: Update the `superspec-onboarding` delta if a fix changed behavior**

Write `specs/superspec-onboarding/spec.md` with MODIFIED requirements using the existing headers, or drop the capability from the proposal when no behavior changed.
- [ ] **Step 3: Run the checks**

`node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`, `openspec validate --all`; all pass.
- [ ] **Step 4: Receipt, verify, archive, PR**

Write `apply.md` and `verify.md`, archive with `openspec-archive-change`, write `finalize.md`, commit, push and open the Conventional Commits PR with the criterion table, contracts, differences, effects and proposed tasks.
