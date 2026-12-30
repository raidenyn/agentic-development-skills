## Why

A skill is tuned on the task that motivated it, and nothing shows whether it helps on the tasks it will meet. RSIBench (arXiv 2612.41450) found that a gain on the motivating tasks does not predict the held-out ones: one model gained on its training tasks and lost 8.33 pp on held-out tasks of the same domain. `skill-authoring` tells an agent how to create and check a skill, but not how to find out, before a release, whether the skill changes what an agent does.

## What Changes

- `skill-authoring` gets an eval procedure: a handful of held-out repository tasks, run with the new skill, with its previous release and without it, scored by the repository's verify command or a reviewer, and reported as a difference per bucket.
- The procedure carries the rules that keep the number honest: tasks touched while writing the skill stay out, and a negative delta blocks the release or goes to the owner.
- The task set and the results are checked in under `agent-evals/skills/<skill>/`, so the next eval sees the last delta.
- The skill's description, its marketplace entry, its README row and the module's description name measuring a skill.
- The README's release steps say to look at the results before a release. Nothing in CI enforces it.
- A first, small eval of `skill-authoring` itself is run and checked in.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `skill-authoring`: the skill also describes a held-out eval with its rules and its checked-in result, and its description names measuring a skill.

## Impact

- `modules/skill-authoring/`: `SKILL.md`, a new `references/held-out-eval.md`, the unit test, `module.json` and the module map in `AGENTS.md`.
- `.claude-plugin/marketplace.json` and `README.md`.
- New folder `agent-evals/skills/skill-authoring/`.
- 9 agent runs on the owner's account for the pilot.
- No tool, script, workflow or dependency changes.
