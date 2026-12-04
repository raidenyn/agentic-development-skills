# Evidence: prove the harness event contract

This records Task 4.1 of `prove-harness-event-contract`: which test proves each attribute and
fixed value of `contracts/harness-events/contract.json`, which test now closes each producer cell
of the attempt-1 coverage gap, and the captured demonstration that the guard and the tests fail
loudly on a rename in a throwaway worktree.

Test names below are exact. The single unit case table
(`src/shared/lib/harness-contract.test.mts`) is one test that loops every example, so its rows name
the example file it builds. `HARNESS_CONTRACT_WRITE=1` regenerates the examples; the checked-in
files are compared by default.

- **U** — `src/shared/lib/harness-contract.test.mts`, test
  `every example is the body the real code posts, and every index row is true`.
- **U2** — `src/shared/lib/harness-contract.test.mts`, test
  `an unattempted, contended or untimed run builds no record`.
- **V** — `tests/integrations/verify-gate/contract.test.mts`; every row gives the exact test
  name after the alias.
- **H** — `tests/integrations/hook-runtime/contract.test.mts`; every row gives the exact test
  name after the alias.

## Coverage: every attribute and fixed value

### Wire envelope (both events)

The unit examples are whole posted bodies, so the test's `deepEqual` compares every envelope field
as well as the attributes. The sender-level tests below pin the parts a real run chooses.

| Envelope item | Contract value | Proved by |
| --- | --- | --- |
| POST path | `/v1/logs` | `src/hook-runtime/lib/versions.test.mts` `reportSessionStart sends one record for a root session` asserts `calls[0].url === 'http://127.0.0.1:4318/v1/logs'`; U posts every example through `postRecords` and compares the whole body |
| `resource.attributes` `service.name` | `agent-harness` | U, every example (whole-body comparison); `src/shared/lib/telemetry.test.mts` `harness.versions is unchanged` compares the whole payload, resource included |
| `scope.name` | `agent-harness` | U, every example; `src/shared/lib/telemetry.test.mts` `harness.versions is unchanged` |
| `logRecords[].body` | the event name as `stringValue` | U, every example; `src/hook-runtime/lib/versions.test.mts` `reportSessionStart sends one record for a root session` asserts `record.body.stringValue === 'harness.versions'` |
| `logRecords[].timeUnixNano` | event time in ms + `000000` | U: `harness.versions/all-fields.json` and `harness.versions/no-optional-fields.json` take the serializer's send time (the reporter's preparation clock is pinned to `FIXED_MS` while `Date.now` is pinned to `FIXED_MS + 5000`, so the posted timestamp proves which clock supplied it), `harness.verify_run/default.json` takes the trigger time (`receivedAt`); `src/shared/lib/telemetry.test.mts` `timeMs is used when it is finite and positive` and `an unsafe timeMs falls back to the send time` prove the serializer's representation and fallback |
| attribute value encoding | `intValue` as a decimal string for `int`, `stringValue` for `string` | U's `assertWireValue` and the whole-body comparison; `src/shared/lib/telemetry.test.mts` `a number field is an intValue and a string stays stringValue` |

### `harness.versions`

| Attribute | Contract value / presence | Proved by |
| --- | --- | --- |
| `event.name` | always, `harness.versions` | U, cases `harness.versions/all-fields.json` and `harness.versions/no-optional-fields.json` |
| `event.version` | always, `1` | U, both `harness.versions` cases; the test's `assertEventVersion` check compares every posted record and every event's contract values. H `a real SessionStart-startup sends build.config and harness.config` asserts `{ "intValue": "1" }` through `attributeValues`. |
| `session.id` | always, the host's session id | U, both `harness.versions` cases (`ses-example`) |
| `agent.id` | always, `main` for a root session | U, both `harness.versions` cases (`main`); a subagent sends nothing: H `a SessionStart whose agent is not main sends nothing` |
| `agent.host` | always, `claude-code` or `opencode` | U, `harness.versions/no-optional-fields.json` (`claude-code`) and `harness.versions/all-fields.json` (`opencode`) |
| `harness.tools` | optional | present: U `harness.versions/all-fields.json`; absent: U `harness.versions/no-optional-fields.json` |
| `harness.config` | optional | present: U `harness.versions/all-fields.json`; absent: U `harness.versions/no-optional-fields.json` |
| `harness.skills` | optional | present: U `harness.versions/all-fields.json` (`0.9.0`); absent: U `harness.versions/no-optional-fields.json` |
| `build.config` | optional | present: U `harness.versions/all-fields.json`; absent: U `harness.versions/no-optional-fields.json`; H `a real SessionStart-startup sends build.config and harness.config` computes the hash from a real config and build file |

