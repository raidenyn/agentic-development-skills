---
name: agent-harness-superspec-guards
description: "Use when a turn end is blocked for a missing finalize receipt or for a test that changed without its OpenSpec scenario, when a second writable child agent is denied, or when asking how the Superspec guards behave."
license: MIT
---

# Agent harness Superspec guards

What guards the Superspec workflow in an agent session: a reminder that blocks a turn end while an applied
change is not finalized, a reminder that a test changed without the OpenSpec scenario it names, and a guard that
denies a second writable child agent.

Setting up, updating or removing the tool belongs to the onboarding module; this skill covers the tool
once it is installed.

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `.codex/hooks.json`, `opencode.json`,
`.agents/harness.json` and `.agents/harness/`, its `.agents/hooked-rules/`, and the scripts the
`verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, and rule
text is injected into the model's context.

## Shipped rules

The `superspec-guards` tool is a plug-in of the rule engine (skill `agent-harness-rule-engine`). A repository turns
its rules on in the `rule-engine` settings, without copying them:

```json
"rule-engine": {"rules": ["superspec-finalize", "superspec-scenario"], "stops": ["superspec-finalize-pending", "superspec-scenario-unchanged"]}
```

| Rule                 | What it does                                                                                                | What it needs                                 |
| -------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `superspec-finalize` | Reminds the model to reread the apply instruction after the last task and blocks a turn end before finalize | Superspec; stop `superspec-finalize-pending`  |
| `superspec-scenario` | Asks for the scenario a changed test names, in the same commit                                              | OpenSpec; stop `superspec-scenario-unchanged` |

Switch `superspec-finalize-pending` on only in a Superspec repository, whose apply and finalize flow the
reminder names; elsewhere it would block turns with no finalize artifact to run. `superspec-scenario-unchanged`
needs only `openspec/specs/`, whatever schema the repository uses.

## Stop reminder

With the `superspec-finalize-pending` predicate switched on in the `rule-engine` settings, the plug-in acts
at a turn end: a change with an apply receipt and no finalize receipt is not done, so the turn is blocked once
per phase until the agent runs verify and finalize.

- **Predicate.** A change is pending when a searched checkout holds `openspec/changes/<name>/apply.md`,
  no checkout holds its `finalize.md` or an archive directory `openspec/changes/archive/<YYYY-MM-DD>-<name>`,
  and the `verify.md` beside the newest `apply.md` has no ticked `❌ FAIL` box for that iteration. The
  newest is the highest `**Iteration**:` line, 0 when missing, the first checkout on a tie. The searched
  checkouts are the repository root, the main working tree of its git common directory when that is
  named `.git` and the repository is not bare, and at most 32 linked worktrees in `worktrees/` name
  order. The receipts whose bytes are read and size-checked are `apply.md` and the selected `verify.md`;
  both must decode as valid UTF-8. `finalize.md` and the archive entries are checked only for existence,
  and an archive entry also for its date prefix. An `apply.md` or `verify.md` over 65,536 bytes makes
  only its own change not pending; an unreadable or invalid UTF-8 one fails the turn end open with the
  manual notice.
- **Arming.** Only the `openspec-apply-change` skill arms the session: a `skillVia: "call"` event, or a
  `/<skill>` prompt, whose part after the last `:` is that name. A read of its `SKILL.md` does not arm,
  and neither does a failed call. The flag is session-wide and survives a compaction, so an apply in a
  subagent still arms the main context's turn end. The session file and its lock live in the repository's
  Git-common session directory, `<git common dir>/agent-harness/rule-engine/sessions/<host>-<session>/`,
  so an apply in a linked worktree arms the main checkout's turn end; the delivery ledgers stay under
  each checkout's `<git dir>`.
- **Change set.** A successful shell call whose command contains the word `openspec` adds every
  `--change <name>` or `--change=<name>` name, quoted with `"` or `'` or not, keeping the 20 newest. A
  failed call records nothing, and a prompt never adds a name.
- **Phases.** A phase is the change name, the newest apply iteration and the verify state: `pass` when
  that iteration's `verify.md` has a ticked `✅ PASS` or `⚠️ PASS WITH WARNINGS` box, otherwise `none`.
  The first pending change by name whose phase has no record blocks, so at most one change blocks per
  turn end.
- **Who blocks.** Only the main agent context, and only when `background` is 0: a subagent's turn end and
  a turn end with running background work pass and record nothing.
- **Verify gate.** The block is the rule engine's, so the runtime joins it with another handler's
  turn-end block, such as the verify gate's, in handler-name order. The stop line
  tells the agent to run verify if it has not run, then finalize, and otherwise to say which rule or
  instruction stops it.
- **Record and release.** The block records its phase in the session file, keeping the 40 newest. It does
  not mark the rules delivered, so they still arrive at a listed skill. The result's `release` removes
  the record, bounded by its own 1 s window rather than the event's deadline, so a block the runtime
  drops or supersedes blocks again at the next turn end. If the removal cannot win the session lock, the
  record stays, which misses one reminder rather than repeating it.
- **Store-scoped changes.** An OpenSpec store keeps its changes outside the checkout's
  `openspec/changes/`, so the predicate does not see them and never blocks for them.

## Scenario reminder

With `superspec-scenario-unchanged` switched on, the plug-in compares the checkout with the merge base of the
default branch: a test that names an OpenSpec scenario changed, and the scenario did not. A notice after the edit
names both, and one turn end is blocked for each such scenario. Update the scenario in the same commit, ask the
owner when the test may be the wrong one, or say why the scenario still holds. How a test names a scenario, what
counts as an update and what the reminder does not see are in
[references/scenario-reminder.md](references/scenario-reminder.md).

`node .agents/harness/superspec-guards/cli.mjs scenarios [--base REF]` lists them for the whole branch, also with
the stop off.

## Writable-child guard

The handler denies a second writable child (a `writer` subagent or `claude -p` run) while another
writer or a review is still running in the session; this guard never denies a search such as an
`Explore` agent, though in a conductor run a background one is denied first by the foreground check
of the conductor guards, when installed. It is always on once the tool is installed and has no config key. Roles, deny texts, close rules and the
known limits are in [references/writable-child-guard.md](references/writable-child-guard.md).

## Check

```sh
node .agents/harness/superspec-guards/cli.mjs check
```

`check` fails when a copied file differs from the lock, or the rule engine is missing or too old.
`node .agents/harness/rule-engine/cli.mjs check` covers the settings and the rules.
