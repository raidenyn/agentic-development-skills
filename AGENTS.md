# AGENTS.md

This repo publishes Agent Skills. Each skill lives in `skills/<name>/` and is listed once in `.claude-plugin/marketplace.json`.

For any where/why/which question, run `repo-search -- "<the words the code uses>"` first; use `grep` for exact identifiers and strings, YAML/CI workflows, and extensionless files, or when repo-search is missing or prints the weak-query warning.

## Conventions (enforced by `node scripts/skills.mts validate` in CI)

- Folder name, frontmatter `name` and marketplace plugin `name` are identical: lowercase `a-z`, `0-9` and single hyphens, at most 64 characters, not starting with `claude-` or `anthropic-`.
- Marketplace entry `source` is `./skills/<name>`. Every skill has exactly one entry, and every entry has a skill.
- `description` is required, at most 1024 characters, no `<` or `>`. Start it with "Use when" and name the triggers, because it decides when an agent loads the skill.
- Keep frontmatter to spec keys (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`). Claude Code-only keys work there but are rejected by claude.ai and the Skills API; the validator warns about them.
- Keep `SKILL.md` under about 500 lines. Move long material to `references/` and link it.
- Never add `version` to `.claude-plugin/marketplace.json`; release versions exist only in the generated Pages marketplace.

## Workflow

0. Run `node scripts/skills.mts install-hooks` once per clone; commits and PR titles must follow Conventional Commits (`feat:`, `fix:`, `docs:` …).
1. `node scripts/skills.mts new <name> "<description>"`
2. Write the skill. Add it to the Skills table in `README.md`.
3. `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` must all pass (`pnpm install --frozen-lockfile` first; pnpm is the only package manager). `pnpm run test:unit` is the fast loop; `pnpm run check` runs everything.

## Node code

- **Shipped tools** are strict TypeScript in `src/<tool>/` (files in `src/shared/` go into every tool that lists them in `src/build.json`). `pnpm run build` writes the committed `.mjs` under `skills/<skill>/assets/<tool>/`. Never edit `skills/*/assets/` or `.agents/harness/` by hand.
- After changing a tool: bump `version` in `src/<tool>/tool.json` once per pull request, then `pnpm run harness:update`, which rebuilds and refreshes this repo's installed copy and lock.
- `src/conductor/` is not a harness tool: it has no `tool.json`, gets no version bump and no `harness:update`, and is installed into T3 by `node skills/project-conductor/assets/conductor/cli.mjs install`.
- Source uses erasable syntax only. Put type-only declarations in `*.types.mts` or inside a type; a comment above a type ships orphaned.
- **Repo scripts** are `.mts` in `scripts/`, run by Node 26 without a build. Unit tests are `*.test.mts` next to their source under `src/`, `scripts/` and `tests/support/`; they start no outside program (the `--import` preload blocks it) and run with `pnpm run test:unit`. Integration tests live in `tests/integrations/` and run with `pnpm run test:integration`. Every test is a strict `.mts`; the shipped tools' tests use only Node built-ins and run on Node 24.0.0 in CI.
- Tests never assert on wall-clock time: inject the clock (`tests/support/clock.mts`), or, for a spawned hook no test can hand one, preload `tests/support/test-clock.mts`; a per-test timeout or `until` is a hang guard only.
- Biome lints and formats; `noNonNullAssertion` is off because `!` keeps the typed build byte-identical, and `noExplicitAny` is off because `any` marks host and JSON boundaries on purpose (strict `tsc` still rejects implicit `any`). Use `any` only there.
- Biome fails a function over a cognitive complexity of 15 or 80 lines; a file with a higher limit under `overrides` in `biome.json` is legacy, and its limit only goes down; an override is at most 20, and there is no length override.

Agent hooks run `node scripts/verify.mts` on edits, ticked tasks and turn end (`.agents/harness/`). It runs no integration test: CI runs them on the pull request, and `pnpm run test:integration` or `pnpm run check` runs them here; run it by hand with `node .agents/harness/verify-gate/cli.mjs run`, which follows the gate's changed list, so a worktree with no changes against `origin/main` runs nothing, while `node scripts/verify.mts` without `VERIFY_CHANGED_FILES` runs the full list. `scripts/verify.mts` skips each test file and check that already passed on content the changes since would not select again; each worktree keeps its record in `<git dir>/verify-cache/`, and `VERIFY_NO_CACHE=1` turns it off.

## Hook-delivered rules
<!-- hooked-rules:begin -->
- Conventional Commits for commits and PR titles — .agents/hooked-rules/repo-commit-types.md
- In a conductor run, hand off the phase before you stop; see task-run. — .agents/hooked-rules/repo-conductor-run.md
- Functions have lint-enforced complexity and length limits: write small single-purpose functions, never suppress or raise a limit — .agents/hooked-rules/repo-function-size.md
- Harness event contract: tell the user what a change may break before acknowledging; non-additive changes raise event.version — .agents/hooked-rules/repo-harness-event-contract.md
- Harness tools: bump tool.json, never edit assets, run harness:update — .agents/hooked-rules/repo-harness-tools.md
- Ready and merge need a Head review line that covers the PR head — .agents/hooked-rules/repo-head-review-ready.md
- Push only after verify passed for the current tree — .agents/hooked-rules/repo-push-verified.md
- Search: repo-search first for where/why; grep for exact strings, YAML and extensionless files — .agents/hooked-rules/repo-search-first.md
- After apply and at a stop before finalize, reread openspec instructions apply; read this file then if it was not. — .agents/hooked-rules/repo-superspec-finalize.md
- Superspec: before each step reread its instructions; decide by openspec/decision-policy.md — .agents/hooked-rules/superspec-reminder.md
<!-- hooked-rules:end -->
