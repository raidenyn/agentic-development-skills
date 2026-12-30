## 1. Waiting children

- [x] 1.1 Two recorded job events are fixtures, and tests of the adapter cover every scenario of "waiting children on OpenCode", "effect of waiting on OpenCode" and "Turn end finishes while the child waits"; the ones that need the new behaviour fail on the present code. (evidence: opencode-adapter.test.mts 150/150 and hook-runtime unit tests at 768b1631)
- [x] 1.2 The bookkeeping follows the host's subagent job, those tests pass, and every earlier OpenCode adapter test passes unchanged. (evidence: opencode-adapter.test.mts 150/150 and hook-runtime unit tests at 768b1631)

## 2. Code Mode and the verified version

- [x] 2.1 A unit test pins an `execute` call as kind `other` with its source in `input.code`, and an adapter test pins that a deny of it reaches the host. (evidence: adapter 151/151, cli-runtime 18/18, unit and skills validate at 09a35e4c)
- [x] 2.2 The adapter declares 2.7.0, `capabilities` prints it, and the header and the comments that name a version agree with it. (evidence: adapter 151/151, cli-runtime 18/18, unit and skills validate at 09a35e4c)
- [x] 2.3 The skill `agent-harness-hook-runtime` names 2.7.0, explains waiting children and `backgroundIds`, and states the Code Mode decision with the host permissions; the comment of `backgroundIds` in `handler.types.mts` agrees. (evidence: adapter 151/151, cli-runtime 18/18, unit and skills validate at 09a35e4c)
- [x] 2.4 `version` in the tool's `tool.json` is 0.11.1. (evidence: adapter 151/151, cli-runtime 18/18, unit and skills validate at 09a35e4c)

## 3. Live proof on OpenCode 2.7.0

- [x] 3.1 The probe of `probe/` runs against the built runtime on 2.7.0: a waiting child is listed at the root's turn end with and without a compaction, a continued child launches with `background: true`, and the interrupted, cancelled, blocked, persistent and nested cases end with nothing listed. The timelines' turn ends are added to `spike.md` under "After the fix". (evidence: the 11 probe scenarios in spike.md "After the fix" at e3044365)
- [x] 3.2 `pnpm run check` passes. (evidence: pnpm run check exit 0 at e3044365)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
