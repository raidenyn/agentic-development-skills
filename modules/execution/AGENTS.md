# execution

Owns the `project-conductor` and `task-run` skills and the conductor tool (`src/conductor/`).
The conductor is not a harness tool: it has no `tool.json`, gets no version bump and no `harness:update`, and is installed into T3 by `node modules/execution/skills/project-conductor/assets/conductor/cli.mjs install`.

<!-- modules:generated -->
- Uses: `superspec-guards`, `hooked-rules`, `hook-runtime`
- External: `superspec`
- Offers api: none
- Offers contracts: none
- Extension points: none
- Tools: `conductor` (skill `project-conductor`)
- Specs: `conductor-workflow`, `conductor-rules`, `conductor-tick`, `conductor-phase-stop`, `board-onboarding`, `task-run-thread`, `head-review-coverage`
<!-- /modules:generated -->
