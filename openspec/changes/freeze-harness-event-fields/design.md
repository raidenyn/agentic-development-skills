## Context

The RFC [Report harness versions and verify runs to the agent telemetry receiver](../../design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md) left two contracts provisional: the Harness event (frozen "by a decision record after Verify runs, when the decider has seen the metrics in the report") and the Verify phase report ("provisional until this repository's verify command has used it for one week"). Task #108 writes that decision record and gathers its evidence. It changes no code.

Current state (2026-12-03):

- Producer: this repository, PR #124, merged 2026-12-03 01:55 UTC. Shapes are stated in `openspec/specs/verify-run-events/spec.md` and `openspec/specs/agent-hook-runtime/spec.md` (Harness versions record content).
- Receiver: agent-stats, from raidenyn/server-config#16, pushed to server-config `main` (`80ad12e..511025a`); its report is the issue comment. Source on the dev server: `/home/dev/.config/agent-stats`, store `/var/lib/agent-stats/usage.db`, CLI `agent-stats`.
- agent-stats already holds verify runs from this repository on both hosts, all from 2026-12-03.
- The owner decided on 2026-12-03 to plan and implement on the existing data (brainstorm, Questions to the owner). That is permission to start, not a change to the one-week condition.

Stakeholders: the repository owner (raidenyn), decider of the RFC; the Guidance milestone, which documents the frozen names.

## Goals / Non-Goals

**Goals:**

- One decision record, `openspec/design/archive/2026-11-velocity-quality-metrics/adr-freeze-harness-event-fields.md`, holding everything criterion 3 of the task lists.
- Evidence in the pull request for criteria 1 and 2: both report outputs, the contract tests mapped to the wire shape and run on both `main` branches, the counts-only store query.
- The decider's acceptance recorded with its date.

**Non-Goals:**

- Any change to the tools, agent-stats, the RFC, the existing specs' requirements, guidance or onboarding text.
- Renaming, removing or redefining a field: that stops the task and becomes a follow-up RFC.
- Declaring the Verify phase report stable (D4).

## Decisions

### D1. One record at the task's path, in the example ADR's layout

