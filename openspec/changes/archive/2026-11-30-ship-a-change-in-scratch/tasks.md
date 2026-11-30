## 1. Prepare the scratch repository

- [x] 1.1 Create `raidenyn-shadow/superspec-ship-proof` (public) with the task-list CLI: `package.json` using `picocolors`, `src/format.js`, `bin/tasks.js`, `test/format.test.js`, `CHANGELOG.md` with an empty `## Unreleased`, `.gitignore`, `README.md`.
- [x] 1.2 Add `.github/workflows/ci.yml` (job `test`: `npm ci`, `npm test`, PR-only `node scripts/check-changelog.mjs`) and `scripts/check-changelog.mjs`; push `main`.
- [x] 1.3 Configure the repository: auto-merge and squash enabled, one required check (`test`) on `main`, `raidenyn` invited with write access.
- [x] 1.4 Install the agent harness in the scratch repository: hook runtime, verify gate with command `["npm","test"]`, hooked rules; commit.
- [x] 1.5 Run `superspec-setup` onboard from this repository's `main` checkout; confirm the schema, the install stamp, `schema: superspec`, the policy, the reminder as a hooked rule, and the commit.
- [x] 1.6 Confirm the fork commit the stamp records equals `git ls-remote https://github.com/raidenyn/superspec main`, and record the onboard commit.

## 2. Run the change in a fresh session

- [x] 2.1 Register the scratch repository as a T3 project and launch a new thread with its own worktree on `feat/banner` from `origin/main`, with the change brief and no mention of the plants.
- [x] 2.2 Record the thread id and link; when the run asks the planted dependency question, have the owner answer in the thread and record the excerpt.
- [x] 2.3 Record that no write-access comment landed while the PR was a draft: the windows were 45 seconds and 2m54s, and the owner's review cadence is days. Finding F4 and its follow-up carry this; the criterion is marked not met rather than dropped.
- [x] 2.4 Follow finalize until auto-merge merges the PR; record the PR URL, merge commit, check history and timeline.

## 3. Record the run

- [x] 3.1 Write `run/record.md` with the run's links, the path it took, the brief, the findings and their sorting.
- [x] 3.2 Write `run/transcript.md` (thread excerpts with sources), `run/checks.md`, `run/timeline.md` and `run/files-at-merge.md`.
- [x] 3.3 Walk every acceptance criterion of issue #88 against the record; mark any unmet one "not done" with the excerpt that shows why.

## 4. Fix what the run shows

- [x] 4.1 Read the run end to end and list every finding against `superspec-setup`, the schema and the harness.
- [x] 4.2 Fix the `superspec-setup` findings: the policy template's row precedence and dependency wording, and the reminder's "read the policy" text and `openspec instructions` trigger; the integration test pins both.
- [x] 4.3 Put every fork finding in the PR report as a proposed task for `raidenyn/superspec`; change nothing in the fork.

## 5. Verify and ship

- [x] 5.1 Run `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` and `openspec validate --all`; all pass.
- [x] 5.2 Update the `superspec-onboarding` delta if a fix changed behavior; write `apply.md` and `verify.md`.
- [x] 5.3 Archive the change, write the finalize receipt and open the Conventional Commits PR with the required reports.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
