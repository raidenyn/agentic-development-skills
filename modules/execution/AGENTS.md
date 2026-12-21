# execution

Owns the `project-conductor` and `task-run` skills and the conductor tool (`src/conductor/`).
The conductor is not a harness tool: it has no `tool.json`, gets no version bump and no `harness:update`, and is installed into T3 by `node modules/execution/skills/project-conductor/assets/conductor/cli.mjs install`.

<!-- modules:generated -->
<!-- /modules:generated -->
