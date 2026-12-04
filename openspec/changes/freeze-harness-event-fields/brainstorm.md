## Design Summary

Input: task #108, `velocity-quality-metrics/verify-runs/2`, "Freeze the harness event field names". The task file is the design approval (conductor run); this file records what it leaves open and how it was settled.

The change writes one decision record, `openspec/design/archive/2026-11-velocity-quality-metrics/adr-freeze-harness-event-fields.md`, beside the RFC, in the layout of `openspec/design/archive/2026-11-unattended-task-runs/adr-keep-run-state-on-the-board.md`. It adds no code and does not edit the RFC.

The record:

- lists every field of `harness.versions` and `harness.verify_run` (common attributes, resource, value variants `stringValue`/`intValue`, `timeUnixNano` and `time_source`) with its values and the metric of the RFC's Metrics table it serves;
- states that the names are frozen, that the contract stays additive only, and that a changed meaning raises `event.version`;
- names every field not observed in retained rows (expected candidates: `block_limit`, `time_source` = `receipt-late`, `exit_kind` other than `exit`, `build.config`);
- states the `harness.versions` acceptance rule: at least one valid `harness.tools`, `harness.skills` or `harness.config`; a record whose only valid field is `build.config` is refused;
- states how blocked turn ends are counted (a charged block; a later refund of the charge is not told apart) and whether the decider keeps that meaning;
- states the Verify phase report still provisional, with the spans of its use as information (`design.md` D4: the store cannot prove per-run provenance);
- records the decider's acceptance with its date.

Evidence goes in the pull request: the two `agent-stats report --repo raidenyn/agentic-development-skills --section verify` outputs (`--agent claude`, `--agent opencode`) run on the dev server; the named producer and receiver contract tests and their result on `main`; a privacy-safe query over agent-stats' store showing accepted records of both hosts, their join to sessions and turns, and the count of unmatched runs.

Facts filled in during reconcile (2026-12-03):

- Producer: PR #124 (`feat(verify-gate): send verify run events with phases`, merged 2026-12-03 01:55 UTC). Its body was replaced by another change's orientation and names no contract tests; the archived change `openspec/changes/archive/2026-12-02-send-verify-run-events/tasks.md` (4.3, 6.4) names them: `src/shared/lib/telemetry.test.mts`, `src/verify-gate/lib/phases.test.mts`, `src/verify-gate/lib/report.test.mts`, `src/hook-runtime/lib/versions.test.mts`, `tests/integrations/verify-gate/telemetry.test.mts` (raw request body: OTLP envelope and value variants of both events), `tests/integrations/hook-runtime/telemetry.test.mts`, `tests/integrations/scripts/verify.test.mts`.
- Receiver: raidenyn/server-config#16 has no pull request; the work was pushed to `main` (`80ad12e..511025a`, archived in `823cf4d`) and its report is the issue comment. It names `tests/test_verify.py` (placement fixtures, `test_valid_record_string_and_number_int`, `test_refusals`).
- agent-stats on the dev server already holds verify runs from this repository on both hosts (2026-12-03, last 28 days): Claude Code 24 instrumented turns, 28 runs, 0 unmatched; OpenCode 9 instrumented turns, 7 runs, 0 unmatched. Both show phases.

## Evidence

**Field-to-test map** (starting map, not proof: the implement phase reads each named test and cites the exact assertion per field and per value, split into producer serialization, receiver parsing and receiver placement. A test that only places prebuilt rows (for example `test_receipt_late_unmatched`, `test_queued_opencode_turn_end`) is placement evidence, not parsing evidence. Every value of a fixed set must have a serialization and a parsing assertion, except where `design.md` D2 marks a cell N/A (for `aborted`, producer serialization is N/A because it is never sent; construction and non-delivery are checked instead; receiver parsing of `aborted` still needs an assertion), e.g. each `exit_kind` including `signal` and `spawn-error`; `test_runs_differing_in_any_contract_field_are_distinct` does not cover those two. A part with no covering assertion on `main` is a gap: stop and report it, as the task says):

