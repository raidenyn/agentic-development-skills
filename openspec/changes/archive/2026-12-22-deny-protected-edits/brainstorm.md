## Design Summary

An agent can edit `.agents/harness/` by hand today; `check` and `harness-pin --check` notice it only afterwards. The hooked-rules handler gets a general gate for file edits: a rule file may list `protects`, repository paths that no edit call may touch. An edit, write or patch call that touches one is denied at `tool.before`, every time, with the rule's text as the reason.

- The shipped rule `harness-read-only` lists `.agents/harness/`, and its text names the ways the folder may change.
- The hook runtime fills `files` for an OpenCode `patch` call before it runs, from the headers in its patch text, so the gate also covers patches.
- Shell writes are not gated. `install`, `update` and `harness-pin` write through a shell call, so they keep working, and the later checks still find a shell write made by hand.
- This repository enables `harness-read-only`. The gate becomes active here with the next pin of a release that has this change.

## Outcome

Outcome: ready
Authority: the owner's decision of 2026-12-22 in Key Decisions, on the "To decide" points of issue #209.
Assumptions:
- The runtime can deny an edit call on both hosts — `toOutput` in `claude-adapter.mts` turns any `PreToolUse` deny into `permissionDecision: "deny"`, and the OpenCode plugin throws a deny in `execute.before` for any tool.
- Claude Code names the edited file before the call — `editFiles` in `claude-adapter.mts` reads `file_path` and `notebook_path` from the tool input, for both events.
- An OpenCode `patch` call holds its paths before it runs — the recorded `tests/support/fixtures/opencode/execute.before-patch.json` has `input.patchText` with `*** Update File: README.md`; the parser in the installed OpenCode 2.6.6 accepts exactly the headers `*** Add File: `, `*** Delete File: `, `*** Update File: ` and, after an update header, `*** Move to: `.
- A relative path in a patch is relative to the session folder — in OpenCode 2.6.6 the `patch` and `write` tools resolve a path with the same call, `resolve({path, kind: "file"})`, without another base. The paths in the result's metadata keep their present handling.
- Filling `files` at `tool.before` changes no other handler — the verify gate reads `event.files` only in its `tool.after` path (`handler.mts`, `editTargets` and `afterTool`).
- The pinned release can already deliver `harness-read-only` — `.agents/harness/hooked-rules/rules/harness-read-only.md` exists in v2.0.0.
Constraints:
- Tool source only in `modules/<module>/src/<tool>/`; bump each changed tool's `tool.json` once; never edit `dist/` or `.agents/harness/` (`AGENTS.md`, `.agents/hooked-rules/repo-harness-tools.md`).
- A rule file of this repository cannot use `protects` before the pin: the pinned parser rejects an unknown key (`rules.mts`, `settingLine`).
- Functions stay under 80 lines and complexity 15 (`.agents/hooked-rules/repo-function-size.md`).
- Unit tests start no outside program and assert on no wall-clock time (`AGENTS.md`).
- `AGENTS.md` has 60 lines and its cap is 60 (`.agents/harness.json`, `instruction-files.root.cap`), so the new pointer line needs one line saved elsewhere.

## Approach and alternatives

**Chosen: a general `protects` list in rule files.** It reuses rule files, shipped rules, the opt-in by name and the pointer block, and any repository can protect its own generated files.

- **One fixed check for `.agents/harness/`:** less code and no new key, but no repository could protect another path. Not chosen by the owner.
- **The general gate and a shell gate:** would catch `sed -i` and redirects, but text matching misses scripts and can deny harmless commands or the installers. Not chosen by the owner.
- **Reusing `gates` for paths:** `gates` are regexes on a masked command that deny once. A protected path needs a denial every time, so the same key would have two meanings.

## Key Decisions

- **2026-12-22, owner:** asked whether they agree with the recommended design (a general `protects` path list that denies edit, write and patch calls every time; `harness-read-only` uses it; shell writes stay with the later check), the owner answered: "General gate (Recommended)".
- The denial keeps no state: it is decided from the rules and the paths alone, so it repeats on every call and no lock or ledger can make it fail.
- `protects` holds plain paths, not patterns. A path covers the file or folder itself and everything below it, with or without a trailing `/`, so a forgotten slash cannot leave a folder open.

## Work decisions

Design: inline — the specs fix the grammar, the matching, the denial text and the open paths, so two implementers would build the same behavior.
Planning: detailed — `openspec/decision-policy.md` has no row that allows tasks-only planning.
Execution: direct — the tasks build on each other in one module chain, so a split gives no gain.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the owner settled the approach, and no later step rests on an open intermediate decision.
- Reversible: holds — only added and modified requirements, no migration, and a repository opts in by name.
- No staged review required: holds — the new key is an additive extension, which the policy lets the agent decide, and the owner asked for no staged review.
Re-check: holds (apply)
Batched review: 1 rounds, clean

## Decided without you

- Mode: batch (criteria).
- Re-check: holds (apply)
- Batched review: 1 rounds, clean
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- The rule file format gains an optional key, `protects` (additive extension of a contract). A tool older than this change reports a rule that uses it as invalid.
- The issue says an OpenCode `patch` cannot be denied by path. Its input holds the paths, so the runtime now reads them.
- `hooked-rules` still accepts hook-runtime 0.8.0. With a runtime older than 0.11.0 only the OpenCode `patch` case stays open, which the skill documents.
- To stay under the 60-line cap, the paragraph about agent hooks in `AGENTS.md` becomes the last item of the list above it. Its text does not change.
- Head review: two low findings fixed, the OpenCode `~/` path that passed the gate and the skill's sentence on patterns. The other low findings stay.

## Questions to the owner

### 2026-12-22: Design of the edit gate

The issue is ready only when the owner has agreed the design, and no agreement was recorded. Question: do you agree with the recommended design: rule files get a general `protects` path list that denies edit, write and patch calls every time, the shipped rule `harness-read-only` uses it, and shell writes stay with the later check? Options: the general gate (recommended), one fixed check for `.agents/harness/`, or the general gate with a shell gate.

Answer: "General gate (Recommended)".

## Open Questions

None.
