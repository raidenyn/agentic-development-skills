## Context

The approach and its evidence are in `brainstorm.md` (Outcome, Approach and alternatives). The hooked-rules handler receives shell, skill and other tool calls, and `toolBefore` in `handler.mts` returns early for anything but a shell call. The Claude Code adapter fills `files` for an edit call at both tool events; the OpenCode adapter does so for `edit` and `write`, but for `patch` only at `tool.after`.

## Goals / Non-Goals

**Goals:**
- Deny an edit call on a protected path before it runs, on Claude Code and OpenCode, in any repository that opts in.
- Say in the denial how the path may be changed.

**Non-Goals:**
- Gate shell writes, MCP tools that write files, or edits made outside the agent.
- Patterns or exceptions in `protects`.
- Protect `.agents/harness.json`, which a repository edits by hand.

## Decisions

1. **A list of plain paths.** `rules.mts` parses `protects` like the other lists and stores each path without its trailing `/`. A bad path is a rule error, so `check` and the session-start report name it. A pattern is rejected instead of being read as a literal path that protects nothing.
2. **A stateless denial.** `deliver.mts` gets a pure function from the rules and the event's `files` to a denial text or null. The handler calls it for an edit call at `tool.before` and returns the deny without touching the ledger or the session file. Alternative: record the rule as delivered, as a proof gate does; it needs a lock and so a failure path, only to save one later delivery of a short text.
3. **Order.** The foreground check and the writable-child guard run first, as for every `tool.before`; neither acts on an edit call.
4. **The tool declares `edit`.** Without it, `claude.mjs` skips the handler for an edit when no other handler wants one. An edit then also reaches the handler at `tool.after`, where no rule can match it.
5. **Patch paths come from the header lines.** `opencode-event.mts` reads the headers the OpenCode parser accepts. Inside an update section an indented line is file content, so only there leading spaces matter. The paths resolve against the session folder, as `write` paths do. Text that is not a patch gives no paths, and OpenCode rejects such a call itself.
6. **Shipped rule first, own rule later.** This repository enables `harness-read-only` now, because its own rule file cannot use the new key before the pin. The text names `install`, `update` and the repository's own pin script, so it is right here too.

## Risks / Trade-offs

- [A path written through a symlink, in another letter case, or in another worktree is not matched] → the skill lists these open paths, and `check` and `harness-pin --check` still find the change.
- [An unreadable rules folder or an invalid rule file opens the gate] → the same fail-open behavior as other rules, reported at session start and by `check`.
- [An older hook runtime gives no patch paths] → the skill names version 0.11.0 for that case.
- [Two rules deliver similar text at the setup skills in this repository] → about 200 bytes once per context.

## Migration Plan

None is needed to install the change. The gate becomes active in a repository after an update to a release that has it, when the repository enables `harness-read-only` or writes a rule with `protects`. To roll back, remove the name from `rules`.

## Open Questions

None.