### `harness.verify_run`

| Attribute | Contract value / presence | Proved by |
| --- | --- | --- |
| `event.name` | always, `harness.verify_run` | U, case `harness.verify_run/default.json` (and every verify case) |
| `event.version` | always, `1` | U, `harness.verify_run/default.json` and the test's `assertEventVersion` check on every posted record |
| `session.id` | always, the host's session id | U, `harness.verify_run/default.json` (`ses-example`) |
| `agent.id` | always, `main` or a subagent id | U, `harness.verify_run/default.json` (`main`) and `harness.verify_run/agent.id-agent-example.json` (`agent-example`); V `subagent agent.id: a subagent's edit reports its own id, not main` |
| `agent.host` | always, `claude-code` or `opencode` | U, `harness.verify_run/default.json` (`claude-code`) and `harness.verify_run/agent.host-opencode.json` (`opencode`) |
| `trigger` | always, `edit`, `task` or `turn-end` | U, `harness.verify_run/default.json` (`edit`), `harness.verify_run/trigger-task.json` (`task`), `harness.verify_run/trigger-turn-end.json` (`turn-end`); V `trigger task: a ticked task reports task and a receipt time` |
| `status` | always, `passed` or `failed` | U, `harness.verify_run/default.json` (`passed`) and `harness.verify_run/status-failed.json` (`failed`); V `exit_kind signal: a command killed by a signal reports signal and failed` and `exit_kind spawn-error: a missing command reports spawn-error and failed` assert `failed`. `skipped` and `contended` are never sent (below). |
| `exit_kind` | always, `exit`, `timeout`, `signal` or `spawn-error`; `aborted` never sent | U, `harness.verify_run/default.json` (`exit`), `harness.verify_run/exit_kind-timeout.json` (`timeout`), `harness.verify_run/exit_kind-signal.json` (`signal`), `harness.verify_run/exit_kind-spawn-error.json` (`spawn-error`); V `exit_kind timeout: a command past its timeout reports timeout`, `exit_kind signal: a command killed by a signal reports signal and failed`, `exit_kind spawn-error: a missing command reports spawn-error and failed`; `aborted`: V `aborted: a worker retired at the hook deadline sends no record` proves the runtime sends nothing when the hook deadline retires the worker; U's index carries the never-sent declaration |
| `duration_ms` | always, integer milliseconds | U, `harness.verify_run/default.json` (`1234`); an untimed result is never sent: U2 |
| `block_n` | optional; present when charged, absent otherwise | present: U `harness.verify_run/block_n-present.json` (`2`); absent: U `harness.verify_run/default.json`; the absent variants in `src/verify-gate/lib/report.test.mts` tests `passed edit: common fields and no block or phase fields`, `a busy counter carries neither block field`, `no charge carries neither block field` |
| `block_limit` | optional; present when a limit was reached, absent otherwise | present: U `harness.verify_run/block_limit-present.json` (`10`); absent: U `harness.verify_run/default.json`; the charged and absent variants in `src/verify-gate/lib/report.test.mts` tests `charged turn end carries block_n`, `a refusal for a limit carries block_limit`, `a busy counter carries neither block field`, `no charge carries neither block field` |
| `phases` | optional; present or absent | absent: U `harness.verify_run/phases-absent.json`; present: U `harness.verify_run/phases-build.json`, `phases-test.json`, `phases-lint.json`, `phases-typecheck.json`, `phases-other.json`, `phases-capped.json`; V `phases: the phase file lines become the normalized phases field` (a real phase file) |
| `time_source` | always, `host`, `receipt` or `receipt-late` | U, `harness.verify_run/time_source-host.json` (`host`), `harness.verify_run/default.json` (`receipt`), `harness.verify_run/time_source-receipt-late.json` (`receipt-late`); V `trigger task: a ticked task reports task and a receipt time` (`receipt`) |

### Phase report (`phaseReport`)

