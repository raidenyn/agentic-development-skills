# OpenSpec × Superpowers Integration

> How the `superspec` schema, version 6, connects the two. Read it before changing the schema. The rules are in [schema.yaml](./schema.yaml).

OpenSpec governs the artifacts (what to build). Superpowers supplies the execution skills (how to build it). The integration is text only: the schema's `instruction` fields tell the agent which skill to run and what to override. Neither the skills nor the OpenSpec CLI is modified. The statements about skill behavior below were checked against Superpowers 7.0.2.

## Touch points

| Superpowers skill | Where | How it is reached |
|---|---|---|
| `superpowers:brainstorming` | `brainstorm` instruction | invoked |
| `superpowers:writing-plans` | `plan` instruction | invoked |
| `superpowers:using-git-worktrees` | apply step 1 | invoked |
| `superpowers:subagent-driven-development` | apply step 2a | invoked |
| `superpowers:executing-plans` | apply step 2b | invoked only without subagent support; it loads test-driven development itself and ends with a whole-branch review |
| `superpowers:test-driven-development` | inside apply | indirect: every plan task follows it; `executing-plans` loads it, and under 2a implementers follow it only when the task says to, so apply tells the executor to say so |
| `superpowers:requesting-code-review` | inside apply | indirect: both executors use its reviewer template for the whole-branch review (2a also reviews each task with its own prompt) |
| `superpowers:finishing-a-development-branch` | finalize escape hatch | invoked only there; apply tells the executors not to run it |

| OpenSpec skill | Where |
|---|---|
| `openspec-apply-change` | runs the apply phase |
| `openspec-verify-change` | `verify` instruction |
| `openspec-archive-change` | finalize ship flow |

## DAG and injection points

```text
brainstorm   ◄── superpowers:brainstorming
 ├──► design ─────────────┐
 └──► proposal            │
        └──► specs        │
               └──► tasks ◄┘
                      └──► plan     ◄── superpowers:writing-plans
                             └──► apply      ◄── openspec-apply-change
                                    │            superpowers:using-git-worktrees
                                    │            superpowers:subagent-driven-development
                                    │            (or superpowers:executing-plans)
                                    └──► verify     ◄── openspec-verify-change
                                           └──► finalize   ◄── openspec-archive-change
                                                               (escape hatch:
                                                                superpowers:finishing-a-development-branch)
```

- `tasks` requires `specs` and `design`, so the artifacts the apply phase depends on include `design`.
- `apply` is a node so that `verify` can require it; its instruction body is the top-level `apply:` block, which tracks `tasks.md`.
- The DAG checks only that files exist. Verify outcomes, the apply and verify loop and the ship flow are rules in the instructions.
- `proposal`, `design`, `specs`, `tasks`, `plan` and the head before ready (finalize step 9) are each reviewed by a separate reviewer, for a capped number of rounds. The rule is in the schema; the next section says how each host starts such a reviewer.

## Reviewer restriction

The schema asks for a separate reviewer that does not edit during the review rounds, and a writable child for the one fix after the cap. How each host starts them from inside a running session, with no restart and no file left in the worktree:

### Claude Code

- **Restriction**: none, trusted. Plan mode (`--permission-mode plan`) and the `Explore` and `Plan` agent types forbid edits but are best effort: Bash is still available to the `Explore` and `Plan` agent types, and a hard block (`--agents` with read-only `tools`) exists only at startup, so it cannot be used from a running session.
- **Read-only round** on a given model and effort: `claude -p "<review prompt>" --model <full model id> --effort <effort> --permission-mode plan`.
- **Writable fix**: `claude -p "<fix prompt>" --model <full model id> --effort <effort> --permission-mode acceptEdits --allowedTools "Bash(<needed commands>)"`.
- **Model and effort**: the nested CLI takes a full model id and `--effort`. The in-session Agent tool takes only the aliases `sonnet`, `opus`, `haiku` and `fable` plus `effort`, so it cannot pin an exact model id: use the nested CLI.
- **Run mark cell**: the instance is dropped and the rest maps to the flags, e.g. `claudeAgent/claude-sonnet-5-5#low` -> `--model claude-sonnet-5-5 --effort low`.
- **Needs**: the running session allows `Bash(claude:*)`.

### OpenCode

- **Restriction**: a hard block for a nested standalone child with `edit` and `bash` denied; the child keeps its read tool. The built-in `explore`, `general` and `plan` agents do not restrict writes: none, trusted for them.
- **Read-only round** on a given model and effort: `OPENCODE_CONFIG_CONTENT='{"agent":{"probe-reviewer":{"mode":"primary","permission":{"edit":"deny","bash":"deny"}}}}' opencode run --standalone --agent probe-reviewer -m <provider/model>#<variant> "<review prompt>"`. `--standalone` is required: without it the shared service ignores the config.
- **Writable fix**: `opencode run --agent build -m <provider/model>#<variant> "<fix prompt>"`. It runs without `--standalone`, so it writes only if the machine's config allows edit and bash.
- **Model and effort**: the `provider/model` part is pinned. The CLI accepts `#<variant>`, but its effect as effort is unconfirmed (effort: cannot confirm), so decide by the policy. The in-session subagent tool also takes `provider/model#variant` but cannot restrict.
- **Run mark cell**: the model id and effort become `-m <provider>/<model id>#<effort>`, the provider being the instance's provider; the trial passed `-m ollama-cloud/<model>#low` and did not exercise the mapping from a mark's instance name to the provider, nor the effect of `#<effort>` (cannot confirm).
- **Needs**: the running session allows bash to run `opencode`.

Where a host cannot pin the requested model or effort, decide by the policy.

## Borrowed logic

Part of the `finalize` instruction is adapted from `superpowers:finishing-a-development-branch`. The attribution, the upstream commit and when to port changes are at the end of that instruction in [schema.yaml](./schema.yaml).

## Related

- [schema.yaml](./schema.yaml): the schema
- [README.md](./README.md): purpose, usage and fork notes
- [templates/](./templates/): artifact templates
- [obra/superpowers](https://github.com/obra/superpowers): skill source
