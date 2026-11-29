## Why

All 835 Node tests run as one slow suite, about 75 s. Most spawn git, a shell, Biome or a built CLI even when
the code under test does not need one, so every edit waits on the whole suite or on nothing. The tests are
untyped-ish `.mjs` files checked with `strict: false`, and they test the built output rather than the source.
Splitting fast in-process unit tests from real-tool integration tests, all in strict TypeScript, gives a
seconds-long edit loop and type errors in tests caught at check time (issue #91).

## What Changes

**Test layout**
- From: every test in `tests/agent-harness/*.test.mjs` plus `scripts/test-*.mts`, run by one `pnpm test`.
- To: unit tests as `*.test.mts` next to their source under `src/`, `scripts/` and `tests/support/`; integration tests under
  `tests/integrations/`. `pnpm run test:unit`, `pnpm run test:integration`, and `pnpm test` runs both.
- Reason: a fast suite for edits, a full suite for turn end and CI.
- Impact: non-breaking for users of the skills; every test file is moved or rewritten.

**Unit-test guard**
- A preload makes a unit test fail when it starts an outside program. Unit tests use in-process fakes
  (fake OpenCode server, recorded payloads, fake git lookup, fake clock).

**Strict type check of tests**
- From: `tests/**/*.mjs` checked with `checkJs` and `strict: false`.
- To: every test `.mts` file checked in strict mode by `pnpm run typecheck`; helpers and fakes typed against
  the real interfaces.

**Shared imports by real path**
- From: `src/<tool>/**` imports shared files as if they sat in the tool folder (`./state.mts`), resolved only
  by `tsconfig` `rootDirs`; plain Node cannot load the source.
- To: shared files are imported by their real path under `src/shared/`; the build rewrites those specifiers
  to the in-tool emitted file. `rootDirs` is removed. Emitted files do not change.

**Injectable git lookups**
- The git calls that only locate the repository, git dir or common dir, or check for a work tree
  (`state.mts`, `opencode-adapter.mts`, the three CLIs) go through a swappable lookup that also reaches
  handler workers; `claude.mts` is already injectable through `spawn`. The supervisor finds its worker
  entry from source too. With nothing injected they behave as today. Tool versions are bumped.

**Tests never ship**
- The build skips `*.test.mts` and test-only helpers under `src/`; a test proves none reaches
  `skills/*/assets/` or `.agents/harness/`.

**Node 24 minimum for shipped tools** — **BREAKING** for target repos on Node 22
- From: the copied tools promise Node 22.0.0, tested by a no-install CI job on 22.0.0.
- To: they require Node 24; a no-install CI job runs the tool tests on Node 24.0.0, the rest runs on
  `.nvmrc`. The install check says Node 24. Repo scripts stay on `.nvmrc` (semantic-release needs ≥26.13).
- Reason: Node 22.0.0 cannot run `.mts` tests; the user chose to raise the minimum instead of keeping a
  stripped copy.

**Verify gate**
- An edit of a `.mts`/`.mjs` file under `src/`, `scripts/` or `tests/` also runs the unit suite; turn end
  still runs `pnpm run check`.

## Capabilities

### New Capabilities
- `node-test-suites`: the unit and integration suites — where each lives, what a unit test may use, the
  no-spawn guard, the commands, strict typing of tests, and that tests never ship.

### Modified Capabilities
- `code-quality-checks`: the type check covers tests strictly; `@types/node` major 24; the Node 22 scenario
  is replaced; the verify edit trigger runs the unit suite; CI runs the tool tests on Node 24.0.0.
- `harness-source-build`: shared files are imported by real path and rewritten; `*.test.mts` is not emitted;
  emitted files run on Node 24; the Node 22 scenario is replaced.
- `harness-tool-install`: copied tools run on Node 24 or newer; the install check requires Node 24.
- `node-package-management`: the no-install job moves from Node 22.0.0 to 24.0.0; the release-rule test
  scenario names its new file.

## Impact

- Code: `src/**` imports of shared files, `scripts/build.mts`, `scripts/verify.mts`, `src/shared/lib/state.mts`,
  `src/hook-runtime/lib/supervisor.mts`, `src/hook-runtime/lib/opencode-adapter.mts`, the three `cli.mts`, `src/shared/lib/install.mts`
  (Node check), the three `tool.json` versions, regenerated `skills/*/assets/` and `.agents/harness/`.
- Tests: all of `tests/agent-harness/` and `scripts/test-*.mts` move or are rewritten.
- Config: `package.json`, `tsconfig.json`, `tsconfig.tests.json` (replaced by a temporary `tsconfig.legacy.json`, both deleted), `biome.json`, `.github/workflows/validate.yml`,
  `@types/node` in `pnpm-lock.yaml`.
- Docs: AGENTS.md, README.md, `.agents/hooked-rules/repo-harness-tools.md`, the Node lines in
  `skills/agent-harness-hook-runtime/SKILL.md` (21, 167).
- Python tests: unchanged.
