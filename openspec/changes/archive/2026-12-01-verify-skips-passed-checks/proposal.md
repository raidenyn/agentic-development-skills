## Why

The verify gate runs on every edit and turn end, and a turn end on a branch took 60 to 90 seconds. The
gate's changed list holds every path that differs from the merge base, so every turn end reran each
test that any of the branch's changes reaches, even when nothing it depends on changed since it last
passed. The unit suite took about 6 s, mostly per-file process start-up, and `node scripts/build.mts
--check` took 8.5 s because it spawned Biome once per emitted module.

## What Changes

**Pass record**
- From: A turn end runs every check the gate's changed list selects.
- To: `scripts/verify.mts` records, per test file, linted file and check, the content snapshot it
  passed on, in `<git common dir>/verify-cache/`. A later run skips a unit when the paths that changed
  since its pass would not select it under the existing selection rules. A unit with no record falls
  back to the gate's changed list. Outside a git work tree nothing is recorded and the behaviour is as
  before.
- Reason: Never run a check again on content it already passed on.
- Impact: Non-breaking. A full run now runs `pnpm run check` as its parts, so each can be skipped.

**Unit runner**
- From: `test:unit` starts one Node process per test file.
- To: `scripts/unit-tests.mts` packs the files into one isolation-free process per core, balanced by
  the duration each took last time, with a shared compile cache. The full unit suite runs in under 3 s.
- Impact: Non-breaking. Unit test files share a process, so a file must not leak global state.

**Build format cache**
- From: The build formats every module with its own Biome process.
- To: Biome's output is cached under `node_modules/.cache/build-format`, keyed by the input, the path,
  `biome.json` and the Biome install. A warm build check takes about 0.4 s.

Out of scope: making the integration suite itself faster; most of its CPU is the shipped tools' own
git, worker and process calls.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `code-quality-checks`: the verify command skips checks that already passed on content that would not select them.
- `node-test-suites`: `test:unit` runs through the unit runner.
- `harness-source-build`: Biome formatting is cached.

## Impact

`scripts/verify.mts`, `scripts/affected.mts`, new `scripts/verify-cache.mts`, `scripts/verify-reporter.mts`
and `scripts/unit-tests.mts`, `scripts/build.mts`, `package.json`, and two unit test files whose lock
window tests now run side by side.
