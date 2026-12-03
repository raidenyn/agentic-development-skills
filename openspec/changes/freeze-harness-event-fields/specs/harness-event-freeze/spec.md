## ADDED Requirements

### Requirement: Decision record that freezes the Harness event
The repository SHALL hold one decision record, `openspec/design/archive/2026-11-velocity-quality-metrics/adr-freeze-harness-event-fields.md`, beside the RFC and in the layout of `adr-keep-run-state-on-the-board.md` (header table with Status, Date, Decider and Refines; Context; Decision; Options considered; Consequences). The RFC file MUST NOT change.

#### Scenario: Record in place
- **WHEN** the change is merged
- **THEN** the record exists at that path, its Refines row links the RFC's Harness event and Verify phase report sections, and `git diff` shows no change to the RFC file

### Requirement: Envelope checklist
The record SHALL state the envelope of both events before the field tables: resource `service.name` = `agent-harness`, scope name `agent-harness`, body equal to the event name, `timeUnixNano` as a decimal string, attributes as `stringValue` or decimal-string `intValue`, the trigger time with `time_source` on `harness.verify_run` and the send time on `harness.versions`, and that one request may carry several records, one per event. The record and test matrix SHALL separately label the producer's decimal-string `intValue` and the receiver's tolerance of JSON integer `intValue` for verify-run numeric fields.

#### Scenario: Batched request
- **WHEN** a reader checks how many events one POST carries
- **THEN** the record says a POST may carry several log records and each record is one event

### Requirement: Every field listed with its values, encoding and metric
The record SHALL list every field of both events in tables (common attributes and resource, `harness.versions`, `harness.verify_run`) with its values, encoding, the row of the RFC's Metrics table it serves, and what real data showed: a count with its window, "not observed in retained rows in <window>", or "not observable in the store".

#### Scenario: A rare field
- **WHEN** no retained row of this repository in the evidence window has `block_limit`
- **THEN** the `block_limit` row says "not observed in retained rows in <window>" and names the contract tests that cover it

#### Scenario: A field the store does not keep
- **WHEN** a field such as `event.version` is not stored by agent-stats
- **THEN** its row says "not observable in the store" and names the contract tests that prove it

### Requirement: Freeze statement
The record SHALL state that the field names of both events are frozen, that the contract stays additive only, and that a changed meaning of any field raises `event.version`. A field the decider wants renamed, removed or redefined MUST NOT be changed by this change; it stops the task and becomes a follow-up RFC.

#### Scenario: Decider asks for a rename
- **WHEN** the decider answers that a field should be renamed
- **THEN** the record is not marked Accepted, no tool or receiver changes, and the owner is told that a follow-up RFC is needed

### Requirement: Versions acceptance rule
The record SHALL state the `harness.versions` acceptance rule: the receiver keeps a record only when at least one of `harness.tools`, `harness.skills` or `harness.config` holds a UTF-8-encodable string (the receiver does not check its format), and refuses a record whose only valid field is `build.config`. The producer's formats SHALL be stated separately.

#### Scenario: Only build.config
- **WHEN** a reader looks up a `harness.versions` record carrying only `build.config`
- **THEN** the record says the receiver refuses it

### Requirement: Blocked turn ends
The record SHALL state that a blocked turn end is counted as a charged block (`block_n`), that a later refund of the charge is not told apart, and the decider's answer on keeping that meaning with its date.

#### Scenario: Decider keeps the meaning
- **WHEN** the decider answers that the charged-block meaning stays
- **THEN** the record states the meaning and the answer with its date

### Requirement: Verify phase report status
The record SHALL state the Verify phase report still provisional, because the store keeps no command, checkout or revision per run and so cannot prove a week of use by this repository's verify command. It SHALL give the receipt-time and trigger-time spans of the repo-attributed runs with phases as information. The task's stability criterion SHALL be marked "not done" with that reason, and a follow-up task SHALL hold the stability statement.

#### Scenario: Phase report in the record
- **WHEN** the record is written
- **THEN** it states the phase report provisional with both spans, and the pull request names the follow-up task under "Work discovered"

### Requirement: Wire coverage before acceptance
The decider SHALL be shown the envelope checklist and field tables exactly as the record will hold them, and SHALL be asked to accept only after the contract tests of both repositories, on their `main` revisions, cover every part of the wire shape, cited per field and value at the levels construction, serialization, receiver parsing, placement and delivery, with a cell marked N/A only where that level does not depend on the value. For `aborted`, construction, non-delivery and receiver parsing SHALL each have an assertion, and producer serialization is N/A. A confirmed gap MUST stop the task before the decider is asked.

#### Scenario: Missing receiver assertion
- **WHEN** no receiver test parses `exit_kind` = `signal`
- **THEN** the task stops, the owner is told the missing assertions with proposed follow-ups, and no record is marked Accepted

### Requirement: Report evidence before acceptance
The decider SHALL be asked to accept only after both `agent-stats report --repo raidenyn/agentic-development-skills --section verify` runs (`--agent claude`, `--agent opencode`) on one private snapshot of the store each cover at least one real session with an instrumented turn joined to a full (`task` or `turn-end`) run and with its effective `instrumented` baseline in the selected lines, and show numeric verify runs per turn, first-run pass rate, and timings for at least one trigger and one phase, and the store shows positive versions-to-sessions and runs-to-turns joins per host. Every selected delta SHALL have its effective baseline for the same turn and cohort in the selected lines: the original summary read by the CLI, a full replacement of a v1 summary, or the full contribution when the turn moves from `older` or `unknown` to `instrumented`. The pull request SHALL carry both outputs with branch names not on `origin` replaced by numbered placeholders, counts-only queries with no session ids or content, and the results of `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`.

#### Scenario: Evidence complete
- **WHEN** both outputs and the joins meet the conditions
- **THEN** the owner is asked to accept the freeze, to cite the prior agreement to exclude `edit` from the first-run pass rate or confirm that none exists, and to keep or change the blocked-turn-end meaning

#### Scenario: Missing phase table
- **WHEN** one host's output has no phase table
- **THEN** criterion 1 is not met and the decider is not asked on that evidence

### Requirement: Decider's acceptance recorded
The record's Status SHALL be Accepted, with the date of the owner's answer and the decider named, only after the owner accepts the freeze and agrees to keep the charged-block meaning, and the record cites a prior agreement establishing that the RFC's first-run pass rate excludes `edit` and uses the first `task` or `turn-end` run of an instrumented turn. Without that citation, criterion 1 SHALL stay unmet and any change to the metric SHALL follow the RFC change process. Criterion 3 SHALL count as proved only with the decider's approval of the pull request.

#### Scenario: Pull request not yet approved
- **WHEN** the record is Accepted but the decider has not approved the pull request
- **THEN** the pull request reports criterion 3 as awaiting the decider's approval

#### Scenario: No citation for excluding edit runs
- **WHEN** no prior agreement establishing the `edit` exclusion is cited, even if the owner confirms the exclusion
- **THEN** criterion 1 is marked "not done", the record is not marked Accepted, and the RFC change process and the task's "If it does not fit" rule apply
