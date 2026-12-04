## 1. Wire coverage (design D2)

- [x] 1.1 Pin the revisions for the tests: this repository's `origin/main` sha and server-config's current `origin/main` sha, independently of the deployed image; check out server-config at that sha into the evidence bundle's `work/` (blobless `gh repo clone raidenyn/server-config -- --filter=blob:none`, full history for the ancestry check); the receiver lives at `dev/.config/agent-stats/` from the server-config root
- [x] 1.2 Run the producer contract tests in a `git worktree` under the evidence bundle's `work/` at the pinned `origin/main` sha (`pnpm install --frozen-lockfile`, `pnpm run test:unit`, `pnpm run test:integration`; record the tested HEAD), and the receiver tests with `python3 -m unittest discover -s tests` run from `<checkout>/dev/.config/agent-stats/`; record pass counts; any failure or skip of a cited test is a blocker (1.4)
- [x] 1.3 Build the assertion matrix from the starting map in `brainstorm.md` (Evidence): every field and fixed-set value × construction, serialization, receiver parsing, placement, delivery, each cell covered (test and assertion), missing, or N/A by D2; check the suspected `exit_kind` `signal`/`spawn-error`, `aborted` and `receipt-late` parsing cells first
- [x] 1.4 If any required cell is missing, or a cited test fails or is skipped: stop, tell the owner in the task thread with the matrix and the proposed follow-ups (receiver tests in server-config, producer wire assertions here), and do not go on to 2

## 2. Store and report evidence (design D3, D4, Publishing report output)

- [ ] 2.1 Take one private snapshot of `/var/lib/agent-stats/usage.db` into the evidence bundle (sqlite backup from a `mode=ro` connection); read `PRAGMA user_version` and the columns of the tables the recipe uses
- [ ] 2.2 Establish the deploy cutoff from `docker inspect` and the running image's source revision (D3), separately from the test revisions of 1.1; record it, or record it as unproven. Record the revision of the CLI used for the reports and the companion check (`/home/dev/.config/agent-stats`, compared with server-config history)
- [ ] 2.3 Run both `agent-stats report --repo raidenyn/agentic-development-skills --section verify --agent claude|opencode --db <snapshot>` with bracketing UTC timestamps, and the companion `report_verify.select` check on the same snapshot (identical lines, effective baseline per turn and cohort, real sessions with a joined instrumented full-run turn)
- [ ] 2.4 Run the counts-only store queries of the recipe (versions and runs per host, joins, placement states, unmatched and unassigned counts, field and value presence, `phases` entries and `cached` parts, receiver-wide counters with snapshot time); keep the script and raw output in the evidence bundle
- [ ] 2.5 If the deploy cutoff is proved, compute and record the receipt-time and trigger-time spans of the repo-attributed runs with phases after it. Otherwise, say the post-deploy spans are unprovable and label any unfiltered spans as retained-store context (design D4: the phase report stays provisional)
- [ ] 2.6 Check each host's output against D3's pass conditions (numeric runs per turn and first-run rate, timings for a trigger and a phase, positive joins); if one fails, criterion 1 is unmet and the task's "If it does not fit" applies
- [ ] 2.7 Prepare the publishable copies: branch names not on `origin` replaced by `branch-<n>`; no session ids, paths or content
- [ ] 2.8 Write `proposed-record.md` (envelope checklist and the three field tables exactly as the record will hold them) and save the evidence bundle at `$(git rev-parse --git-dir)/agent-harness/evidence-108/` (design, Evidence bundle)

## 3. Decider (design D5)

- [ ] 3.1 Look for the citation of the prior agreement that the first-run pass rate excludes `edit` (milestone plan #102, server-config `report-verify-runs` design); note what was found
- [ ] 3.2 Ask the owner by `task-run`'s Ask the owner, naming the evidence bundle as `<git dir>/agent-harness/evidence-108` with its manifest sha256 (never an absolute path in the issue) and showing the exact contents of `proposed-record.md` (the checklist and all three tables), with both report copies, the session and join counts, the not-observed and not-observable fields, and the D5 questions (freeze; prior agreement to exclude `edit`, with the citation or its absence; charged-block meaning); end the turn and wait
- [ ] 3.3 On the answer, follow `task-run`'s Answer steps and resume from the evidence bundle (regenerate and ask again if it is lost); if the owner does not accept the freeze or the charged-block meaning, or there is no cited prior agreement to exclude `edit`, stop with no record and no pull request (design, Ship), and tell the owner

## 4. Decision record (design D1)

- [ ] 4.1 Write `openspec/design/archive/2026-11-velocity-quality-metrics/adr-freeze-harness-event-fields.md` in the example ADR's layout: header table (Status, Date, Decider, Refines), Context with the evidence windows, the envelope checklist and three field tables copied unchanged from the bundle's `proposed-record.md`, the freeze statement, the versions acceptance rule, blocked turn ends with the decider's answer, the provisional phase report with the span evidence from 2.5 and the reason, the residual provenance risk, Options considered, Consequences
- [ ] 4.2 Set Status Accepted with the answer's date only after the owner accepts the freeze and the charged-block meaning and the record cites the prior agreement to exclude `edit` (design D5); otherwise the task has already stopped at 3.3
- [ ] 4.3 Confirm the RFC file is unchanged (`git diff --exit-code origin/main -- openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md`)

## 5. Follow-up and checks

- [ ] 5.1 Create the follow-up task for the Verify phase report's stability by `task-run`'s rule Work that does not fit, before the pull request
- [ ] 5.2 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`; record the results

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
