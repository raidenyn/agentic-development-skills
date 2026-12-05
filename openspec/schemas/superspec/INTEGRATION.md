# OpenSpec × Superpowers Integration

> How the `superspec` schema, version 6, connects the two. Read it before changing the schema. The rules are in [schema.yaml](./schema.yaml) and the rule files in [rules/](./rules/).

OpenSpec governs the artifacts (what to build). Superpowers supplies the execution skills (how to build it). The integration is text only: the schema's `instruction` fields tell the agent which skill to run and what to override. Neither the skills nor the OpenSpec CLI is modified. The statements about skill behavior below were checked against Superpowers 7.0.2.

## Touch points

| Superpowers skill | Where | How it is reached |
|---|---|---|
| `superpowers:brainstorming` | `brainstorm` instruction | invoked |
| `superpowers:writing-plans` | `plan` instruction | invoked |
| `superpowers:using-git-worktrees` | apply step 1 | invoked |
| `superpowers:subagent-driven-development` | apply step 2a | invoked; its task reviews and whole-branch review follow the Apply reviews section of `rules/review.md` |
| `superpowers:executing-plans` | apply step 2b | invoked only without subagent support; it loads test-driven development itself and ends with a whole-branch review, which follows the Apply reviews section of `rules/review.md` and runs on a separate reviewer in place of its self-review |
| `superpowers:test-driven-development` | inside apply | indirect: every plan task follows it; `executing-plans` loads it, and under 2a implementers follow it only when the task says to, so apply tells the executor to say so |
| `superpowers:requesting-code-review` | inside apply | indirect: both executors use its reviewer template for the whole-branch review (2a also reviews each task with its own prompt); the Apply reviews section of `rules/review.md` chooses the reviewer and how it is started |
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
- `proposal`, `design`, `specs`, `tasks` and `plan` are reviewed by a separate reviewer by the review mode: one by one, or once together at `plan`; when the re-check at `tasks` switches a change to per-artifact, those written so far get one catch-up review together. The head before ready (finalize step 9) is reviewed in every mode. Each review runs for a capped number of rounds, then, when the cap is reached with a critical or high finding, any fix made after it gets one more read-only round, the check round. In apply, the executor's task reviews and whole-branch review run on the reviewer the same rule chooses (Apply reviews). The rule is in `rules/review.md`; the next section says how each host starts such a reviewer.

## Reviewer restriction

The Review rule in `rules/review.md` asks for a separate reviewer that does not edit during the review rounds (the check round after the cap is a read-only round like the others), and a writable child for the one fix after the cap. The writable fix's allowed commands never include `git` commands that change the repository; whatever the host, the Review rule checks the fix for stray writes before going on. A critical or high finding the check round leaves open stops for the owner, who appends `, cleared` to the stop entry to go on (at the head the PR stays a draft until then); clearing a stray-write or `fix failed` stop runs the check round, which may stop again. How each host starts them from inside a running session, with no restart and no file left in the worktree:

### Claude Code

- **Restriction**: none, trusted. Plan mode (`--permission-mode plan`) and the `Explore` and `Plan` agent types forbid edits but are best effort: Bash is still available to the `Explore` and `Plan` agent types, and a hard block (`--agents` with read-only `tools`) exists only at startup, so it cannot be used from a running session.
- **Read-only round** on a given model and effort: `claude -p "<review prompt>" --model <full model id> --effort <effort> --permission-mode plan`.
- **Writable fix**: `claude -p "<fix prompt>" --model <full model id> --effort <effort> --permission-mode acceptEdits --allowedTools "Bash(<needed commands>)"`. In the trial (the change `contain-opencode-writable-fix`), on a normal return or SIGTERM nothing the fixer started was left running. After a hard kill (SIGKILL) of `claude -p`, its shell commands keep running and can write; no setting tried stops this, and the stray-write check cannot see writes that land after the check has run.
- **Model and effort**: the nested CLI takes a full model id and `--effort`. The in-session Agent tool takes only the aliases `sonnet`, `opus`, `haiku` and `fable` plus `effort`, so it cannot pin an exact model id: use the nested CLI.
- **Run mark cell**: the instance chooses the host (table below). A `claudeAgent` cell drops the instance and maps the model id and effort to the flags, e.g. `claudeAgent/claude-sonnet-5-5#low` -> `--model claude-sonnet-5-5 --effort low`. An `opencode` cell goes to OpenCode's recipe below. Any other instance follows the any-host order of the table.
- **Needs**: the running session allows `Bash(claude:*)`, and bash to run `opencode` for a cell that goes to OpenCode.

