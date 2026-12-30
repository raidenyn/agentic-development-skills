## Design Summary

The hook runtime gets a third host adapter, Codex CLI (`codex`), beside Claude Code and OpenCode. One command handles every Codex hook event. It lives in the installed runtime as `.agents/harness/hook-runtime/codex.mjs`, maps the payload to the same six normalized events, runs the same handlers in the same workers, and answers with Codex's hook JSON. `install` and `update` write the seven hook entries to `.codex/hooks.json` and say when they must be trusted in `/hooks`. `check` and `capabilities` cover the new host.

Input: issue #250, https://github.com/raidenyn/agentic-development-skills/issues/250. It is an issue with the sections Goal, Wanted and To decide; it has no Start section.

## Outcome

Outcome: ready
Authority: the start instruction of this run (2026-12-30) names the issue as the design approval for what it settles: the event mapping, the `hooks.json` writer and the trust notes. What it leaves open is decided by the "An open design choice that adds no dependency" and "A contract needs an additive extension" rows of `openspec/decision-policy.md`. Precedent for a host adapter: `modules/hook-runtime/src/hook-runtime/lib/claude-adapter.mts` and `opencode-adapter.mts`.

Assumptions, each tested on 2026-12-30. "Probe" is a real `codex-cli 0.180.0` from npm against a local mock model (`probe/codex-probe.mjs` in this folder); "source" is github.com/openai/codex at tag `rust-v0.180.0`; "docs" is https://developers.openai.com/codex/hooks.

- Codex's hook input and output are close enough to Claude Code's to share the output code: a `PreToolUse` deny, `additionalContext` on `PostToolUse`, `UserPromptSubmit` and `SessionStart`, and a `Stop` block with `reason` and `systemMessage` were all accepted. (probe)
- The hook can find its checkout: its working directory is the session's `cwd`, a subfolder included, and no variable names the project. (probe)
- A shell call with a `workdir` in another checkout keeps the hook process in the session's checkout and names the other folder in the payload `cwd`, before and after the call. (probe, scratch copy in review round 2; source `hooks/src/events/common.rs`, `command_input_cwd`)
- In a linked worktree Codex runs the hook declarations of the main checkout, not the worktree's, with the worktree as working directory. (probe; source `config/src/loader/worktree_hooks_tests.rs`)
- Trust covers the declaration only: event, matcher and handler settings such as `command` and `timeout`. A changed timeout stopped the hook until it is trusted again; a changed script behind the same command kept running. The trust key is the hook file's path, the event and the entry's position. (probe; source `hooks/src/engine/discovery.rs`, `hook_hash`)
- Project hooks are skipped without trust, and `codex exec` prints nothing about it. (probe)
- A shell call's success can be known: `PostToolUse` has no exit code, but the transcript the payload names already holds the call's `CommandExecution` item with `exit_code`. It was there with the right code in 14 of 14 calls, a subagent's included. (probe)
- A subagent's tool events carry its `agent_id` and its own transcript; its end is `SubagentStop`, with the root's `session_id`. (probe)
- A compaction gives `PreCompact`, then `SessionStart` with `source: "compact"`, whose context reaches the next model request. (probe)
- A `.codex/config.toml` without hooks beside `.codex/hooks.json` does not hide the hooks. (probe; the docs can be read otherwise)
- A failed `apply_patch` gives no `PostToolUse`, and a command that outlives its call gives one only when a later poll sees it end. (probe; source `write_stdin.rs`)
- A `Stop` payload has no list of running subagents or background commands. (probe, docs)

Constraints:

- Tool source is `modules/hook-runtime/src/hook-runtime/`, `version` in `tool.json` is raised once in the pull request, and `dist/` and `.agents/harness/` are not edited. (`AGENTS.md`, `.agents/hooked-rules/repo-harness-tools.md`)
- Shipped code uses only Node built-ins, runs on Node 24.0.0 and uses erasable TypeScript. (`AGENTS.md`)
- Functions stay within complexity 15 and 80 lines, and no limit is raised. (`biome.json`, `.agents/hooked-rules/repo-function-size.md`)
- Unit tests start no program; tests never assert on wall-clock time. (`AGENTS.md`)
- A new allowed value of a harness event attribute is additive and needs an acknowledgement, not a new `eventVersion`. (`.agents/hooked-rules/repo-harness-event-contract.md`)
- Day-to-day skills hold no setup steps and do not name `harness-setup`. (`openspec/specs/harness-setup-skill/spec.md`)

## Approach and alternatives

Chosen: move the host-independent part of `claude.mts` (deadlines, dispatch, failure results, signals, stdout and sending) into `lib/hook-entry.mts`, and give each command-hook host a small description of itself. `claude.mts` and `codex.mts` become thin entries.

- Copying `claude.mts` for Codex: rejected. It is 758 lines whose signal and fail-closed paths must stay equal on both hosts.
- Translating a Codex payload to a Claude one and calling the Claude entry: rejected. `host`, state folders, telemetry and timeouts would name the wrong host, and `CLAUDE_PROJECT_DIR` would have to be faked.

