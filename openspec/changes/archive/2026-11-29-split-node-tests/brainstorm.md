## Design Summary

Issue #91. Today every Node test runs in one suite: 835 tests, about 75 s, mostly `.mjs` files in
`tests/agent-harness/` that import the built `.mjs` under `skills/*/assets/`. Most of them spawn git,
a shell, Biome or a built CLI even when the code under test does not need one.

Split them:

- **Unit tests** are `*.test.mts` files next to the module they test (`src/**`, `scripts/**`). They import
  the `.mts` source directly, in process. They may use Node itself (fs, temp folders, `worker_threads`,
  timers through the fake clock) and in-process fakes of outside tools and APIs (the fake OpenCode server,
  recorded Claude Code payloads, a fake git lookup). They must not start any outside program. A guard
  preload enforces that.
- **Integration tests** live under `tests/integrations/`. They use real git, sh, Biome and spawned CLIs,
  with no mocks or as few as possible. They import the same `.mts` source and spawn `node src/<tool>/cli.mts`.
  Only tests whose subject is the build output (the build check, the vendored or installed copy) read
  `skills/*/assets/`.
- Every test is TypeScript and is type-checked strictly, like `src/`.

Things found while looking at the code that shape the design:

1. **The source cannot run as it is.** 38 relative imports under `src/<tool>/` name a file that is not
   there, such as `./state.mts` in `src/hook-runtime/lib/supervisor.mts`. The real file is
   `src/shared/lib/state.mts`. `tsc` finds it through `rootDirs`, and the build copies shared files into
   each tool, but Node, Vitest and Jest all fail (`ERR_MODULE_NOT_FOUND`). Fix: import shared files by
   their real path (`../../shared/lib/state.mts`), have the build rewrite those specifiers to the emitted
   in-tool path, and drop `rootDirs`. The emitted files stay byte-identical.
2. **Node 22.0.0 cannot run `.mts`.** Type stripping is on by default from Node 23.6 / 22.18. The user
   chose to raise the shipped tools' minimum to Node 24 and drop the Node 22.0.0 job.
3. **The build would ship colocated tests**, since `buildable()` in `scripts/build.mts` emits every
   `.mts` except `*.types.mts`. `*.test.mts` (and test-only helpers) must be excluded and a test must prove it.

## Alternatives Considered

### Alternative A: Preload that mirrors `rootDirs` at runtime
- **Approach**: keep the missing-file imports; a `--import` preload uses `module.registerHooks` to send an
  unresolved `src/<tool>/**/x.mts` to `src/shared/`.
- **Pros**: no source edits; small.
- **Cons**: source is still not runnable by plain Node, an editor or another runner; every test command
  needs the flag; the hack hides a real mismatch.
- **Why not chosen**: the user wants imports to work out of the box in any runner. Real-path imports fix the
  cause instead.

### Alternative B: Vitest (or Jest) instead of `node:test`
- **Approach**: onboard Vitest projects for unit and integration.
- **Pros**: watch mode, projects, nicer output, `vi.mock`.
- **Cons**: neither runner solves the shared-import problem by itself; Vitest needs Node 22.12 or newer;
  Jest has ESM, `.mts` and sandbox friction with real `worker_threads` and signals, and TypeScript 7 has no
  stable JS API for ts-jest. Every one of 31 test files would change runner API (`t.skip`, `t.mock`,
  `t.after`, `t.signal`, top-level `after`). Adds a sizeable dev dependency tree.
- **Why not chosen**: once imports are real paths, `node:test` runs `.mts` out of the box on Node 24 and 26
  with no new dependencies. The user confirmed `node:test`.

### Alternative C: Keep Node 22.0.0 coverage with a type-stripped copy
- **Approach**: integration tests import only built assets; CI strips them to `.mjs` on Node 26 and runs the
  copy on Node 22.0.0.
- **Pros**: keeps the existing compatibility promise tested.
- **Cons**: integration tests could not import source; an extra strip step and a rule for which imports are
  allowed.
- **Why not chosen**: the user does not need Node 22 and chose to raise the minimum to 24.

## Agreed Approach

Real-path shared imports (rewritten by the build), `node:test` for both suites, shipped tools require Node 24.

- `src/<tool>/**` imports a shared file as `../…/shared/lib/x.mts`; the build maps that specifier to the
  emitted in-tool file (`./x.mjs`) and keeps failing on any other cross-tool import. `rootDirs` goes.
- Unit tests: `src/**/*.test.mts`, `scripts/**/*.test.mts`. `pnpm run test:unit` runs them with a guard
  preload that fails a test that spawns a process or starts a `Worker` running something other than a
  repo module.
- Integration tests: `tests/integrations/**/*.test.mts` with their fixtures and helpers.
  `pnpm run test:integration`. `pnpm test` runs both.
- Shared test helpers become typed `.mts` modules; fakes are typed against the real interfaces
  (`RuntimeOptions`, `PluginOptions`, the git-lookup type).
- Git lookups that only locate things become injectable (decision 5 of the issue), with unchanged
  behaviour when nothing is injected; tool versions are bumped once.
- The verify gate runs the unit suite on an edit of a `.mts`/`.mjs` file under `src/`, `scripts/` or
  `tests/`; turn end still runs `pnpm run check`.
- Node 24 is the shipped minimum: `requireNode22` becomes a Node 24 check, SKILL.md and the specs say 24,
  CI tests on Node 24 and on `.nvmrc` (26). `@types/node` moves to major 24.

## Key Decisions

> Superseded in part by design.md: the Node 24 job runs only `test:tools`, pinned to 24.0.0 with no install
> (D8); one strict tsconfig plus a temporary `tsconfig.legacy.json` (D7).

- `node:test`, not Vitest or Jest (user confirmed).
- Shared files are imported by real path; the build rewrites them (user confirmed).
- Shipped tools require Node 24; the Node 22.0.0 job is replaced by a Node 24 job that runs both suites
  after `pnpm install --frozen-lockfile` (user confirmed raising to 24; running CI on 24 and 26 was
  proposed and accepted with it).
- Integration tests import `.mts` source and spawn `node src/<tool>/cli.mts`. Only tests about the build
  output or the installed copy use `skills/*/assets/` or `.agents/harness/`. (Proposed, user agreed.)
- One strict tsconfig for tests (`tsconfig.tests.json` extends the strict base); no `checkJs`.
- Python tests stay out of scope.

## Open Questions

- None blocking. The exact per-file unit/integration split is settled during implementation by the guard:
  a test that the guard rejects moves to `tests/integrations/`. The test count must not drop; any deletion
  or merge is listed in the PR.