### OpenCode

- **Restriction**: a hard block for a nested standalone child with `edit` and `bash` denied; the child keeps its read tool. The built-in `explore`, `general` and `plan` agents do not restrict writes: none, trusted for them.
- **Read-only round** on a given model and effort: `OPENCODE_CONFIG_CONTENT='{"agent":{"probe-reviewer":{"mode":"primary","permission":{"edit":"deny","bash":"deny"}}}}' opencode run --standalone --agent probe-reviewer -m <provider/model>#<variant> "<review prompt>"`. `--standalone` is required: without it the shared service ignores the config.
- **Writable fix**: a fixer agent that is denied everything but reading, editing and the commands the fix needs, run `--standalone`. Trial: the change `contain-opencode-writable-fix`.
  - With commands: `OPENCODE_CONFIG_CONTENT='{"agent":{"probe-fixer":{"mode":"primary","permission":{"*":"deny","read":"allow","glob":"allow","grep":"allow","edit":"allow","bash":{"*":"deny","<needed command> *":"allow"}}}}}' opencode run --standalone --agent probe-fixer -m <provider/model>#<variant> "<fix prompt>"`. Give one `"<needed command> *":"allow"` entry per command; it also covers the bare command.
  - Planning fix, no command: `OPENCODE_CONFIG_CONTENT='{"agent":{"probe-fixer":{"mode":"primary","permission":{"*":"deny","read":"allow","glob":"allow","grep":"allow","edit":"allow","bash":"deny"}}}}' opencode run --standalone --agent probe-fixer -m <provider/model>#<variant> "<fix prompt>"`.
  - `"*":"deny"` comes first, in `permission` and in `bash`: the last matching rule wins. It also denies the subagent tool. A map that only denies the subagent tool and narrows `bash` leaves the machine's other allowed tools open.
  - Limits: an allowed command can still write by redirection (`echo ok > file`), and plugin-provided tools may stay listed despite the map. The stray-write check is the guard only for what these write to the worktree's non-ignored files before the command returns.
  - `--standalone` is required: without it the shared service ignores the config, and a session on the shared service outlives the CLI. A follow-up sent after the session goes idle (a stop hook's, as in raidenyn/agentic-development-skills#130), or a CLI killed hard, lets it write to the worktree after the CLI is gone. A standalone session's private server ends with the CLI. On a normal return the CLI waits for its background jobs either way.
- **Model and effort**: the `provider/model` part is pinned. The CLI accepts `#<variant>`, but its effect as effort is unconfirmed (effort: cannot confirm), so pass it as `#<effort>` and go on without asking. The CLI checks `#<variant>` against the model's variants: a model without it exits 1 with `Variant unavailable for <model>: <variant>`; the same model, started without `#`, runs. The Review rule reruns it that way (`rules/review.md`). The in-session subagent tool also takes `provider/model#variant` but cannot restrict.
- **Run mark cell**: the instance chooses the host (table below). An `opencode` cell becomes `-m <model id>#<effort>`, and a model id without `/` `-m opencode/<model id>#<effort>`. A `claudeAgent` cell goes to Claude Code's recipe above, from OpenCode's bash; OpenCode itself cannot start it. Any other instance follows the any-host order of the table. The effect of `#<effort>` as effort: cannot confirm.
- **Needs**: the running session allows bash to run `opencode`, and `claude` for a cell that goes to Claude Code.

A child that cannot be started on the requested model is a failed round (Review rule in `rules/review.md`). Where a host starts it but cannot confirm the requested effort, pass it as the host's effort setting (`#<effort>` on OpenCode) and go on without asking.

### Instance to host

The Review rule maps a cell's instance to the host whose recipe starts the child, from either session host. Trialled on 2026-12-05 on Linux with Claude Code 2.1.332 and OpenCode v2.4.3 (the change `apply-reviews-under-review-rule`), each run asked only for the verdict line:

| Instance | Host | Started as | Trial |
|---|---|---|---|
| `claudeAgent` | Claude Code | `claude -p … --model <model id> --effort <effort>` | ran from a Claude Code session, and from OpenCode by an agent whose bash allows only `claude *`; `opencode run -m claudeAgent/<model id>#low` exits 1 with `Model unavailable` |
| `opencode`, model id with `/` | OpenCode | `-m <model id>#<effort>` | ran (`opencode/ollama-cloud/<model>#low`) |
| `opencode`, model id without `/` | OpenCode | `-m opencode/<model id>#<effort>` | `opencode/big-pickle#low` exited 1 with `Variant unavailable for opencode/big-pickle: low`; it ran without `#low` |
| any other: a provider `opencode models` lists | OpenCode | `-m <instance>/<model id>#<effort>` | ran (`ollama-cloud/<model>#low`; the same command as the trial's case A) |
| any other: a Claude model id (`claude-…`, or the alias `opus`, `sonnet`, `haiku` or `fable`) | Claude Code | as `claudeAgent`, the instance dropped | `foo/claude-opus-5-5#low` ran (the same command as the trial's case D); `--model opus` ran; the other aliases: cannot confirm |
| any other: the one OpenCode provider listing the model id | OpenCode | `-m <that provider>/<model id>#<effort>` | `foo/<model>#low` ran as `ollama-cloud/<model>#low` (the same command as the trial's case A); passed to OpenCode as is, it exits 1 with `Model unavailable` |
| any other: none or several providers list it | none | `cannot start` | cannot confirm (not run) |

`opencode models` does not list variants. Whether a variant named like an effort changes the effort: cannot confirm.

### Failed round

The rule (what counts as a failed round, the retry, the fallback and the stop) is in the Review rule of `rules/review.md`. This note says how a failure shows on each host and how to run the reviewer so that it can be seen.

Trialled on 2026-12-03 on Linux with Claude Code 2.1.332 and OpenCode v2.4.3 (provider `ollama-cloud`):

| Host | Model | Exit status | stdout | stderr |
|---|---|---|---|---|
| Claude Code | invalid | 1 | the error (no line starts with `Error`) | diagnostics and warnings |
| Claude Code | valid | 0 | the answer | warnings only |
| OpenCode | invalid | 1 | empty | `Error: Model unavailable: ...`, with colour codes |
| OpenCode | valid | 0 | the answer | a colour-reset code and a header line |

With both valid models the last non-empty line of the combined output was the verdict. A provider error from a model that exists (quota, auth): exit status and stream cannot confirm, on both hosts.

- **Exit status**: check the exit status of the reviewer command itself. Run any pipe with `set -o pipefail` or read `${PIPESTATUS[0]}`, and never judge by the exit status of a filter (`tee`, `grep`).
- **Verdict**: read it from the full output, stderr included, never from extracted findings.
- **Capture**: keep both the combined output (for the verdict) and stdout on its own (for `<line>`); a single `2>&1` capture loses the second. In bash (from a non-bash host shell, such as zsh or sh, feed the snippet to bash through a quoted heredoc, `bash <<'EOF'` … `EOF`, since it has quotes of its own), with the capture files outside the worktree:

  ```bash
  d=$(mktemp -d)
  : >"$d/all"
  <reviewer command> </dev/null 2>>"$d/all" | tee "$d/out" >>"$d/all"
  code=${PIPESTATUS[0]}
  printf 'dir=%s code=%s\n' "$d" "$code"
  exit "$code"
  ```

  The last two lines print `dir=<path> code=<status>` and end the call with the reviewer's exit status; shell variables do not outlive the call, so read `all` and `out` from the printed directory. `all` is the combined output and `out` is stdout. The order of lines across the two streams in `$d/all` is approximate: stdout goes through the pipe, so it can only arrive later than written, which keeps a final verdict last. Read `PIPESTATUS` in the same shell call as the pipe, right after it; with Claude Code's `run_in_background`, the whole snippet is one Bash command.
- **Fix run**: a writable fix is judged by its exit status alone.
- **Timeout**: run each reviewer command, the writable fix run included, with the host's longest timeout set explicitly, in the background where the host allows, and wait for it to exit. A command killed by the calling tool's timeout is not a model failure. Claude Code: Bash with `run_in_background: true` and `timeout: 7200000`, since the background default is shorter, 30 minutes (both figures from the Bash tool description, Claude Code 2.1.332; not trialled). OpenCode: cannot confirm.
- **Fallback**: the fallback child is started by the session host's own recipe above, whatever the cell's instance.

## Borrowed logic

Part of the `finalize` instruction is adapted from `superpowers:finishing-a-development-branch`. The attribution, the upstream commit and when to port changes are at the end of that instruction in [schema.yaml](./schema.yaml).

## Related

- [schema.yaml](./schema.yaml): the schema
- [README.md](./README.md): purpose, usage and fork notes
- [rules/](./rules/): the review, question boundary and stop check rules
- [templates/](./templates/): artifact templates
- [obra/superpowers](https://github.com/obra/superpowers): skill source
