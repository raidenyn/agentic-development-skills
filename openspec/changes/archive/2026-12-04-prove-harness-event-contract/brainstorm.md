## Design Summary

Input: task [#108](https://github.com/raidenyn/agentic-development-skills/issues/108) as rewritten by the owner
(2026-12, comment "Owner decision"). In this conductor run the task file is the design approval; the open
choices it names (contract form and path, testing tool, how the guard warns) are decided here by
`openspec/decision-policy.md`.

The change writes down what the code sends today for `harness.versions`, `harness.verify_run` and the
Verify phase report, proves every field and value against the real sending code, publishes one example
OTLP body per event and value for raidenyn/server-config#17, and adds a guard so that a change to the
contract, the examples or the contract tests cannot land without the agent telling the user what it may
break. Nothing that is sent changes.

Reconcile (Start steps 1 and 2), against `main` at `f599df7e`:

- Dependency #107 is closed. Its records are built in `src/verify-gate/lib/report.mts` (`runRecord`,
  `timeOf`), handed to the runtime by `withRecords`, posted by `src/hook-runtime/send.mts` through
  `postRecords` in `src/shared/lib/telemetry.mts`. `harness.versions` is built and posted by
  `reportSessionStart` in `src/hook-runtime/lib/versions.mts`. The phase line format is read by
  `src/verify-gate/lib/phases.mts` (`encodePhases`, `readPhases`), and this repository's verify command
  writes it through `scripts/verify-phases.mts`.
- Every starting point named by the task exists. The coverage matrix of attempt 1 is still at
  `.git/worktrees/fix-108-freeze-the-harn-1ec4055c23896d00/agent-harness/evidence-108/matrix.md` (common
  git dir) and lists the 19 unproved cells.
- Facts found that the task did not state, recorded for the pull request, none changing scope:
  - The code sends `time_source` (`host`, `receipt`, `receipt-late`), which the RFC field reference does
    not list.
  - `phases` entries are `phase:ms:ok` or `phase:ms:ok:cached` (with `cached` only when the line had it),
    names `build`, `test`, `lint`, `typecheck`, `other` (an unknown name becomes `other`), at most 32
    entries, `ms` capped at 86 400 000.
  - Every record also carries `timeUnixNano`, `body.stringValue` = the event name, the resource attribute
    `service.name` = `agent-harness` and the scope name `agent-harness`; integers are OTLP `intValue`
    strings, everything else `stringValue`.
  - `runRecord` does build a record for an aborted result (`status` `failed`, `exit_kind` `aborted`); the
    record is not sent because the worker that would send it is retired at the hook deadline. The
    absence test therefore runs through the built hook entry, as the existing integration test "worker
    retired at the hook deadline" does.

## Alternatives Considered

### Alternative A: Checked-in contract and example bodies, compared by `node:test`, guarded by an acknowledged fingerprint
- **Approach**: `contracts/harness-events/contract.json` states the contract; `contracts/harness-events/examples/`
  holds one exact OTLP JSON body per event and value. Unit contract tests build each body with the real
  record builders and `postRecords` (capturing the posted body) and deep-compare it with its example;
  integration contract tests post through the built hook entries to a recording receiver for the values
  only a real run produces. A repo script `scripts/harness-contract.mts check` fingerprints the contract,
  the examples and the contract tests against `contracts/harness-events/acknowledged.json` and compares
  the contract with the base branch; it runs in `pnpm run check` and in `node scripts/verify.mts` when
  those files change. A hooked rule tells agents what to say to the user.
- **Pros**: no new dependency; the examples are both the server-config fixtures and the snapshots, so one
  file cannot drift from the other; the fingerprint catches a rewritten test as well as a changed body.
- **Cons**: a hand-written comparison of the contract with the base branch; the fingerprint must be
  refreshed by a command on every acknowledged change.
- **Why chosen**: see Agreed Approach.

### Alternative B: A JSON Schema validator (Ajv) over the posted bodies
- **Approach**: write the contract as JSON Schema and validate posted bodies with a validator package.
- **Pros**: a standard, readable contract format.
- **Cons**: a new dependency, and the shipped tools' tests must use only Node built-ins (`AGENTS.md`);
  a schema checks shape, not that each value is actually produced, so the 19 cells still need their own
  tests; it gives no guard against a rewritten test.
- **Why not chosen**: adds a dependency for less than A proves.

### Alternative C: `node:test` snapshot files (`t.assert.snapshot`)
- **Approach**: snapshot each posted body with Node's built-in snapshot support.
- **Pros**: built in.
- **Cons**: snapshots are regenerated with one flag and nothing makes the agent say so; the generated
  file is not a clean per-value fixture server-config can copy.
- **Why not chosen**: the regeneration path is exactly the silent change the task forbids.

## Agreed Approach

Alternative A. The task asks to prefer what exists and to add a dependency only with agreement; A uses
`node:test`, the existing capturing-`send` pattern of `src/shared/lib/telemetry.test.mts` and the
recording receiver of `tests/integrations/verify-gate/telemetry.test.mts`. The examples double as the
shared records for server-config#17, which the task requires anyway.

## Key Decisions

- **Contract location and form.** `contracts/harness-events/` at the repository root: `contract.json`
  (machine-readable: envelope, per event every attribute with OTLP type, allowed values or value rule,
  presence rule, plus the phase file line format and the `phases` string format) and `README.md` (the
  same contract for people, how to consume the examples, how to acknowledge a change). `contract.json`
  is the single source; the README is prose and is not machine-checked.
