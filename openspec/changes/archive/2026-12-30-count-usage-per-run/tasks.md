## 1. Shared usage module

- [x] 1.1 Add `modules/hook-runtime/api/lib/usage.mts` with its types: entry validation, ledger parsing, Claude Code transcript and `cost-state` reading, and sums; offer it in `module.json` and copy it into `hook-runtime` and `conductor`. Outcome: unit tests cover repeated lines, forked copies, synthetic messages, invalid counts and partial cost, and `pnpm run check:modules` passes. (evidence: usage.test.mts 11/11 and check:modules at 223ed314)
- [x] 1.2 Add the ledger writer `modules/hook-runtime/src/hook-runtime/lib/usage-ledger.mts` (`recordUsage`, `claimSession`, `pruneUsage`). Outcome: unit tests show that a second recording appends nothing, `session.json` is never rewritten, a failed append returns no entry, and only folders older than 90 days are deleted, never the starting session's own. (evidence: usage-ledger.test.mts 9/9 at af7d8aac)

## 2. Event contract

- [x] 2.1 Add `usageRecords` in the hook runtime, the `harness.usage` entry in `contract.json`, its examples and index rows, and the contract README. Outcome: `tests/unit/harness-contract.test.mts` passes with cases for both sources, both hosts, a subagent, and a present and an absent cost. (evidence: harness-contract.test.mts 3/3 and usage-event.test.mts 2/2 at 4484a79c)

## 3. Capture on the hosts

- [x] 3.1 Record and send usage on Claude Code after the hook's output was written. Outcome: an integration test runs the built hook for `Stop` and `SubagentStop` and finds the ledger lines and the received records; one with an unwritable ledger finds no request and an unchanged output. (evidence: telemetry.test.mts 27/27 and claude-usage.test.mts 5/5 at ea8f3f04)
- [x] 3.2 Record and send usage on OpenCode from the step events. Outcome: adapter tests cover a root, a child, reasoning tokens, an interrupted execution, a title after the turn end and a foreign session. (evidence: opencode-adapter.test.mts 157/157 and opencode-usage.test.mts 6/6 at 2821a0d6)
- [x] 3.3 Prune old ledger folders at a root session start on both hosts, and bump the version in `tool.json`. Outcome: a test on each host shows the call at a root start and none after a compaction or for a subagent. (evidence: prune integration tests on both hosts at c6d4e6a1)

## 4. Roll-up at settle

- [x] 4.1 Write `phaseStartedAt` in the whole-mark command of `run-mark.md` and describe the field. Outcome: the run-mark integration test finds the time after a write, and the same value after a hand-off. (evidence: run-mark.test.mts 10/10 at d92f46fd)
- [x] 4.2 Add `readDir` to `Deps` and `modules/execution/src/conductor/lib/usage-notes.mts`, which reads the ledger of a worktree and formats the notes. Outcome: unit tests cover every scenario of the "Settle reports the usage of the run" requirements that needs no settle, and `pnpm run build` passes. (evidence: usage-notes.test.mts 9/9 and build at d92f46fd)
- [x] 4.3 Call it from Settle. Outcome: settle tests show the notes for `done` and `cancelled`, none for a thread that was not settled, and an unchanged outcome when the read fails. (evidence: settle.test.mts 37/37, typecheck and lint at 7dc13979)

## 5. Documentation and proof

- [x] 5.1 Describe the event in the telemetry skill's `SKILL.md` and `events.md`, how to read usage in `metrics.md`, the ledger and its limits in the hook-runtime skill, and the roll-up in `board-thread.md`. Outcome: the telemetry skill's unit test and `node scripts/skills.mts validate` pass. (evidence: telemetry skill test 16/16 and skills validate at d58feced)
- [x] 5.2 Prove it on the real hosts: install the built tools in a scratch repository and run one short session with a subagent on Claude Code and one on OpenCode. Outcome: the ledger totals equal the host's own totals (transcripts on Claude Code, the `session_v2` rows on OpenCode, which include titles), noted in `apply.md` with the host versions. (evidence: ledger equals the transcripts on Claude Code 2.1.358 and session_v2 on OpenCode 2.7.0, at 4a4efe55)
- [x] 5.3 Acknowledge the contract change with the note from "Decided without you", and run `pnpm run check`. Outcome: both pass. (evidence: acknowledged and pnpm run check passes at 4a4efe55)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
