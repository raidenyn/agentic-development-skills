# execution

Owns the `project-conductor`, `task-run` and `agent-harness-conductor-guards` skills and the conductor tool (`src/conductor/`).
The conductor is not a harness tool: it has no `tool.json`, gets no version bump and is not installed under `.agents/harness/`; it is installed into T3 by `node <skill>/assets/conductor/cli.mjs install`, where `<skill>` is `dist/skills/project-conductor` in this checkout after `pnpm run build`.
The `conductor-guards` tool (`src/conductor-guards/`) is a `rule-engine` plug-in: the conductor stop, the foreground check and the `head-review` proof and command. Its `rules/` ship the conductor-run and head-review rules.

<!-- modules:generated -->
- Uses: `superspec-guards`, `rule-engine`, `hook-runtime`
- External: `superspec`
- Offers api: none
- Offers contracts: `contracts/board-tasks/`
- Extension points: none
- Tools: `conductor` (skill `project-conductor`), `conductor-guards` (skill `harness-setup`)
- Specs: `conductor-workflow`, `conductor-rules`, `conductor-tick`, `conductor-phase-stop`, `board-onboarding`, `task-run-thread`, `head-review-coverage`
<!-- /modules:generated -->