- **Examples.** `contracts/harness-events/examples/<event.name>/<case>.json`, each the exact JSON body
  `postRecords` posts for one record, pretty-printed with two spaces and a final newline, built from fixed
  inputs (fixed `timeMs`, session id `ses-example`, host `claude-code` unless the case is about the host).
  `contracts/harness-events/examples/index.json` lists every case with the field and value it proves. One
  case per allowed value; `exit_kind` `aborted` has no example and is listed in the index as "never
  sent".
- **Testing tools.** `node:test` and `node:assert` only, no new dependency (decision policy: an open design
  choice that adds no dependency → decide). Unit tests: `src/shared/lib/harness-contract.test.mts` (runs on
  the shipped tools' Node 24 rule: built-ins only). Integration tests:
  `tests/integrations/verify-gate/contract.test.mts` and `tests/integrations/hook-runtime/` for the values
  that need a real run (`signal`, `spawn-error`, `timeout`, `aborted` absence, `task` trigger, a subagent
  `agent.id`, phase names and `cached` `0` from a real phase file, `build.config` from a real config).
- **Guard.** `scripts/harness-contract.mts` with `check` and `acknowledge`:
  - `check` fails when the sha256 over `contract.json`, every example and the contract test files differs
    from `acknowledged.json`, printing what changed and the instruction: tell the user that the change may
    break comparison with stored data and agent-stats parsing (raidenyn/server-config), then run
    `acknowledge` only after the user agreed.
  - `check` also compares `contract.json` with its version on the merge base with `origin/main`: a removed
    attribute or value, or a changed type or presence, fails unless `eventVersion` in the contract was
    raised; an added attribute or value passes once acknowledged.
  - `acknowledge --note "<what the user was told>"` rewrites `acknowledged.json` with the new fingerprint and
    the note.
  - It runs in `pnpm run check` and in `node scripts/verify.mts` (full units, and edits of the contract
    set), so the verify gate blocks the agent with that message.
  - `.agents/hooked-rules/repo-harness-event-contract.md`, gate-only (D4): a gate before the first
    `harness-contract.mts acknowledge` call, repeats the duty to tell the user.
  - Design D4 refines these points after the planning review; where they differ, D4 wins.
- **No tool code changes.** Only tests, the contract folder, a repo script and verify wiring change; no
  `src/<tool>/tool.json` bump and no `harness:update`, because no shipped file changes. If a test shows
  the code differs from the written contract, the task stops (task rule).

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — one new capability, `harness-event-contract`, and one modified,
  `code-quality-checks` (the guard joins `pnpm run check`).
- No breaking spec change: holds — adds requirements only; what is sent does not change.
- No migration: holds — no data, config or install migration.
- Small work (8 or fewer checkboxes): holds — expected 8 checkboxes.
- No sensitive area: holds — tests, a repo script and a hooked rule; no Ask or Stop row of the policy
  describes the planned work (no new dependency, no contract change).
Re-check: holds
Batched review: 5 rounds, clean

## Decided without you

- Review mode: batch (criteria).
- Re-check: holds
- Batched review: 5 rounds, clean
- Batched review findings fixed: round 1 (guard in `fullUnits`; `code-quality-checks` delta; gate before `acknowledge`; versions examples via `reportSessionStart`; `--base` override; shallow-CI skip; one `notSent` shape; receipt as default time; `harness.skills` fixture; timeout step; 19-cell gap file; single-file test commands; write mode justified), round 2 (index rows checked for truth; wire `event.version` tied to `eventVersion`; `contracts/` left unknown; `acknowledged.json` shape; guard script fingerprinted; block cases on turn-end; `notSent` rows; demo timing), round 3 (several index rows per file; `phases` row values; duty text on example failures; code-rename demo; fixtures fingerprinted), round 4 (gate-only rule; fixture edits via full checks; injectable git; absent rows without value; subagent test writes the file), round 5 lows (version check covers phase report and envelope; `<field>-<value>.json` names; one fixture list; re-acknowledge rule; Task 4 helpers).
- Contract and examples live under `contracts/harness-events/` (open choice of the task; policy: decide).
- No new testing tool: `node:test` with checked-in example bodies (open choice; policy: decide).
- The guard is a fingerprint plus base comparison in `scripts/harness-contract.mts`, run by `pnpm run check`
  and the verify command, with a hooked rule (open choice; policy: decide).
- The base comparison of the guard is skipped where `origin/main` cannot be read (CI's shallow checkout);
  the fingerprint still runs there. No CI workflow change (open choice; policy: decide).
- Attempt 1's plan (`freeze-harness-event-fields` on branch `fix/108-freeze-the-harness-event-field-names`)
  is not carried over: the owner rewrote the scope; only its coverage matrix is reused as input.
### Head review (PR #141)

- Reviewer routing: the run mark's cell `claudeAgent/claude-opus-5-5#medium` was not used; the repository's role routing put the review on the `reviewer` child (openai/gpt-6.2-sol, high effort). Cost if wrong: the review ran on a different model than the conductor's cell names.
- Round 1: 5 high, 2 low — guard shape validation, posted-value and envelope checks, verify cache, the host-time example, and the example inventory; plus the tools rule and README evidence. Fixed.
- Round 2: 4 high, 2 low — full contract shape, exact wire declarations, recursive inventory, and the docs-only verify path; plus the lock rule and PR evidence. Fixed.
- Round 3: 1 high, 3 low — structured timestamp/phase-line declarations, the guard's `envelope.body`, the duration wording, and PR evidence. Fixed.
- Round 4: 3 high, 1 low — optional phase input, an additive phase name, and a distinct serializer clock; plus evidence. Fixed.
- Round 5 (cap): 1 high, 2 low — compare the phase names with the reader's exported allowlist, require the `valuesFrom` target, and fix the README/evidence timestamps. Fixed after the cap by the controller (small review findings), with the unit, integration and full checks passing; outcome `capped`.

## Open Questions

None.