## Key Decisions

1. **Host id** is `codex`.
2. **Events:** `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop`, `SubagentStop`, `PreCompact` and `SessionStart`. The issue does not list `UserPromptSubmit` and `SubagentStop`; without them handlers of `prompt` and of a subagent's turn end would not run.
3. **`PermissionRequest` maps to no runtime event** (first "To decide"). `tool.before` already sees every such call earlier and can deny it. Allowing a call for the user is an approval policy, which #238 owns, and a seventh event would change the handler contract for all hosts.
4. **`--dangerously-bypass-hook-trust` is documented for isolated unattended runs only** (second "To decide"). It runs every enabled hook, user and plugin hooks included, without review. The text names what to check first and prefers persisted trust.
5. **Command:** `test ! -f "$(git rev-parse --show-toplevel)/.agents/harness/hook-runtime/codex.mjs" || node "$(git rev-parse --show-toplevel)/.agents/harness/hook-runtime/codex.mjs"`. It runs the checkout's own copy, also in a linked worktree, and does nothing in a worktree whose revision has no Codex entry. The text stays fixed across releases, so an update that changes no entry keeps the trust.
6. **`ok` of a shell call** comes from the transcript's exit code, and is left out when that record is not found. Consumers require `ok === true`, so an unknown result delivers nothing rather than something wrong.
7. **Skill files read through the shell** set `skill` and `skillVia: "read"`, because Codex has no read tool and opens `SKILL.md` with a shell command.
8. **`track-background-work` is declared not met.** The existing session-start notice then tells the model which handlers are affected.
9. **The docs correct the issue on trust:** a release needs new trust only when it changes an entry of `.codex/hooks.json`; an update of the scripts is not reviewed by Codex, so the diff of `.agents/harness/` must be.
10. **A call aimed at another checkout** follows the Claude Code rules: another worktree's own copy handles it, and another repository is skipped.

Non-goals: Windows commands, inline `[hooks]` in `config.toml`, a usage ledger and `harness.skills` for Codex, the writable-child guard and background tracking for Codex subagents, Copilot CLI (the issue's comment suggests its own issue), and pinning the new release into this repository's `.agents/harness/`.

## Work decisions

Design: detailed — the split of the shared entry and the transcript lookup could be built in incompatible ways.
Planning: detailed — `openspec/decision-policy.md` has no row that allows tasks-only planning.
Execution: direct — tasks 2 to 5 build on interfaces and files that tasks 1 to 3 settle, and most edits meet in `hook-runtime`, so the delegation test fails.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the decisions later work rests on were tested against the real host first.
- Reversible: holds — the change only adds, and removing `.codex/hooks.json` turns it off, and no requirement is removed or renamed.
- No staged review required: holds — no Ask or Stop row covers the planned work, and the owner asked for no staged review.
Re-check: holds
Re-check: holds (apply)
Batched review: 3 rounds, clean

## Decided without you

- Review mode: `batch` (criteria).
- Re-check: holds
- Re-check: holds (apply)
- Batched review: 3 rounds, clean
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Review cap: 5 for all reviews (owner instruction: "Review rounds: 5")
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- The issue has no Start section, so its steps 1 and 2 could not be followed; the issue text itself was taken as the input.
- `PermissionRequest` maps to no runtime event (Key Decision 3).
- `--dangerously-bypass-hook-trust` is documented for isolated runs only (Key Decision 4).
- `UserPromptSubmit` and `SubagentStop` are mapped too, beyond the issue's list (Key Decision 2).
- The issue asks to trust the hooks again after every release that changes them. Codex 0.180.0 asks only when an entry of `hooks.json` changes, so the docs say that, and that script changes are not reviewed by Codex (Key Decision 9).
- Contract extension, additive: `agent.host` of `harness.versions`, `harness.verify_run` and `harness.rule` also allows `codex`. Stored events stay valid. The agent-stats parser in `raidenyn/server-config` may drop or misgroup records if it knows only the two old hosts.
- The exit code of a shell call is read from Codex's transcript, whose format is not a documented interface (Key Decision 6).

## Live check

2026-12-30, Codex CLI 0.180.0, the built `hook-runtime` and `verify-gate` installed in a scratch repository, the four probe scenarios against its mock Responses API. Codex exited 0 in all four and no `hook ... failed` text appeared.

- `edit`: the model was sent the `PROBE-VERIFY` failure after the edit and again at turn end; `trace.jsonl` lists `session.start`, `prompt`, `tool.before`, `tool.after` and `turn.end`.
- `shell`: two shell calls, one of them with exit code 3, each with `tool.before` and `tool.after`.
- `subagent`: two `turn.end` lines.
- `compact`: a `compact` line and a second `session.start`.
- Each session got the notice that `verify-gate` needs `track-background-work`, which Codex does not meet (Key Decision 8).

## Open Questions

None.