| Part of the wire shape | Producer (this repo) | Receiver (agent-stats, `/home/dev/.config/agent-stats/tests/`) |
|---|---|---|
| OTLP envelope, resource `service.name`, `event.name`, `event.version` | `tests/integrations/verify-gate/telemetry.test.mts` (raw request body of both events); `src/shared/lib/telemetry.test.mts` | `test_harness.py::test_accepts_as_sent`; `test_verify.py::test_valid_record_string_and_number_int`, `test_refusals` |
| Common identity: `session.id`, `agent.id` (`main` / subagent id), `agent.host` | same producer tests; `src/verify-gate/lib/report.test.mts` | `test_harness.py::test_accepts_as_sent`, `test_opencode_host`; `test_verify.py::test_subagent_id_not_kept` |
| `stringValue` and producer decimal-string `intValue` | `src/shared/lib/telemetry.test.mts` (`logRecords` writes numbers as decimal-string `intValue`) | `test_verify.py::test_valid_record_string_and_number_int` (decimal-string case); `test_harness.py::test_wrong_type_drops_only_its_field` |
| Receiver tolerance: JSON integer `intValue` for verify-run numeric fields | N/A | `test_verify.py::test_valid_record_string_and_number_int` (JSON integer case) |
| `harness.versions` fields and acceptance rule (one valid of tools/skills/config; `build.config` alone refused) | `src/hook-runtime/lib/versions.test.mts`; `tests/integrations/hook-runtime/telemetry.test.mts` | `test_harness.py::test_nothing_valid_stores_nothing` (includes the `build.config`-only refusal), `test_rejected_records`, `test_wrong_type_drops_only_its_field` |
| `harness.verify_run` trigger, status, exit_kind, duration_ms | `src/verify-gate/lib/report.test.mts`; `tests/integrations/verify-gate/telemetry.test.mts` | `test_verify.py::test_valid_record_string_and_number_int`, `test_refusals`, `test_runs_differing_in_any_contract_field_are_distinct` |
| `block_n`, `block_limit` (maxBlocks and session cap) | `src/verify-gate/lib/report.test.mts`; `tests/integrations/verify-gate/telemetry.test.mts` | `test_verify.py::test_runs_differing_in_any_contract_field_are_distinct` (positive `block_limit`), `test_refusals` |
| `phases` incl. `cached` | `src/verify-gate/lib/phases.test.mts`; `tests/integrations/verify-gate/telemetry.test.mts` (phases end to end, `cached` on the wire); `tests/integrations/scripts/verify.test.mts` | `test_verify.py::test_phases_accepted` |
| `timeUnixNano`, `time_source` incl. `receipt-late` | `tests/integrations/verify-gate/telemetry.test.mts` (host paths) | `test_verify.py::test_receipt_late_unmatched`, `test_queued_opencode_turn_end` |

**Suspected coverage gap:** The named receiver tests do not assert acceptance of `exit_kind=signal` or `spawn-error`, and the producer's run-result tests do not prove their wire encoding. Confirm coverage for both values on both repositories' `main` branches in the implement phase. If the gap is confirmed, stop and report it before asking the decider to accept the freeze.

Producer tests run with `pnpm run test:unit` and `pnpm run test:integration` on this repository's `main`; receiver tests (`python3 -m unittest discover -s tests`) on a scratchpad checkout of server-config's pinned `origin/main`, directory `dev/.config/agent-stats/`, not the installed copy; both tested shas are recorded with the results. Every cited test must pass (no failure, no skip) on its pinned revision; a failure or skip is a blocker reported to the owner like a missing assertion.

**First-run pass rate:** The report counts instrumented turns with a `task` or `turn-end` run and uses the first such run to decide pass or fail. It excludes `edit`, which the RFC's wording does not exclude. State this denominator in the evidence and require a citation to the prior agreement before using it as proof of the RFC metric (design D5).

**Store-query recipe** (read-only: `python3` `sqlite3` on `file:/var/lib/agent-stats/usage.db?mode=ro`; counts only, no session ids or content in the pull request):

