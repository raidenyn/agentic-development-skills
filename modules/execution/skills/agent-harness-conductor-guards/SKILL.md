---
name: agent-harness-conductor-guards
description: "Use when a conductor run's turn end is blocked or its subagent call is denied, when gh pr ready or gh pr merge is denied for a missing Head review line, or when adding the head-review check or its workflow."
license: MIT
---

# Agent harness conductor guards

What keeps a conductor run honest in an agent session: a stop that holds the turn while a run phase is
open, a check that a run starts its subagents in the foreground, and the `head-review` proof and command
that keep an unreviewed pull request head from being marked ready or merged.

Setting up, updating or removing the tool belongs to the onboarding module; this skill covers the tool
once it is installed.

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `.codex/hooks.json`, `opencode.json`,
`.agents/harness.json` and `.agents/harness/`, its `.agents/hooked-rules/`, and the scripts the
`verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, and rule
text is injected into the model's context.

## Shipped rules

The `conductor-guards` tool is a plug-in of the rule engine (skill `agent-harness-rule-engine`). A repository turns
its rules on in the `rule-engine` settings, without copying them:

```json
"rule-engine": {"rules": ["conductor-run", "head-review-ready"], "stops": ["conductor-phase-open"]}
```

| Rule                | What it does                                                                                         | What it needs                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `conductor-run`     | Asks for the phase hand-off before a conductor run's turn ends                                       | the project conductor; stop `conductor-phase-open` |
| `head-review-ready` | Denies marking a pull request ready or merging it without a `Head review:` line that covers the head | the `head-review` proof                            |

Switch on `conductor-phase-open` only where `task-run` runs: only that skill writes the mark the predicate
reads, so elsewhere it never blocks.

## Conductor phase stop

With the `conductor-phase-open` predicate switched on in the `rule-engine` settings and listed in a rule's
`stops`, the plug-in blocks a turn end while the event checkout's run mark has an open phase. `task-run` writes that
mark at `<git dir>/agent-harness/conductor-run.json`, where `<git dir>` is the checkout's `.git`
directory, or the `gitdir:` target of its `.git` file resolved against the checkout.

- **Only the event checkout's mark.** The checkout is the event root, or its nearest ancestor with a
  `.git` directory or file. A mark in a sibling worktree is never read, so a session in one worktree is
  never held by another's phase. The git layout and the mark are read from the filesystem, never by
  running git.
- **Validity.** The mark must be a regular file of at most 65,536 bytes that decodes as UTF-8 and parses
  as a JSON object with a non-empty string `launchKey`, a `phase` of `plan` or `implement`, and a present
  `handoff` of `null`, `plan-reported`, `waiting`, `pr-armed`, `item-closed`, `step-done`, `step-question`,
  `step-waiting` or `step-stopped`. Every other field is ignored. A missing file is no mark.
- **Once per phase.** A phase is the pair `launchKey` and `phase`. The block records it in the session
  file's `stops` list, keeping the 40 newest of each stop, so the next turn end in the same phase passes. A mark
  rewritten with `phase` `implement` and `handoff` `null` blocks again.
- **No arming.** The mark is the trigger, so the predicate does not consult the session's apply flag.
  Only `task-run` writes the mark. A checkout with no mark is never held; only the run's owner is held,
  once per phase, and another session in the checkout ends its turn normally and records nothing.
- **Owner.** `<git dir>/agent-harness/conductor-run.owner.json` holds the session that wrote the mark:
  `{launchKey, phase, mark: {ino, mtimeMs, size}, host, sessionId}`, where `mark` is the mark file's
  identity from the `fstat` of the read. A successful main-context shell `tool.after` that sees a new
  mark identity claims the run for its session, and a matching record is never replaced, so a
  reviewer's shell call cannot take it. The claim needs a non-empty session id and a rule that lists
  `conductor-phase-open`, and a session restarted mid-phase without a new mark write is not held until
  its next mark write. Only the plug-in writes the record. A missing or unmatched record, or an
  unreadable or invalid one, is no owner, so the predicate holds as before.
- **Who blocks.** Only the main agent context, and only when `background` is 0, as for every stop
  predicate. A subagent's turn end and a turn end with running background work pass and record nothing.
- **Block and release.** The conductor part is a line naming the `launchKey` and phase, one blank line,
  then the texts of the rules that list the predicate in rule-name order, capped at 9000 UTF-8 bytes with
  the line counted against the cap. The line asks the agent to go on by the schema's steps, to record the
  hand-off in the run mark when the phase is done, and otherwise to say it is waiting, record `waiting` and end the turn.
  When another predicate blocks the same turn end, the parts are joined by one blank line in
  predicate-name order, and one `release` removes every record that block
  wrote. The release keeps its own 1 s window from the moment it is called; a lost lock keeps the
  records, which misses one reminder rather than repeating it. The block does not mark the rules
  delivered, so they still arrive at a listed skill.
- **A bad mark fails open.** An unreadable path, a non-regular file, a file over 65,536 bytes, invalid
  UTF-8, invalid JSON or a field that breaks the validity rules is a handler failure: the turn end is
  not blocked and the runtime shows the handler's failure notice. The mark is read once per turn end,
  before the session lock.
- **Foreground subagents.** With `conductor-phase-open` in the config's `stops` and a run mark not owned
  by another session, the main agent's Claude Code `Agent` or `Task` call without
  `run_in_background: false`, search agents included, is denied with the deny text so T3 shows the
  subagent's work; no rule needs to list the predicate. A missing or stale owner record is no owner, so
  the call is checked as the run's own. Completion ids are still applied, and a denied call records no
  child start. For subagents, OpenCode, `worktree`/`remote` isolation and a damaged mark the foreground
  check returns no deny, and the existing handling still decides the call. The deny text is
  `conductor-guards: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.`

A repository where `task-run` runs enables the shipped rule `conductor-run` ([Shipped rules](#shipped-rules)):

```markdown
---
pointer: "In a conductor run, hand off the phase before you stop; see task-run."
stops: ["conductor-phase-open"]
---

This worktree is a conductor run. Before you end the turn, finish the phase by the schema, or record the hand-off in the run mark as `task-run` says.

On Claude Code, start host subagents in the foreground (`Agent` with `run_in_background: false`), so the turn waits on the call and T3 shows the work. Ending the turn is the correct way to wait for work whose end the host reports to this thread and that does not block the turn: a subagent still running after its call (an OpenCode subagent, or a Claude Code subagent continued with `SendMessage` or started in the background before this rule) or a background command on Claude Code. The stop hook does not hold a turn while host subagents run; for other waits this stop comes once per phase, so say what you wait for, record `waiting` as `task-run` says and end the turn again. Do not poll in a loop with `sleep`, `git log` or `gh pr checks`; the schema's own waits are not polling.
```

## Head review gate

The proof `head-review` stops `gh pr ready` and `gh pr merge` while the PR body's `Head review:` line does not cover the PR head. Enable the shipped rule `head-review-ready`, and copy the CLI call and the workflow from [references/head-review.md](references/head-review.md); it also lists the owner settings and the open paths (`gh api`, the web UI, a self-attested record, an option value that spells `--undo` or `--disable-auto`).

## Check

```sh
node .agents/harness/conductor-guards/cli.mjs check
```

`check` fails when a copied file differs from the lock, or the rule engine is missing or too old.
`node .agents/harness/rule-engine/cli.mjs check` covers the settings and the rules.
