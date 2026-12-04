# Coverage gap from attempt 1

The assertion matrix of attempt 1 (`freeze-harness-event-fields`, issue #108) found 19 cells that no
test proved at the time. This change closes the producer cells; the receiver cells belong to
[server-config#17](https://github.com/raidenyn/server-config/pull/17). Levels are those of the matrix:
Construction (a record or run value in this repository), Serialization (the raw OTLP/HTTP JSON body),
Parsing (the receiver's wire parse of the record).

`producer` means this change proves the cell with the real sending code. `receiver` means only the
agent-stats parser in raidenyn/server-config can prove it.

| # | Field | Value | Level | Owner | Proved by / owner |
| --- | --- | --- | --- | --- | --- |
| 1 | `exit_kind` | `signal` | Serialization | producer | `tests/integrations/verify-gate/contract.test.mts` (real run kills itself with SIGKILL) |
| 2 | `exit_kind` | `spawn-error` | Serialization | producer | `tests/integrations/verify-gate/contract.test.mts` (command path does not exist) |
| 3 | `exit_kind` | `signal` | Parsing | receiver | server-config#17 |
| 4 | `exit_kind` | `spawn-error` | Parsing | receiver | server-config#17 |
| 5 | `exit_kind` | `timeout` | Parsing | receiver | server-config#17 |
| 6 | `exit_kind` | `aborted` | Parsing | receiver | server-config#17 |
| 7 | `time_source` | `receipt-late` | Parsing | receiver | server-config#17 |
| 8 | `time_source` | `receipt` | Serialization | producer | `src/shared/lib/harness-contract.test.mts`, default verify case |
| 9 | `trigger` | `task` | Parsing | receiver | server-config#17 |
| 10 | `agent.id` | subagent id | Construction | producer | `src/shared/lib/harness-contract.test.mts`, `agent.id-agent-example` case |
| 11 | `agent.id` | subagent id | Serialization | producer | `src/shared/lib/harness-contract.test.mts`, `agent.id-agent-example` case |
| 12 | `build.config` | hash present | Serialization | producer | `tests/integrations/hook-runtime/contract.test.mts` (real config and build files) |
| 13 | phase name | `build` | Serialization | producer | `src/shared/lib/harness-contract.test.mts` and `tests/integrations/verify-gate/contract.test.mts` |
| 14 | phase name | `typecheck` | Construction | producer | `src/shared/lib/harness-contract.test.mts` (`encodePhases` of a typecheck line) |
| 15 | phase name | `typecheck` | Serialization | producer | `src/shared/lib/harness-contract.test.mts` and `tests/integrations/verify-gate/contract.test.mts` |
| 16 | phase name | `typecheck` | Parsing | receiver | server-config#17 |
| 17 | phase name | `other` | Parsing | receiver | server-config#17 |
| 18 | `phases` flag | `cached` = `0` | Serialization | producer | `src/shared/lib/harness-contract.test.mts` and `tests/integrations/verify-gate/contract.test.mts` |
| 19 | `phases` flag | `cached` = `0` | Parsing | receiver | server-config#17 |

The matrix's `aborted` Construction cell was already covered (`report.test.mts`, `run.test.mts`), its
Serialization cell is `N/A` because the record is never sent, and its non-delivery cell was a
composed mechanism check; this change states the never-sent rule in `contract.json` and proves it in
`tests/integrations/verify-gate/contract.test.mts`. The matrix's covered cells are not repeated here.
