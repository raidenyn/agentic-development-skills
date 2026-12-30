# AGENTS.md

This repo publishes Agent Skills, grouped into modules. Each skill lives in `modules/<module>/skills/<name>/` and is listed once in `.claude-plugin/marketplace.json`. A module's `module.json` declares its contract (uses, offers, specs, tools); `pnpm run check:modules` fails on a crossing it does not allow, and `node scripts/modules.mts map` regenerates each module's `AGENTS.md` block after a manifest changes. Tools are source under `modules/<module>/src/<tool>/`, and `pnpm run build` writes the installable skills to the gitignored `dist/`; nothing built is committed. A module ships a hook-delivered rule as `modules/<module>/rules/<name>.md`. `.agents/harness/` is an installed release, changed only by `node scripts/harness-pin.mts <version>`. For any where/why/which question, run `repo-search -- "<the words the code uses>"` first; use `grep` for exact identifiers and strings, YAML/CI workflows, and extensionless files, or when repo-search is missing or prints the weak-query warning.

## Modules

- `modules/telemetry/` — Records harness events through OpenTelemetry and owns the harness event contract every tool emits against.
- `modules/hook-runtime/` — Wires agent hooks for Claude Code, OpenCode and Codex CLI and offers the install, config and state code every harness tool shares.
- `modules/verify-gate/` — Runs the repository's verify command on agent edits, ticked tasks and turn end, and blocks the agent while it fails.
- `modules/rule-engine/` — Runs hook-delivered rules and the guards that plug-in tools bring: delivery at a skill or command, command gates, and turn-end stops.
- `modules/hooked-rules/` — Ships the generic rules any repository can enable in the rule engine: push only after verify, search first and a read-only harness folder.
- `modules/commits/` — Checks commit messages and pull request titles against Conventional Commits.
- `modules/instruction-files/` — Checks a repository's agent instruction files (AGENTS.md, nested node files, CLAUDE.md, scoped rules) in CI or by hand.
- `modules/superspec-guards/` — Guards the Superspec workflow in an agent session: the OpenSpec stop reminder and the writable-child guard.
- `modules/planning/` — Turns a feature into an RFC, milestones and PR-sized tasks, and publishes those tasks to a tracker.
- `modules/execution/` — Runs board tasks unattended: the project conductor, its tool and the task-run protocol around OpenSpec.
- `modules/skill-authoring/` — Creates skills from a template, checks skill folders against the Agent Skills conventions, scans them for security risks and describes how to measure a skill on held-out tasks, in any repository.
- `modules/onboarding/` — Audits a repository's agent harness and sets up its tools and Superspec, so it may name and install every other module.

## Conventions

They keep every skill loadable by any agent, by claude.ai and by the Skills API, and let an agent tell from the description alone when to load it. `node scripts/skills.mts validate` enforces them in CI; the two marked "warns" are reported but do not fail.

