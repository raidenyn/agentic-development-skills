# Held-out results: skill-authoring

## 2026-12-30: 518e9fb4 against v7.1.1

- Host and model: Claude Code 2.1.358, claude-opus-5-6, effort medium; limits of 15 minutes and 3 USD per run
- Set: tasks.md at 52565d23, 3 tasks, 1 run per task and arm
- Commits named here: those of pull request #256, which was squashed into main
- Last entry: none

One run per task and arm: an indication, not a measurement. All arms scored the same, so this set could not tell them apart.

| Bucket          | New | Previous | None | new − previous | new − none |
| --------------- | --- | -------- | ---- | -------------- | ---------- |
| create a skill  | 1/1 | 1/1      | 1/1  | 0 points       | 0 points   |
| check skills    | 1/1 | 1/1      | 1/1  | 0 points       | 0 points   |
| measure a skill | 1/1 | 1/1      | 1/1  | 0 points       | 0 points   |
| Total           | 3/3 | 3/3      | 3/3  | 0 points       | 0 points   |

| Task                    | Arm      | Passed | Skill loaded | Scored by                         |
| ----------------------- | -------- | ------ | ------------ | --------------------------------- |
| create-telemetry-skill  | new      | yes    | yes          | command                           |
| create-telemetry-skill  | previous | yes    | yes          | command                           |
| create-telemetry-skill  | none     | yes    | no skill     | command                           |
| split-conductor-skill   | new      | yes    | no           | command                           |
| split-conductor-skill   | previous | yes    | no           | command                           |
| split-conductor-skill   | none     | yes    | no skill     | command                           |
| read-commits-skill-eval | new      | yes    | yes          | reviewer (claude-opus-5-6, blind) |
| read-commits-skill-eval | previous | yes    | no           | reviewer (claude-opus-5-6, blind) |
| read-commits-skill-eval | none     | yes    | no skill     | reviewer (claude-opus-5-6, blind) |

Runs not counted: none
Decision: none needed
Outdated by c47d167d and 0be9beac: the reference's steps for preparing the copies, counting runs and noting a loaded skill were made more exact; the next eval measures that text.