Copy the layout of `openspec/design/archive/2026-11-unattended-task-runs/adr-keep-run-state-on-the-board.md`: a header table (Status, Date, Decider, Refines), Context, Decision, Options considered, Consequences. Refines: [Harness event](rfc-…#harness-event) and [Verify phase report](rfc-…#verify-phase-report). The Decision section holds three field tables: common attributes and resource, `harness.versions`, `harness.verify_run`. Columns: Field, Values, Encoding (`stringValue` / `intValue`), Serves metric (a row of the RFC's Metrics table), Seen in real data (count and window, "not observed in retained rows in <window>", or "not observable in the store"). An envelope checklist precedes the tables, read from `src/shared/lib/telemetry.mts` and confirmed by `src/shared/lib/telemetry.test.mts` (scope, body, timestamp encoding, batching) and the raw-body integration test; constants: scope name `agent-harness`, body equal to the event name: `resourceLogs[].resource.attributes` (`service.name`), `scopeLogs[].scope.name`, `logRecords[].body.stringValue`, `timeUnixNano` as a decimal JSON string, attributes as `stringValue` or `intValue`. It states the two timestamp meanings: a `harness.verify_run` carries the trigger time with `time_source`; a `harness.versions` record carries its send time, which the store does not retain. It states that one POST to `<endpoint>/v1/logs` may carry several log records (the shipped batching), each record being one event; "one log record" in the contract means one record per event, not one per request. This clarifies shipped behavior and changes no shape (decision policy: additive, decide and list).

The checklist and field tables distinguish the producer's decimal-string `intValue` from the receiver's tolerance of JSON integer `intValue` for verify-run numeric fields.

Then the statements criterion 3 lists, each as its own short paragraph: frozen names, additive only, changed meaning raises `event.version`; the `harness.versions` acceptance rule; how blocked turn ends are counted and the decider's answer; the Verify phase report's status; acceptance with date.

Alternative: two records (one per contract). Rejected: the task names one file.

### D2. Evidence from tests before evidence from data

First confirm the wire shape is covered (criterion 2), using the field-to-test map in `brainstorm.md` (Evidence) as a starting map: read each test, cite the exact assertion per field and value, split into producer serialization, receiver parsing and receiver placement. Run producer tests (`pnpm run test:unit`, `pnpm run test:integration`) on this repository's `main` and the receiver tests (`python3 -m unittest discover -s tests`) on a checkout, under the evidence bundle's `work/`, of server-config's pinned `origin/main`, directory `dev/.config/agent-stats/`, not the installed copy; both tested shas are recorded with the results. Every cited test must pass (no failure, no skip) on its pinned revision; a failure or skip is a blocker reported to the owner like a missing assertion. Each citation names its level: record construction, wire serialization, receiver parsing, host delivery.

The suspected gap is checked first. Read during planning: the producer proves the kinds at construction (`tests/integrations/verify-gate/run.test.mts`: `signal`, `spawn-error`) and copies `exitKind` into the record as a string; no named producer wire test serializes `signal` or `spawn-error`; the receiver's `agent_stats/verify.py` lists all five kinds in `EXIT_KINDS`, but no receiver test parses `signal` or `spawn-error` (only `exit` and the refused `crash`); `aborted` is constructed but, per `verify-run-events` (Aborted run), never sent. If the implement phase confirms this on both `main` revisions, the task stops before the decider is asked: the task forbids adding code here, and its rule says stop and report. The stop message to the owner gives the full assertion matrix (every fixed-set value of every field × construction, serialization, parsing, placement, delivery), each cell marked covered (with the assertion), missing, or N/A where that level does not depend on the value (e.g. `aborted` serialization is N/A because it is never sent), including receiver parsing of `time_source` = `receipt-late`, and for `aborted` construction and non-delivery checked separately; it proposes the follow-ups (receiver tests in server-config, producer wire assertions here), each as its own task.

Why first: the freeze is only safe if both sides agree on every value; data cannot show values that never occurred.

### D3. Store query by the recipe in `brainstorm.md`

All evidence reads one private snapshot: `sqlite3` backup of `/var/lib/agent-stats/usage.db` (opened `mode=ro`) into the evidence bundle (`evidence-108`, owner-only), taken once; the CLI runs (`--db <snapshot>`) and the query script both read that copy. D3 and D4 are authoritative for cutoff and stability; the brainstorm recipe defers to them. The recipe (`received_ns` cutoff, `sessions.repo` attribution with "unassigned" rows kept apart, joins by `turn_id` to `turns`, placement states, `phases` split into entries, receiver counters) is in `brainstorm.md`, Evidence. The query script lives in the evidence bundle, not the repository; its text and output (counts only) go in the pull request. No session ids or content leave the server.

Cutoff: the start of the receiver revision that contains server-config#16. Evidence: the agent-stats container's start time and image (`docker inspect`), tied to a server-config `main` revision at or after `511025a` by the image's source revision label, or by comparing the source inside the running image (`docker exec` or `docker cp` of its `agent_stats/`) with that revision. The host copy at `/home/dev/.config/agent-stats` is not proof: the Dockerfile copies source into the image. Schema 7 alone is not enough: an earlier iteration may have stored rows, and a container start may be a restart, so the cutoff is the earliest start proven to run such a revision, or, when only a later start is proven, that later start (conservative). If no start can be tied to such a revision, the cutoff is unproven: the phase report stays provisional (D4) and the counts are given without a cutoff, labeled so.

Report population: criterion 1's outputs are the literal CLI runs, `agent-stats report --repo raidenyn/agentic-development-skills --section verify --agent claude` and the same with `--agent opencode`, both using `--db <snapshot>`. Record UTC timestamps immediately before and after each run. On the same snapshot and with the same filters and window length, call `agent_stats.report_verify.select(conn, args, now)` at both timestamps. The selected lines must be identical, including duplicates, and the bracket must be shorter than the report window so a line cannot enter and leave between the checks. If either check fails, rerun the report and companion check. Publish the timestamps, the comparison result, and the count of distinct real sessions that match a `sessions` row for that host and meet the effective baseline check under Publishing report output.

D3 passes only if each host's confirmed lines cover at least one real session, and each report shows numeric verify runs per turn, first-run pass rate, and timings for at least one populated trigger bucket and at least one phase. Every populated trigger bucket must show timings; label a bucket with zero runs as "no runs" and allow `n/a` for its timing. A missing phase table does not pass. The store query must also show, for each host and this repo, a positive count of versions joined to sessions and a positive count of verify runs joined to turns by `turn_id`. For each host, report counts without a join and runs in the receiver's `unmatched` state separately from the successful joins, even when those counts are zero.

The `counters` table is keyed by name only: its values are labeled receiver-wide cumulative totals, with the snapshot time.

Alternative: rely on the `agent-stats report` output only. Rejected: the report hides unmatched and pending runs under `--repo`, and does not show field presence.

### D4. Phase report stays provisional in this change

The RFC makes the Verify phase report stable after "this repository's verify command has used it for one week". The store cannot prove that per run: a `harness.verify_run` row keeps no command, checkout or revision, the receiver's `branch` line keeps only the branch known at turn finalization with no revision, and `session_branch` keeps only a session's latest branch. On 2026-12-03 the retained rows also span less than one day. So this change keeps the phase report provisional. If the D3 cutoff is proved, record the receipt-time and trigger-time spans of the repo-attributed rows with `phases` (`time_source` `host` or `receipt`) after that cutoff. Otherwise, state that the post-deploy spans are unprovable and label any spans without the cutoff as retained-store context. The task's stability criterion is marked "not done" with this reason, and a follow-up task (key `velocity-quality-metrics/verify-runs/<next>`, blocked by #108, blocking what #108 blocks) holds the stability statement and must define provenance evidence the store can supply. Not asked: the RFC sets the condition and this change cannot meet it.

### D5. One question to the owner, with three parts

Only after D2 and all of D3's evidence checks pass for both hosts, ask in the task thread by `task-run`'s Ask the owner, showing the exact contents of the bundle's `proposed-record.md` and attaching both report outputs, the session and join counts, and the never-seen and not-observable fields:

1. Accept the freeze of the field names as listed in the bundle's `proposed-record.md`? (A rename or removal request stops the task; follow-up RFC.)
2. Where was it previously agreed to exclude `edit` from the RFC's first-run pass rate and use the first `task` or `turn-end` run of an instrumented turn? Cite the agreement (for example, milestone plan issue #102 or the server-config `report-verify-runs` design), or confirm that none exists.
3. Keep the blocked-turn-end meaning: `block_n` counts a charged block, and a later refund of the charge is not told apart?

The record's Status becomes Accepted, dated the day of the answer, only when the owner accepts 1 and 3 and the record cites a prior agreement that establishes the exclusion in 2. A "no" to 1, or to 3 when it needs a field or meaning change, stops the task (follow-up RFC). Without that citation, including when the owner confirms the exclusion without a source or approves it as new, criterion 1 stays unmet and the record is not marked Accepted. The RFC change process applies to changing the metric, and the task's "If it does not fit" rule applies as settled in Ship: stop with no record and no pull request, with a server-config follow-up for the report proposed to the owner.

### D6. A new capability spec for the record

`specs/harness-event-freeze/spec.md` states what the record must contain and the evidence it rests on, so verify can check the record against requirements. The existing `verify-run-events` and `agent-hook-runtime` requirements stay unchanged; the freeze changes no shape.

## Risks / Trade-offs

- [Less than a week of data, no per-run provenance] → The record names the window of every count; the phase report stays provisional and a follow-up task holds it (D4).
- [Rare values never seen in real data (`block_limit`, `receipt-late`, non-`exit` kinds, `build.config`)] → Named in the record as never seen; coverage by contract tests is required (D2).
- [Contract tests miss a value] → Stop and report; no code is added here (task rule).
- [The decider asks for a rename] → Stop; follow-up RFC. Names stay provisional until then.
- [Store schema differs from the recipe] → The query reads `PRAGMA user_version` and table columns first and reports what it found; a missing column is a gap in the evidence, named in the pull request.
- [Privacy] → Counts only; the query never prints session ids, paths, branch names or content.

## Migration Plan

None: a documentation file. Rollback is a revert of the record.

## Open Questions

- The owner's answers to D5.
- Whether the `exit_kind` coverage gap is real (D2).

## Publishing report output

The report prints branch names. The raw outputs stay in the evidence bundle. The pull request carries a copy in which every branch name not present on `origin` (`git ls-remote --heads origin`) is replaced by `branch-<n>`, numbered in order of appearance; every number is unchanged. The positive join checks of D3 (versions to sessions, runs to turns) are taken within each host's selected report population. Unmatched, pending and unjoined runs cannot appear in that population, so they are counted separately per host over the repo-attributed rows (`sessions.repo`) inside the report's window, with unassigned rows reported apart; any wider count is labeled "store-wide".

First-run pass rate as the CLI computes it (`agent_stats/report_verify.py`, `headline`): it sums the signed `passed` and `failed` contributions of instrumented lines published in the window. The evidence states the denominator as printed ("x of y turns") and the window. For each turn and cohort, the effective baseline is the original summary read by the CLI, or a full contribution (`turns` = 1): a full replacement of an ignored v1 summary or the full contribution to `instrumented` when the turn moves from `older` or `unknown`. A removal from the old cohort is a delta and needs that cohort's own baseline. Count selected deltas whose preceding baseline for that turn and cohort is outside the selected lines. If the count is nonzero, repeat the pair of report runs with a larger `--days`; if it remains nonzero, criterion 1's evidence is unmet. Count a real session only if it has an instrumented turn with its effective `instrumented` baseline in the selected lines and a full (`task` or `turn-end`) run joined by `turn_id`. Each host must have at least one such session.

## Ship

The record ships only when Accepted under D5: the owner accepts the freeze and the charged-block meaning, and the record cites a prior agreement to exclude `edit`. Otherwise, the task stops, the branch keeps only the planning files, and the owner is told (task rule "If it does not fit"). An Accepted record whose Verify phase report stays provisional is a coherent partial deliverable: its stability criterion is "not done" and a follow-up task holds it (created before the pull request).

The pull request is opened by the schema's finalize step, after apply and verify, ready for review, with criterion 3 marked "awaiting the decider's approval". Finalize's ship step is split in two: (a) open the pull request and mark it ready, then pause; (b) after the pause and before finalize step 10's auto-merge command, read the current head SHA with `gh pr view <n> --json headRefOid` and fetch all review pages with `gh api --paginate repos/{owner}/{repo}/pulls/<n>/reviews`. Take the latest review by the decider (raidenyn) in the API's chronological order, ignoring `PENDING` and `COMMENTED` reviews. Proceed only if it is `APPROVED` and its `commit_id` matches the head SHA. Update criterion 3 in the pull request body and pass that same SHA to `gh pr merge` with `--match-head-commit`. Any push after the approval needs a new approval and a new check.

The pause uses `task-run`'s Ask the owner: the question asks the owner to approve the pull request. At that point the change folder is already archived, so the question and the answer are recorded only in the issue comments (Ask step 2, Answer step 1) and the run mark; the brainstorm entry (Ask step 6, Answer step 5) is skipped, because writing to the archived folder would change the head the decider approved. The pull request body names this. `task-run` records `pr-armed` after (b) and ends the turn.

The pull request reports each acceptance criterion with its evidence (both report copies, the assertion matrix with test citations, pinned shas and pass counts, the store counts, the cutoff and spans), the contracts and areas changed, differences from the task (the owner's start decision, producer tests named from the archived change, the receiver's report in the issue comment), size against the estimate, effects on later tasks (Guidance), the follow-up task under "Work discovered" when there is one, and `Closes raidenyn/agentic-development-skills#108`.

## Evidence bundle

Before asking the owner (D5), the implement phase saves a private evidence bundle at `$(git rev-parse --git-dir)/agent-harness/evidence-108/` (inside the git directory: never committed, kept across sessions of this worktree): `README.md` with the snapshot's file name, size, sha256 and UTC time, the pinned shas of 1.1 and 2.2, the cutoff, and the spans; `proposed-record.md`, the envelope checklist and the three field tables exactly as they will appear in the record, which the question shows the decider and the record then copies unchanged; the assertion matrix; the raw and publishable report outputs; the query script and its output; the companion-check output. The question names this path. After the answer, the thread resumes from the bundle; the pull request uses exactly its content. If the bundle is lost, the evidence is regenerated and the owner is asked again.