- **Cutoff and stability.** Superseded by `design.md` D3 (cutoff from the running image's revision) and D4 (the phase report stays provisional; spans are information only); those are authoritative.
- **Repo attribution.** Use `sessions.repo` = `raidenyn/agentic-development-skills` for repository-wide counts of runs and versions. Rows with no matching session or a null `sessions.repo` are counted per host as "unassigned". If schema 8 or later has non-null `verify_turns.repo` values, report a separately labeled frozen turn-repo count; migrated rows can have null values.
- **Joins.** For verify runs, count with and without a matching `sessions` row and with and without a matching `turns` row by `turn_id`. Join to `verify_turns` by `turn_id` for the frozen turn-repo count. Report placement states separately. For versions, count with and without a matching `sessions` row.
- **`session_versions`:** rows per `agent` (host), repo-attributed through `sessions` and unassigned; non-null counts of `tools`, `skills`, `config`, `build_config`; first and last `received_ns`.
- **`verify_runs`:** per `agent` and `subagent`; per `state` (`placed`, `late`, `unmatched`, `pending`); per `trigger`, `status`, `exit_kind`, `time_source`; non-null `block_n` and `block_limit`; non-null `phases`. `phases` is split on `,` into entries and on `:` into parts: entries per phase name, `ok` `1`/`0` counts, entries with a fourth part, and that part's `1`/`0` counts. Report the spans D4 defines.
- **Receiver diagnostics:** the `counters` table (refused and duplicate counters, host-wide) and `verify_meta` as found; the implement phase names the counters it read.

Every count names its host, its repository (or "unassigned") and its time window. Use the first and last `received_ns` of the eligible rows for that event, host and repository before filtering by field or value. If there are no such rows, say "no eligible rows" and state the query bounds. Labels in the record: a field or value with zero repo-attributed rows in a nonempty population's window is "not observed in retained rows in <window>" (a later `harness.versions` receipt replaces the whole `session_versions` row, so an earlier value may be gone; the record states this limit); `event.version`, the value encoding, the raw subagent id, the resource attributes and the `harness.versions` wire timestamp are "not observable in the store" and are proved by the contract tests only.

## Alternatives Considered

### Alternative A: Wait for a full week of data, as the task's "Ready to start when" asks
- **Approach**: Do not start until agent-stats holds at least 7 days of post-deploy records (on or after 2026-12-10).
- **Pros**: Follows the task text; the Verify phase report gets its full week of use.
- **Cons**: Holds the Guidance milestone a week.
- **Why not chosen**: The owner decided on 2026-12-03 to plan and implement on the existing data (see Questions to the owner).

### Alternative B: Always leave the Verify phase report provisional
- **Approach**: Freeze the Harness event and keep the phase report provisional with a follow-up task even if the data proves a week of use.
- **Pros**: Does not declare a stability the RFC ties to a week of use.
- **Cons**: Splits the milestone's last task even if the stability criterion is met.
- **Why not chosen**: Superseded: the store cannot prove per-run provenance, so D4 now keeps the phase report provisional in this change (tasks review round 4); this alternative is in effect what the change does.

### Alternative C: One record per contract
- **Approach**: Two decision records, one for the Harness event, one for the Verify phase report.
- **Pros**: Each contract has its own status line.
- **Cons**: The task names one file; the two decisions share the same evidence and decider.
- **Why not chosen**: The task's Produces is one record at a fixed path.

## Agreed Approach

One decision record at the path the task names, written on the data agent-stats holds when the implement phase runs (owner's decision, 2026-12-03, to start without the full week). The record states the actual span of the evidence. The owner's answer is permission to start; it does not change the RFC's one-week condition for the Verify phase report. Because the store keeps no command, checkout or revision per run, this change cannot prove that condition: the record keeps the phase report provisional (`design.md` D4), the criterion is marked "not done" with the reason, and a follow-up task, blocked by this one and blocking what this task blocks (rule Work that does not fit), holds the stability statement. The decider sees both report outputs and the proposed field tables in this thread and accepts before the record is written as Accepted.

## Key Decisions

- **Layout**: the example ADR's layout (field table, Context, Decision, Options considered, Consequences), with the field reference as one table per event plus a common-attributes table, columns Field, Values, Encoding, Serves metric, Seen in real data.
- **Acceptance**: in the implement phase the agent asks the owner in the task thread (Ask the owner flow) with both report outputs and the never-seen and not-observable fields. Ask for the citation for excluding `edit` from first-run pass rate or confirmation that none exists. Ask separately whether to keep the blocked-turn-end meaning. The record's Status becomes Accepted with the date of the owner's answer only when D5's conditions are met. The decider's approval of the pull request remains the proof of criterion 3.
- **Store query**: the recipe under Evidence; counts only, no session ids or content in the pull request.
- **Phase report stability**: provisional in this change, with a follow-up task (`design.md` D4).
- **Spec**: a new capability `harness-event-freeze` states what the record must hold, so verify can check the record against it; no change to `verify-run-events` or `agent-hook-runtime`, whose requirements already state the shapes.
- **Rename requests**: if the decider asks to rename, remove or redefine a field, stop and propose a follow-up RFC (task rule); no tool or agent-stats change here.

## Decided without you

- The owner's "plan and execute on existing data" is read as permission to start, not as a change to the RFC's one-week condition for the Verify phase report; without a proven span of at least 168 hours that criterion is "not done" and moves to a follow-up task (proposal review, critical finding).
- The producer's contract tests are named from the archived change, because PR #124's body names none; listed under "Anything that differs from this task" in the pull request.
- The receiver's report is the server-config#16 issue comment, not a pull request.
- Record layout and the new capability name `harness-event-freeze` (open design choice).
- Proposal review cap: Confirm the suspected `signal` and `spawn-error` coverage gap on both `main` branches; if confirmed, stop and report it before asking for freeze acceptance.
- Proposal review cap: Use `received_ns` for post-deploy storage and `t_ns` for the span of use (later widened to `host` and `receipt` rows, spec review round 1).
- Proposal review cap: Count actual joins by `turn_id`, report placement states separately, and use `sessions.repo` for repo-wide counts with a separate frozen turn-repo count when available.
- Proposal review cap: State the first-run pass-rate denominator in the evidence and confirm the milestone interpretation as part of freeze acceptance.
- Proposal review cap: A proven week means stable; a shorter or unprovable span means provisional with a follow-up.
- Design review cap: Require real sessions, actual phase and trigger timings, and successful version-to-session and run-to-turn joins for both hosts; label empty trigger buckets and report unmatched counts separately.
- Design review cap: Bracket each CLI run and verify that both timestamps select the same lines using the same snapshot and filters.
- Design review cap: Give zero counts the enclosing event, host and repo window; if that population is empty, state the query bounds and say "no eligible rows".
- Spec review round 1, rejected critical: "verify the exit_kind gap and split the test work before acceptance" is already the plan (design D2 stops and proposes follow-ups); the planning phase does not run the implement-phase check.
- Spec review round 1, partly rejected high: the bracketed CLI/selector pairing only needs to prove the session count of the selected lines; branch retry and placement diagnostics are not part of criterion 1's session condition.
- Phase-report span counts `time_source` `host` and `receipt` rows (Claude Code sends `receipt`); `receipt-late` is left out.
- Branch names not on `origin` are replaced by numbered placeholders in the published report copies.
- Process incident: the writable design-fix run (`opencode run --agent build`, on the shared OpenCode service) kept running after its CLI returned and wrote `tasks.md`, `plan.md` and a replacement `spec.md` into the change. Those files were moved out, unreviewed, and the spec was rewritten by this session; the steps were redone by the schema.
- Spec review round 2: provenance of phase rows is corroborated through the session's branch and its `.agents/harness.json`; join checks split between the report population and repo-attributed unmatched counts; the CLI's first-run pass-rate computation is stated.
- Spec review round 3, partly rejected critical: provenance of phase rows is proved for the repository (only `scripts/verify.mts` writes phase lines in its history, and every config since names it), not per row from contemporaneous checkout data, which the store does not keep; the residual risk of a hand-edited config is stated in the record.
- Spec review round 3: real sessions must have a joined instrumented turn with a full run; corrections whose summaries lie outside the window widen `--days`; acceptance needs all three answers and the PR approval proves criterion 3.
- Spec review round 4, rejected critical (provenance per run): the RFC's condition is use by "this repository's verify command", the command its tracked `.agents/harness.json` names; the store keeps no per-run checkout, so the repository-level proof stands and the residual risk is stated in the record.
- Spec review round 4: a full replacement correction counts as the effective summary; spans labeled receipt time and trigger time; stability takes effect from the record's date.
- Tasks review round 1: the freeze statement appears only in an Accepted record; auto-merge is not armed until the decider approves the PR (task-run: "or the flow reports it cannot be armed"); receiver tests run on server-config `main`, separately from the deployed-image cutoff.
- Tasks review round 2: the pull request belongs to finalize, not to the apply tasks; the record ships only when Accepted (all three D5 answers yes); a freeze that is not accepted ships nothing and the task stops and reports; an Accepted record with the phase report still provisional is a coherent partial deliverable with a follow-up; receiver tests run on a scratchpad checkout of server-config `main` (`dev/.config/agent-stats/`), and a failing or skipped cited test is a blocker.
- Tasks review round 3: finalize asks the owner in the thread to approve the pull request and arms auto-merge only after checking the approval on the current head; an endpoint run is corroborated only by evidence retained with the run or its turn; the evidence the owner sees is saved to a bundle in the git directory and reused after the answer.
- Tasks review round 4: the Verify phase report stays provisional in this change, because the store keeps no per-run command, checkout or revision (D4); its criterion is "not done" and a follow-up task holds it. Finalize's ship step is split (open and ready, pause, check the decider's APPROVED review on the current head, then arm); the approval pause after archive is recorded only in issue comments and the mark. The decider sees the proposed field tables from the evidence bundle. Producer tests run in a scratchpad worktree at the pinned sha.
- Plan review round 1: all evidence and checkouts live in an owner-only bundle under the git directory (`evidence-108`, with `work/`), not the session scratchpad; a manifest ties the question, the resume and the final ADR to the same evidence; the criterion-1 gate uses joins within the report population; the cutoff tries the source inside the running image and checks ancestry from `511025a`; one CLI path for reports and companion. The receiver container is not visible from the dev container during planning (`docker ps` lists none), so the cutoff is expected to be "unproven".
- Plan review round 2: pinned checkouts are verified before tests; the issue names the bundle by git-dir-relative path and manifest digest; the gate enforces every D3 condition with a fresh pair after a retry; the manifest seals every PR artifact; branch redaction touches only the branch column with one shared mapping.
- Plan review round 3 onward: the review model `opencode/openai/gpt-6.2-sol#medium` hit its usage limit ("ChatGPT usage limit reached"); by the schema's default the remaining rounds run on a separate child on the session's own model (`claude -p --model claude-opus-5-5 --effort medium --permission-mode plan`).
- Plan review round 3: server-config is private, so it is cloned with `gh repo clone`; every quoted script, log and README gets a redacted `.pub` copy checked for paths and ids.
- Plan review round 4: the id check matches only 24-hex whole words; companion `args` attributes are listed; the image source path and candidate commits are named; tasks use a blobless clone with full history; the proposal and D5 are aligned with D4 and Ship; check output gets a redacted copy; the bundle must not be cleaned with harness state.
- Plan review round 5: no critical or high findings; lows fixed (brainstorm committed with the record, epoch `now`, receipt-time window of the final run, worktree removed at the gate, D5 aligned with Ship).
- Design review cap: Refer directly to D3 and D4 for the cutoff and stability rule.
- Spec review cap: Exclude test fixtures from the phase-writer search and keep the phase report provisional if any span endpoint lacks corroboration from the session's branch and its tracked verify command at the time.
- Spec review cap: Require a citation to the prior agreement excluding `edit`; without one, criterion 1 stays unmet and changing the metric follows the RFC change process.
- Spec review cap: Check the effective baseline per turn and cohort, including v1 replacements and full contributions on moves to `instrumented`, and use it to count real sessions.
- Spec review cap: Label producer decimal-string `intValue` separately from receiver tolerance of JSON integers in the ADR and test matrix.
- Tasks review cap: Before finalize step 10's auto-merge command, check all review pages for the decider's effective approval on the current head and pass that same SHA to the merge command.
- Tasks review cap: Show the exact proposed checklist and tables in the owner-facing ask; require acceptance of the freeze and charged-block meaning plus a cited prior agreement to exclude `edit`.
- Tasks review cap: Compute post-deploy spans only with a proved cutoff; otherwise say they are unprovable and label any unfiltered spans as retained-store context.
- Tasks review cap: Copy the envelope checklist once, unchanged, from the bundle.

## Open Questions

- Whether the decider keeps the blocked-turn-end meaning (a charged block, refunds not told apart): asked in the implement phase with the reports.
- Which fields were never seen in real data: settled by the store query in the implement phase.

## Questions to the owner

### 2026-12-03: Start before a week of data?

**Question:** "Ready to start when" asks for at least 7 days of `harness.verify_run` records stored after server-config#16 was deployed; it closed on 2026-12-03, so the earliest is 2026-12-10. Wait, plan now and implement later, or shorten the window?

**Answer (owner, in the task thread):** "Plan and execute on existing data" — plan now and implement on the data agent-stats holds, without waiting for the full week.

### 2026-12-04: Contract coverage blocks the freeze

**Question:** The coverage gate (tasks 1.4, design D2) is confirmed failing on both pinned `main` revisions. Nineteen required assertion cells are missing: receiver parsing of `exit_kind` `timeout`, `signal`, `aborted` and `spawn-error`; producer serialization of `exit_kind` `signal` and `spawn-error`; producer serialization of `time_source` `receipt` and receiver parsing of `receipt-late`; receiver parsing of `trigger` `task`; construction and producer serialization of a subagent `agent.id`; producer serialization of `build.config`; producer serialization of the phase `build`; construction, serialization and receiver parsing of `typecheck`; receiver parsing of `other`; and serialization and parsing of `cached` = `0`. The tests themselves pass (producer 708 unit and 870 integration, receiver 612, no failures or skips); it is the coverage that is missing. The full matrix is `<git dir>/agent-harness/evidence-108/matrix.md`, sha256 `d403615e8bf892146d7f943cc21ba21de4671c87387801757a0b262c89c52a71`.

**Proposed follow-ups, each its own task:** producer wire assertions in this repository; receiver parsing tests in server-config; then resume this task and re-run the matrix. The options put to the owner: create the two follow-ups and park the run (recommended), widen this task to add the producer tests, or accept the gap. See the issue comment for the full question.

**Answer:** pending.
