## 1. Record and notice

- [x] 1.1 Add `lib/session-folder.mts` with the folder name rule and the cached common-dir lookup of `usage-ledger.mts`, and use it there. Outcome: the usage ledger's unit tests pass unchanged. (evidence: usage ledger unit tests 26/26 pass unchanged at abd08569)
- [x] 1.2 Add `lib/started-calls.mts` with its types: build, write, remove, close a turn, read, take and prune. Outcome: unit tests cover the recorded kinds, the 200-character line, file mode, a broken file, two takers, a turn end's time limit, the 90 days and a folder that cannot be written. (evidence: started-calls.test.mts 9/9 at d367463a)
- [x] 1.3 Add `lib/unknown-calls.mts` with the notice and the event records. Outcome: unit tests fix the notice text for one call, a subagent's call and 12 calls, and the records without any input. (evidence: unknown-calls.test.mts 5/5 at 50ef336d)

## 2. Event contract

- [x] 2.1 Add `harness.unknown_call` to `contract.json`, its examples and index rows, and the contract README. Outcome: `tests/unit/harness-contract.test.mts` passes with cases for all three hosts, kinds and both `reported_by` values. (evidence: harness-contract.test.mts 3/3 and harness-contract check at 52e312d1)

## 3. Hosts

- [x] 3.1 Record and close calls in `lib/hook-entry.mts` for Claude Code and Codex. Outcome: integration tests on the built entries show a record after an allowed call with and without handlers, none after a deny or an armed failure, its removal before a `tool.after` handler runs, and its removal when the event's `cwd` is in another repository. (evidence: unknown-calls.test.mts 14/14 and entry tests at f8444388)
- [x] 3.2 Recover at a root session start in `lib/hook-entry.mts`, with the Claude Code version rule in its adapter. Outcome: integration tests show the notice on Codex and on an unknown Claude Code version, none for a root call on 2.1.358, one for a subagent's call there, the event at the receiver, and no second notice. (evidence: unknown-calls.test.mts 23/23 and entry tests at 2b5aac6c)
- [x] 3.3 Record, close and recover on OpenCode. Outcome: adapter tests show a restarted server's notice at the next `context` hook, no notice after a plugin reload, a queued turn end that keeps the next round's call, a turn end that keeps an earlier process's call, and the event at the receiver. (evidence: opencode-adapter.test.mts 170/170 at f32e3dca)

## 4. Documentation and proof

- [x] 4.1 Describe the event in the telemetry skill and the records, the notice and its limits in the hook-runtime skill, and bump `tool.json` to 0.14.0. Outcome: the telemetry skill's unit test, `node scripts/skills.mts validate` and `node scripts/skills.mts scan` pass. (evidence: telemetry skill test 16/16, skills validate and scan at c024543c)
- [x] 4.2 Prove it on real hosts with the built tool in a scratch repository: kill Claude Code and OpenCode during a shell call and resume. Outcome: the OpenCode agent quotes the notice, Claude Code has no second notice, and both send the event to a local receiver, noted with the host versions in `apply.md`. (evidence: kill and resume runs on Claude Code 2.1.358 (KILL, TERM) and OpenCode 2.6.7 at d0a831a7)
- [x] 4.3 Acknowledge the contract change with the note from "Decided without you", and run `pnpm run check`. Outcome: both pass. (evidence: harness-contract check and pnpm run check exit 0, 723 tests at d0a831a7)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