| Contract item | Fixed value | Proved by |
| --- | --- | --- |
| phase name `build` | `build` | U `harness.verify_run/phases-build.json` (`build:5:1:0`); V `phases: the phase file lines become the normalized phases field` |
| phase name `test` | `test` | U `harness.verify_run/phases-test.json` (`test:6:1:1`) |
| phase name `lint` | `lint` | U `harness.verify_run/phases-lint.json` (`lint:7:0`) |
| phase name `typecheck` | `typecheck` | U `harness.verify_run/phases-typecheck.json` (`typecheck:8:1:0`); V `phases: the phase file lines become the normalized phases field` (`typecheck:6:1:0`) |
| phase name `other` | `other` (the fallback for a missing or unknown name) | U `harness.verify_run/phases-other.json` (`other:9:1`); V `phases: the phase file lines become the normalized phases field` (`other:7:0`) |
| `phase` declaration | optional on input, names from `phaseReport.names`, fallback `other` | U's `assertPhaseLine` asserts `required` false, `valuesFrom` `phaseReport.names` and `fallback` `other`, and that `encodePhases('{"ms":5,"ok":true}')` and `encodePhases('{"phase":5,"ms":5,"ok":true}')` both give `other:5:1`; `src/verify-gate/lib/phases.test.mts` `non-object JSON lines are ignored and a non-string phase is other` gives `other:2:1` |
| `ok` encoding | `1` when true | U `harness.verify_run/phases-build.json` (`build:5:1:0`) and `harness.verify_run/phases-test.json` (`test:6:1:1`) |
| `ok` encoding | `0` when false | U `harness.verify_run/phases-lint.json` (`lint:7:0`); V `phases: the phase file lines become the normalized phases field` (`other:7:0`) |
| `cached` flag | `0` and `1` both appear | `0`: U `harness.verify_run/phases-build.json` and `harness.verify_run/phases-typecheck.json`; `1`: U `harness.verify_run/phases-test.json`; V `phases: the phase file lines become the normalized phases field` (`typecheck:6:1:0`); the test's `assertPhaseCoverage` fails if either flag has no index row |
| `maxEntries` | `32` | U `harness.verify_run/phases-capped.json` (33 input lines, 32 kept); `src/verify-gate/lib/phases.test.mts` `at most 32 entries are kept, later ones dropped` |
| `maxMs` | `86400000` | U `harness.verify_run/phases-capped.json` (the first line is capped at `86400000`); `src/verify-gate/lib/phases.test.mts` `ms is rounded and capped at one day` |
| `maxBytes` | `1048576` | U asserts the contract's `phaseReport.maxBytes` equals `PHASE_MAX_BYTES`; `src/verify-gate/lib/phases.test.mts` `the reader stops at one MiB` asserts the constant `PHASE_MAX_BYTES === 1 << 20`, writes a valid `lint` line, then more than 1 MiB of filler, then a valid `build` line, and requires `readPhases` to return only `lint:7:1`, so the `build` line past the first MiB is never read. |
| entry shape and `cached` presence | `phase:ms:ok[:cached]` | U `harness.verify_run/phases-lint.json` (`lint:7:0`, no `cached`) and `phases-build.json` (`build:5:1:0`, cached present); `src/verify-gate/lib/phases.test.mts` tests `mixed lines: valid ones in order, unknown names are other, cached is kept` and `cached false keeps the flag as 0` |

### `notSent` rules

| Event | Rule | Proved by |
| --- | --- | --- |
| `harness.versions` | a subagent session start sends nothing | H `a SessionStart whose agent is not main sends nothing` |
| `harness.versions` | a SessionStart after compaction sends nothing | H `a real SessionStart-compact sends no harness.versions record` |
| `harness.versions` | no usable endpoint sends nothing | `src/hook-runtime/lib/versions.test.mts` `reportSessionStart sends nothing for a child session, a compaction or no address` (sender-level: the fake send is never called with no address) |
| `harness.versions` | an exhausted send budget sends nothing | `src/hook-runtime/lib/versions.test.mts` `reportSessionStart starts no request when preparation spent the budget` |
| `harness.verify_run` | `skipped` and `contended` send nothing | U2 (both `runRecord` calls return `null`); U's never-sent index rows for `status` |
| `harness.verify_run` | an untimed result sends nothing | U2 (`durationMs: Number.NaN` returns `null`) |
| `harness.verify_run` | an aborted run sends nothing | V `aborted: a worker retired at the hook deadline sends no record`; U's never-sent index row for `exit_kind: aborted` |
| `harness.verify_run` | no usable endpoint sends nothing | `src/hook-runtime/lib/opencode-send.test.mts` `sendReports posts nothing without a report, a closed deadline or an address` (sender-level: the fake send is never called with no address) |
| `harness.verify_run` | a sender whose deadline passed sends nothing | `src/hook-runtime/lib/opencode-send.test.mts` `sendReports posts nothing without a report, a closed deadline or an address` |

