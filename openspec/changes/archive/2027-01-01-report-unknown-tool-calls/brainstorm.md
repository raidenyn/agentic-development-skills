## Design Summary

Input: https://github.com/raidenyn/agentic-development-skills/issues/262 (its text is the design approval of this conductor run).

A session that is resumed after a crash or a stop is told which tool calls had started without a recorded result, that their outcome is unknown, and to check the state before repeating them.

1. **Record.** On every host the hook runtime writes one small file per started call that can have an effect, just before the host is allowed to run it, and deletes the file when the result arrives. A file that is still there is a call with an unknown outcome.
2. **Notice.** When the root session starts again in a new process, the runtime adds a notice that names these calls to the `session.start` context.
3. **Event.** For each recovered call it sends one record of the new, additive event `harness.unknown_call`.
4. **Host that already says it.** Claude Code tells the model itself for the root agent's calls. The notice leaves those out; the event still counts them.

## Outcome

Outcome: ready
Authority: issue #262, trusted by the conductor's start instruction ("its task file is the design approval"). What it leaves open is decided by the rows "An open design choice that adds no dependency", "An assumption contradicted by the code, with an obvious fix inside scope" and "A contract needs an additive extension" of `openspec/decision-policy.md`.
Assumptions (all probed on 2027-01-01 in a scratch repository, unless a source is named):
- A killed host sends no result event — Claude Code 2.1.358 killed with SIGKILL and with SIGTERM during a `Bash` call: `PreToolUse` arrived, then neither `PostToolUse`, `PostToolUseFailure` nor `Stop`. OpenCode 2.6.7 with its server killed during a `shell` call: `execute.before` arrived, `execute.after` never did.
- A resumed session keeps its id and starts with an event the runtime maps — Claude Code: `SessionStart` with `source: "resume"` and the same `session_id`, before the first prompt. OpenCode: a new process set the plugin up and called the `context` hook with the same session id. Codex documents the same `SessionStart` shape, and `codex.mjs` already maps it; no Codex CLI is installed here, so Codex is proved with payloads only.
- Claude Code already reports the unknown outcome, and not only in cloud sessions as the issue says — after SIGKILL, local sessions of 2.1.332, 2.1.354 and 2.1.358 gave the model "[Tool call interrupted: the session ended before this call's result was recorded, so its outcome is unknown. ...]". The cloud fix is in the changelog of 2.1.354. After SIGTERM, 2.1.358 gave it a result instead: "This command was cut off: it was killed while Claude Code was shutting down, [...] may be half done. Check what it completed before you continue or rerun it."
- A Claude Code event names the folder the session is in now — 2.1.358, a command `cd <other repository> && ls`: `PreToolUse` had the session's repository as `cwd`, its `PostToolUse` and the later `Stop` the other one, which the runtime skips.
- A hook can tell the version and a cloud session — `SessionStart` hooks had `AI_AGENT=claude-code_2-1-358_harness` (and `2-1-354`, `2-1-332` for those versions). `CLAUDE_CODE_REMOTE=true` in cloud sessions is documented by Claude Code; not probed.
- OpenCode and Codex overstate — OpenCode gave the model `{"error":{"type":"aborted","message":"Tool execution interrupted: shell"}}`; Codex 0.180.0 adds the output `aborted` for a call without one (`codex-rs/core/src/context_manager/normalize.rs`).
- Claude Code's own text cannot be found in the transcript at `SessionStart` — its line stands after the lines written once the hook had started, so the rule has to go by version.
Constraints:
- An event change is additive, acknowledged with a note under "Decided without you" (`.agents/hooked-rules/repo-harness-event-contract.md`, `openspec/specs/harness-event-contract`).
- Reporting never fails or blocks a hook; nothing is sent without a usable endpoint (`openspec/specs/agent-hook-runtime`).
- A Claude Code tool call that no handler needs loads no handler (`openspec/specs/agent-hook-runtime`, "Claude Code skips tool calls no handler needs").
- `state.mts` is copied into every tool, so it does not change for one tool (`usage-ledger.mts`).
- A hook entry may be called by the entry of another release in another worktree: fields of `MainResult` keep their names (`hook-entry.mts`, `delegateToWorktree`).
- Bump `modules/hook-runtime/src/hook-runtime/tool.json` once. Never edit `dist/` or `.agents/harness/`. Complexity at most 15, functions at most 80 lines, no wall-clock assertions (`AGENTS.md`).

## Approach and alternatives

**Chosen: the runtime keeps its own file per started call, in the git common dir, and deletes it on the result.**

- *Read the host's transcript at `session.start` and look for calls without a result.* It needs no writes on tool calls, but it puts three host formats into the runtime, OpenCode keeps a database instead, and OpenCode has already stored its `aborted` by then. Rejected.
- *An append-only log of starts and results per session.* One file to read, but it grows with the session and parallel hooks write it at once. Rejected.
- *A handler tool of its own.* It would have to load a worker for every tool call, and could not see whether another handler denied the call. Rejected.

## Key Decisions

- **Which calls are kept:** kinds `shell`, `edit` and `other` (subagents, MCP tools, web calls). `read` and `skill` calls change nothing, so repeating them does no harm.
- **A denied call never started,** so it is not kept. The file is written after the handlers answered and before the answer goes to the host.
- **Results are not stored.** The result of a call is the absence of its file; "unknown" is not written anywhere else. A session that is never resumed keeps its files until they are 90 days old.
- **A turn end closes the agent's calls that started before it.** Hosts send no result for some calls that did end: a declined permission on Claude Code, a failed non-shell call on Codex. Once the turn ended, the model has seen what happened. A turn end on OpenCode does not touch the calls of an earlier server process.
- **The notice says only what the runtime saw:** the call started and no result was recorded.
- **Only part of the input is kept:** one line of at most 200 characters, in a file only the user can read. The event carries no input.
- **A call is removed once its notice was handed over,** so a crash before that reports it again.

## Work decisions

Design: detailed — the order of record, answer and removal on three hosts decides whether a call is lost or reported twice, so two implementers could differ.
Planning: detailed — the policy has no tasks-only row.
Execution: direct — the tasks build on each other's interfaces in one order, so a split has no concrete gain.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the assumptions that could change the approach were probed before the design.
- Reversible: holds — every contract and spec change is an addition or a wider list; the files are local and may be deleted.
- No staged review required: holds — no Ask or Stop row covers the planned work, and the owner asked for no staged review.
Re-check: holds (apply)
Batched review: 2 rounds, clean

## Decided without you

- The runtime keeps its own file per started call instead of reading the hosts' transcripts (see Approach).
- The issue asks to skip the notice for Claude Code 2.1.354 and later cloud sessions. Probes show that local sessions of 2.1.332, 2.1.354 and 2.1.358 already tell the model the same, so the notice is also left out there. It stays for older or unknown versions, for older cloud sessions, and for calls of a subagent, which Claude Code does not name to the root agent.
- `read` and `skill` calls are not recorded.
- The event `harness.unknown_call` also counts the calls the host reported itself; `reported_by` tells them apart.
- Review mode: `batch`, by criteria.
- Re-check: holds (apply)
- Batched review: 2 rounds, clean
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Contract note: adds the event `harness.unknown_call`. `eventVersion` stays 1 and stored events stay valid. The agent-stats parser in `raidenyn/server-config` does not know the event until a parser is added there.

## Open Questions

None.