- Folder name, frontmatter `name` and marketplace plugin `name` are identical: lowercase `a-z`, `0-9` and single hyphens, at most 64 characters, and not a name Claude Code reserves for plugins (such as a `claude-` or `anthropic-` prefix; `RESERVED_*` in `modules/skill-authoring/api/lib/conventions.mts` has the full list).
- Marketplace entry `source` is `./modules/<module>/skills/<name>`, or `./groups/<name>` for a group. Every skill has exactly one entry, and every other entry is a group.
- A skill's `category` names its group, and the group's `groups/<name>/.claude-plugin/plugin.json` lists exactly those skills.
- `description` is required, at most 1024 characters, no `<` or `>`. Start it with "Use when" and name the triggers, because it decides when an agent loads the skill.
- Keep frontmatter to spec keys (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`). Every skill here has `license: MIT`, the repository's licence. Claude Code-only keys work there but are rejected by claude.ai and the Skills API (warns). Declare what a skill's bundled scripts do (`process`, `network`, `write`, `credentials`) in `metadata.capabilities`; `node scripts/skills.mts scan` checks it, with other security risks, on the built skills.
- Keep `SKILL.md` under about 500 lines, so it fits an agent's context; move long material to `references/` and link it (warns).
- Never add `version` to `.claude-plugin/marketplace.json`: users get versions only from published releases, through the generated Pages marketplace.

## Workflow
0. Run `node scripts/skills.mts install-hooks` once per clone; commits and PR titles must follow Conventional Commits (`feat:`, `fix:`, `docs:` …).
1. `node scripts/skills.mts new --module <module> <name> "<description>"`, then write the skill (the `skill-authoring` skill explains the conventions), run `node scripts/modules.mts map` and add the skill to its group's table in `README.md`.
2. `node scripts/skills.mts validate`, `node scripts/skills.mts scan`, `claude plugin validate .` and `pnpm run check` must all pass (`pnpm install --frozen-lockfile` first; pnpm is the only package manager). `pnpm run test:unit` is the fast loop; `pnpm run check` runs everything.

## Node code

- **Shipped tools** are strict TypeScript in `modules/<module>/src/<tool>/`; a module offers shared code in its `api/`, and each tool's entry in `module.json` lists the `api/` files copied into it. `pnpm run build` bundles each tool into `dist/skills/<skill>/assets/<tool>/`, which a release publishes in its built tag. Never edit `dist/` or `.agents/harness/` by hand.
- After changing a tool: bump `version` in `modules/<module>/src/<tool>/tool.json` once per pull request; `.agents/harness/` picks the change up only when `node scripts/harness-pin.mts <version>` pins a release that has it. Source uses erasable syntax only. Put type-only declarations in `*.types.mts` or inside a type; a comment above a type ships orphaned.
- **Repo scripts** are `.mts` in `scripts/`, run by Node 26 without a build. Unit tests are `*.test.mts` next to their source (a module's `src/` and `api/`, `scripts/`, `tests/support/`) or in a module's `tests/unit/`; they start no outside program (the `--import` preload blocks it) and run with `pnpm run test:unit`. Integration tests live in `modules/<module>/tests/integration/`, or in `tests/integrations/` when they span modules, and run with `pnpm run test:integration`. Every test is a strict `.mts`; the shipped tools' tests use only Node built-ins and run on Node 24.0.0 in CI.
- Tests never assert on wall-clock time: inject the clock (`tests/support/clock.mts`), or, for a spawned hook no test can hand one, preload `tests/support/test-clock.mts`; a per-test timeout or `until` is a hang guard only.
- Biome lints and formats, Markdown included; `pnpm run format` applies it. `noNonNullAssertion` is off because `!` keeps the typed build byte-identical, and `noExplicitAny` is off because `any` marks host and JSON boundaries on purpose (strict `tsc` still rejects implicit `any`). Use `any` only there. Biome fails a function over a cognitive complexity of 15 or 80 lines; a file with a higher limit under `overrides` in `biome.json` is legacy, and its limit only goes down; an override is at most 20, and there is no length override.
- Agent hooks run `node scripts/verify.mts` on edits, ticked tasks and turn end (`.agents/harness/`), so a broken tree is caught while the agent still has the context to fix it. It runs only the checks the changed files can affect and skips what already passed on unchanged content (`VERIFY_NO_CACHE=1` turns that off). It runs no integration test: CI runs them on the pull request, and `pnpm run test:integration` or `pnpm run check` runs them here. Run the gate by hand with `node .agents/harness/verify-gate/cli.mjs run`. A new gate needs a row in `tests/gate-inventory.md`; a unit test fails without one.

## Hook-delivered rules
<!-- hooked-rules:begin -->
- Conventional Commits for commits and PR titles — .agents/harness/commits/rules/commit-types.md
- In a conductor run, hand off the phase before you stop; see task-run. — .agents/harness/conductor-guards/rules/conductor-run.md
- Never edit .agents/harness/: it is an installed release of the tools — .agents/harness/hooked-rules/rules/harness-read-only.md
- Ready and merge need a Head review line that covers the PR head — .agents/harness/conductor-guards/rules/head-review-ready.md
- Push only after verify passed for the current tree — .agents/harness/hooked-rules/rules/push-verified.md
- Functions have lint-enforced complexity and length limits: write small single-purpose functions, never suppress or raise a limit — .agents/hooked-rules/repo-function-size.md
- Harness event contract: tell the user what a change may break before acknowledging; non-additive changes raise event.version — .agents/hooked-rules/repo-harness-event-contract.md
- Harness tools: source in modules/, bump tool.json, never edit dist/ or .agents/harness/ — .agents/hooked-rules/repo-harness-tools.md
- Release bump: feat is minor, ! or BREAKING CHANGE is major, the rest patch; PR titles have at most 92 characters — .agents/hooked-rules/repo-release-bump.md
- Search: repo-search first for where/why; grep for exact strings, YAML and extensionless files — .agents/harness/hooked-rules/rules/search-first.md
- After apply and at a stop before finalize, reread openspec instructions apply; read this file then if it was not. — .agents/harness/superspec-guards/rules/superspec-finalize.md
- Superspec: before each step reread its instructions; decide by openspec/decision-policy.md — .agents/hooked-rules/superspec-reminder.md
<!-- hooked-rules:end -->