## Coverage gap from attempt 1: the 19 cells

Ten of the 19 cells are producer-side and now have a test that runs the real sending code. The
remaining nine receiver Parsing cells stay with
[server-config#17](https://github.com/raidenyn/server-config/pull/17), which owns the agent-stats
parser and therefore the Parsing level.

| # | Field / value | Level | Owner | Now proved by |
| --- | --- | --- | --- | --- |
| 1 | `exit_kind` = `signal` | Serialization | producer | V `exit_kind signal: a command killed by a signal reports signal and failed` (the real run kills itself with SIGKILL) |
| 2 | `exit_kind` = `spawn-error` | Serialization | producer | V `exit_kind spawn-error: a missing command reports spawn-error and failed` (the command path does not exist) |
| 3 | `exit_kind` = `signal` | Parsing | receiver | server-config#17 |
| 4 | `exit_kind` = `spawn-error` | Parsing | receiver | server-config#17 |
| 5 | `exit_kind` = `timeout` | Parsing | receiver | server-config#17 |
| 6 | `exit_kind` = `aborted` | Parsing | receiver | server-config#17 |
| 7 | `time_source` = `receipt-late` | Parsing | receiver | server-config#17 |
| 8 | `time_source` = `receipt` | Serialization | producer | U, case `harness.verify_run/default.json` (and V `trigger task: a ticked task reports task and a receipt time` on the real hook) |
| 9 | `trigger` = `task` | Parsing | receiver | server-config#17 |
| 10 | `agent.id` = subagent id | Construction | producer | U, case `harness.verify_run/agent.id-agent-example.json` |
| 11 | `agent.id` = subagent id | Serialization | producer | U, case `harness.verify_run/agent.id-agent-example.json`; V `subagent agent.id: a subagent's edit reports its own id, not main` |
| 12 | `build.config` = hash present | Serialization | producer | H `a real SessionStart-startup sends build.config and harness.config` |
| 13 | phase name `build` | Serialization | producer | U, case `harness.verify_run/phases-build.json`; V `phases: the phase file lines become the normalized phases field` |
| 14 | phase name `typecheck` | Construction | producer | U, case `harness.verify_run/phases-typecheck.json` (`encodePhases` of a typecheck line) |
| 15 | phase name `typecheck` | Serialization | producer | U, case `harness.verify_run/phases-typecheck.json`; V `phases: the phase file lines become the normalized phases field` |
| 16 | phase name `typecheck` | Parsing | receiver | server-config#17 |
| 17 | phase name `other` | Parsing | receiver | server-config#17 |
| 18 | `phases` flag `cached` = `0` | Serialization | producer | U, cases `harness.verify_run/phases-build.json` and `harness.verify_run/phases-typecheck.json`; V `phases: the phase file lines become the normalized phases field` (`typecheck:6:1:0`) |
| 19 | `phases` flag `cached` = `0` | Parsing | receiver | server-config#17 |

## Demonstration

The branch worktree was not edited. The demonstration ran in a detached scratch worktree of
`HEAD` (`6d1da5f9`):

```sh
DIR=$(mktemp -d /tmp/opencode/contract-demo.XXXXXX)
git worktree add --detach "$DIR/repo" HEAD
```

`DIR` was `/tmp/opencode/contract-demo.c6sHs6`; the scratch repository is
`/tmp/opencode/contract-demo.c6sHs6/repo`.

### 1. `check --base HEAD` after renaming `exit_kind` in the contract and one example

`contracts/harness-events/contract.json` and
`contracts/harness-events/examples/harness.verify_run/exit_kind-signal.json` had `exit_kind`
renamed to `exitKind`. `node scripts/harness-contract.mts check --base HEAD` exited 1 and printed:

```text
harness event contract changed: contracts/harness-events/contract.json, contracts/harness-events/examples/harness.verify_run/exit_kind-signal.json. Tell the user before going on: this change may break comparison with harness events already stored and the agent-stats parser (raidenyn/server-config). A removed or renamed field or value, or a changed type, needs a raised eventVersion. After the user agreed, run `node scripts/harness-contract.mts acknowledge --note "<what you told the user>"`.
harness event contract breaks the base without a raised eventVersion:
- removed exit_kind (harness.verify_run attribute)
```

### 2. The unit contract test against the same rename

`node scripts/unit-tests.mts src/shared/lib/harness-contract.test.mts` exited 1. Excerpt of the
captured output (summary and failing assertion, not paraphrased):

```text
✖ every example is the body the real code posts, and every index row is true (104.340976ms)
✔ an unattempted, contended or untimed run builds no record (0.407567ms)
ℹ tests 2
ℹ pass 1
ℹ fail 1
...
✖ failing tests:

test at src/shared/lib/harness-contract.test.mts:645:1
✖ every example is the body the real code posts, and every index row is true (104.340976ms)
  AssertionError [ERR_ASSERTION]: Tell the user before going on: this change may break comparison with harness events already stored and the agent-stats parser (raidenyn/server-config).
  + actual - expected
  ... Skipped lines

    {
      resourceLogs: [
...
                    {
  +                   key: 'exit_kind',
  -                   key: 'exitKind',
                      value: {
                        stringValue: 'signal'
                      }
                    },
...
      at assertExamples (file:///tmp/opencode/contract-demo.c6sHs6/repo/src/shared/lib/harness-contract.test.mts:527:12)
```

### 3. The hooked-rules gate on `acknowledge`

The scratch worktree then ran

```sh
node scripts/harness-contract.mts acknowledge --note "demo"
```

The host hook intercepted the shell call (route 1: the host's `tool.before` gate, not a direct
handler invocation), so the command itself never ran. The denial text was the rule body:

````text
A change under `contracts/harness-events/` or to its contract tests changes what the harness sends and what agent-stats reads.

Before `acknowledge`, tell the user what the change may break: for harness events already stored and for the agent-stats parser in `raidenyn/server-config`. Record what you told them in `--note`, which lands in `acknowledged.json`:

```sh
node scripts/harness-contract.mts acknowledge --note "<what you told the user>"
```

The contract is additive only. A new field or value, or a raised phase cap, needs only the acknowledgement. A removed or renamed field or value, a changed OTLP type, or a changed meaning needs a raised `eventVersion` and the matching `event.version` on the wire.

`check` runs in `pnpm run check` and in the verify command, so an unacknowledged change fails both.
````

The call was not retried after the denial.

### 4. The unit contract test after renaming `exit_kind` in the sender only

After `git checkout -- .` restored the scratch worktree, `src/verify-gate/lib/report.mts` had its
`exit_kind` field renamed to `exitKind` and nothing else changed. The same unit test exited 1.
Excerpt of the captured output:

```text
✖ every example is the body the real code posts, and every index row is true (121.448936ms)
✔ an unattempted, contended or untimed run builds no record (0.747729ms)
ℹ tests 2
ℹ pass 1
ℹ fail 1
...
✖ failing tests:

test at src/shared/lib/harness-contract.test.mts:645:1
✖ every example is the body the real code posts, and every index row is true (121.448936ms)
  AssertionError [ERR_ASSERTION]: Tell the user before going on: this change may break comparison with harness events already stored and the agent-stats parser (raidenyn/server-config).
  + actual - expected
  ... Skipped lines

    {
      resourceLogs: [
...
                    {
  +                   key: 'exitKind',
  -                   key: 'exit_kind',
                      value: {
                        stringValue: 'exit'
                      }
                    },
...
      at assertExamples (file:///tmp/opencode/contract-demo.c6sHs6/repo/src/shared/lib/harness-contract.test.mts:527:12)
```

The scratch worktree was then restored with `git checkout -- .` and removed:

```sh
git worktree remove --force /tmp/opencode/contract-demo.c6sHs6/repo
rm -rf /tmp/opencode/contract-demo.c6sHs6
git worktree list    # no contract-demo entry
git status --short   # no output: the branch has no demo edits
```

## Checks

All commands ran in the branch worktree with the only change being this file. Results:

| Command | Result |
| --- | --- |
| `node scripts/skills.mts validate` | `11 skill(s), 0 error(s), 0 warning(s)`, exit 0 |
| `claude plugin validate .` | `✔ Validation passed`, exit 0 |
| `pnpm run check` | exit 0; the unit and integration suites passed (`880` tests in the integration run, `0` failed) and `contract:check` passed. Its base comparison was skipped because `origin/main` (`f599df7e`) does not yet contain `contracts/harness-events/contract.json`; the acknowledged fingerprint matched. |

`pnpm run check` final output:

```text
ℹ tests 880
ℹ suites 0
ℹ pass 880
ℹ fail 0
...
$ node scripts/harness-contract.mts check
harness-contract: base comparison skipped (Command failed: git show f599df7efa2f7b2cce8f5c40c9a9cd63de564427:contracts/harness-events/contract.json
fatal: path 'contracts/harness-events/contract.json' exists on disk, but not in 'f599df7efa2f7b2cce8f5c40c9a9cd63de564427'
)
```

These three commands were run again after the Fix round 1 corrections to this file and gave the
same results: `11 skill(s), 0 error(s), 0 warning(s)`, `✔ Validation passed`, and `pnpm run check`
exit 0 with the integration run at `880` tests, `0` failed.

## Acknowledgements: what the user was told

Each `acknowledge` note is what the agent told the user before acknowledging a fingerprint change
(`acknowledged.json` records each note; `plan.md` requires them to be listed here and in the pull
request). No note changed a wire value or the sender; the head-review rounds changed two example
timestamps (the versions bodies' send time) and no other example body.

1. `Initial contract written from main at f599df7e; no change to what is sent.`
2. `Test-only change: the aborted case now proves the deadline stopped a sleep 300 command, and the guard now fails a deleted contract and warns on a base-only break; no wire contract, example or sender changed, so stored events and the agent-stats parser are unaffected.`
3. `Test-only change: the aborted verify-run case now waits for the started command, bounds and reaps the hook, and proves the deadline stopped a sleep 300 group. No wire contract, example or sender changed, so harness events already stored and the agent-stats parser (raidenyn/server-config) are unaffected.`
4. `Test- and guard-only change: the guard now fails a malformed base and a lowered byte cap, the contract test asserts declared presence and the reader's limits, the byte-limit test places a valid line past the boundary, and CI runs the guard with the base branch fetched. No wire contract, example body or sender changed, so harness events already stored and the agent-stats parser (raidenyn/server-config) are unaffected.`
5. `Guard- and test-only change after the final review: the guard rejects a malformed phaseReport.maxBytes in the base contract and names the changed files alongside an invalid base. No wire contract, example body or sender changed, so harness events already stored and the agent-stats parser (raidenyn/server-config) are unaffected.`
6. `Test- and guard-only change from the head review: the guard validates notSent, attribute enums and numeric bounds, the contract test checks every posted fixed-set value and the wire envelope, the time_source host example is a real turn end with distinct clocks, the example inventory must match the case table, and the verify cache never caches the guard. No wire contract value, example body (except the host-time time value) or sender changed, so harness events already stored and the agent-stats parser (raidenyn/server-config) are unaffected.`
7. `Test- and guard-only change from head review round 2: the guard requires maxBytes and validates the phase line and envelope shape, the contract test checks the exact request path, body, wrapper types and timestamps, the example inventory is recursive, the verify guard is never cached but is only selected by path, and the tools and envelope declarations are complete. No wire contract value, example body or sender changed, so harness events already stored and the agent-stats parser (raidenyn/server-config) are unaffected.`
8. `Test- and contract-declaration change from head review round 3: the timestamp encoding, per-event clock sources and phase-line types are structured and checked against the real sender and reader, envelope.body is structured in the guard too, and the duration rule names the command-run interval. No wire contract value, example body or sender changed, so harness events already stored and the agent-stats parser (raidenyn/server-config) are unaffected.`
9. `Test- and contract-declaration change from head review round 4: the phase name is optional on input and defaults to other, the name list has one authoritative home, the versions examples use a distinct serializer time, and only the two versions example timestamps changed. No wire contract value (other than the example's send timestamp) or sender changed, so harness events already stored and the agent-stats parser (raidenyn/server-config) are unaffected.`
10. `Test- and guard-only change from head review round 5: the contract test compares the phase names with the reader's exported allowlist in both directions, and the guard requires the phase name list reference to be phaseReport.names. No wire contract value, example body or sender changed, so harness events already stored and the agent-stats parser (raidenyn/server-config) are unaffected.`
