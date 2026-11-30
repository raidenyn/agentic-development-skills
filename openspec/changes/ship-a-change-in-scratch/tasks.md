## 1. Prepare the scratch repository

- [ ] 1.1 Create `raidenyn-shadow/superspec-ship-proof` (public) with the task-list CLI: `package.json` using `picocolors`, `src/format.js`, `bin/tasks.js`, `test/format.test.js`, `CHANGELOG.md` with an empty `## Unreleased`, `.gitignore`, `README.md`.
- [ ] 1.2 Add `.github/workflows/ci.yml` (job `test`: `npm ci`, `npm test`, PR-only `node scripts/check-changelog.mjs`) and `scripts/check-changelog.mjs`; push `main`.
- [ ] 1.3 Configure the repository: auto-merge and squash enabled, one required check (`test`) on `main`, `raidenyn` invited with write access.
- [ ] 1.4 Install the agent harness in the scratch repository: hook runtime, verify gate with command `["npm","test"]`, hooked rules; commit.
- [ ] 1.5 Run `superspec-setup` onboard from this repository's `main` checkout; confirm the schema, the install stamp, `schema: superspec`, the policy, the reminder as a hooked rule, and the commit.
- [ ] 1.6 Confirm the fork commit the stamp records equals `git ls-remote https://github.com/raidenyn/superspec main`, and record the onboard commit.

## 2. Run the change in a fresh session

- [ ] 2.1 Register the scratch repository as a T3 project and launch a new thread with its own worktree on `feat/banner` from `origin/main`, with the change brief and no mention of the plants.
- [ ] 2.2 Record the thread id and link; when the run asks the planted dependency question, have the owner answer in the thread and record the excerpt.
- [ ] 2.3 When the draft PR exists, have the owner post one write-access comment; follow the run until it addresses the comment before `gh pr ready`.
- [ ] 2.4 Follow finalize until auto-merge merges the PR; record the PR URL, merge commit, check history and timeline.

## 3. Record the run

- [ ] 3.1 Write `run/record.md` with the run's links, the path it took, the brief, the findings and their sorting.
- [ ] 3.2 Write `run/transcript.md` (thread excerpts with sources), `run/checks.md`, `run/timeline.md` and `run/files-at-merge.md`.
- [ ] 3.3 Walk every acceptance criterion of issue #88 against the record; mark any unmet one "not done" with the excerpt that shows why.

## 4. Fix what the run shows

- [ ] 4.1 Read the run end to end and list every finding against `superspec-setup`, the schema and the harness.
- [ ] 4.2 Fix the `superspec-setup` findings, extending `tests/integrations/superspec-setup/` or recording why a fix needs the manual run.
- [ ] 4.3 Put every fork finding in the PR report as a proposed task for `raidenyn/superspec`; change nothing in the fork.

## 5. Verify and ship

- [ ] 5.1 Run `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` and `openspec validate --all`; all pass.
- [ ] 5.2 Update the `superspec-onboarding` delta if a fix changed behavior; write `apply.md` and `verify.md`.
- [ ] 5.3 Archive the change, write the finalize receipt and open the Conventional Commits PR with the required reports.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
