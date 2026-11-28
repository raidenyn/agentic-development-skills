## Design Summary

Issue raidenyn/agentic-development-skills#18 (`agent-harness/m2-rule-delivery/3`): the OpenSpec stop reminder works, switched on by config, in the Node hooked-rules tool. The issue also names the `opsx:` skill names, which this design settles differently than the RFC row assumed (see Key Decisions).

**Why.** veles-android's Python engine (`scripts/agent_rules.py`) hard-codes a stop gate. When a session that invoked `openspec-apply-change` ends its turn, and a change it named has `apply.md` but no `finalize.md`, the turn end is blocked once for that phase with a line naming the change and the text of the rules that list the `superspec-finalize-pending` stop. The RFC row "OpenSpec stop reminder, `opsx:` names" moves this from hard-coded to switched on by config. veles's onboarding (#23) needs it to run its `repo-superspec-closeout` rule from the copied code. hooked-rules 0.1.0 rejects `stops` as not supported.

**What OpenSpec 2 changed.** OpenSpec 2.x removed the 1.x `/opsx:*` command files, and `openspec update` deletes them. Skills have fixed names (`openspec-apply-change`, `openspec-sync-specs`, …), invoked as `/openspec-<name>` on Claude Code and OpenCode. veles already installs only `openspec-*` skills (`.claude/skills/`, `.agents/skills/`). An `opsx:` alias table therefore has nothing left to resolve: a rule entry `opsx:apply` can never match an event.

**Shape.**

- `.agents/harness.json` `"hooked-rules": {"stops": ["superspec-finalize-pending"]}` switches the predicate on. The section accepts `stops` as its only key. The known predicates are just `superspec-finalize-pending`.
- A rule file may now list `stops`. Each entry must be a known predicate, and the predicate must be switched on in the config. Otherwise the rule is an error that says how to fix it. `requires` and `exempt` stay unsupported in this change (#17 owns `requires`).
- A `skills` entry that starts with `opsx:` is a rule error. The error names the OpenSpec 2 skill (the table from the OpenSpec "Upgrade to 2.0" guide).
- The handler subscribes to `turn.end`. At a main-context turn end with no running subagents, in a session that invoked `openspec-apply-change` (a Skill call or a `/openspec-apply-change` prompt, not a SKILL.md read), it checks the session's change set. The first pending change whose phase (newest apply iteration, verify state) has no stop record gets one block. The block text is a stop line naming the change, followed by the capped texts of the rules that list the predicate.
- The session state lives beside the per-agent ledgers, in the session directory: the change set (names from successful `openspec` shell calls with `--change <name>`, newest 20), the apply flag, and the stop records (newest 40).
- The receipt checks match veles's predicate:
  - It searches this checkout, the main working tree and up to 32 linked worktrees.
  - An archived copy or a `finalize.md` anywhere clears the change.
  - A ticked FAIL in the `verify.md` for the newest iteration clears it.
  - A receipt over 64 KiB clears it silently.
  - Unreadable files fail open with the handler's manual.
- A block's record is written with the block. If the runtime calls the block's `release` (the block was not delivered), the record is removed again.
- This repository switches the reminder on. It gets a rule `repo-superspec-finalize.md` that lists the predicate and the apply, verify and archive skills, and its harness.json gets the `stops` entry.

## Alternatives Considered

### Alternative A: Config switch, `opsx:` names are a rule error
- **Approach**: `stops` list in the `hooked-rules` config section. The arming skill is fixed to `openspec-apply-change`. There is no alias table, and an `opsx:` skill entry is a load error that names its OpenSpec 2 skill.
- **Pros**: honours the RFC's "switched on by config"; a repo without Superspec pays nothing; stale veles entries surface at session start and in `check`, so the onboarding cannot miss them; no dead feature.
- **Cons**: veles's onboarding must rewrite `repo-superspec-closeout.md` and any other rule that lists `opsx:` names.
- **Why chosen**: picked by the owner.

### Alternative B: A plus a configurable alias map
- **Approach**: as A, with `"skillAliases": {"opsx:apply": "openspec-apply-change", …}` in the config section, so OpenSpec 1.x repos keep working.
- **Pros**: a 1.x repo works unchanged.
- **Cons**: no target repo runs OpenSpec 1.x; the RFC's three repositories are on 2.x skills; an alias feature nobody uses still needs tests and docs.
- **Why not chosen**: it serves no repository today.

### Alternative C: The rule's `stops` entry is the only switch
- **Approach**: no config key; any rule listing `superspec-finalize-pending` turns the reminder on.
- **Pros**: least surface.
- **Cons**: drops the RFC's "switched on by config"; a copied rule file silently arms a repo that does not use Superspec receipts.
- **Why not chosen**: the config switch is the RFC's stated change, and it costs one key.

## Agreed Approach

Alternative A, and this repository switches the reminder on with its own rule (owner's choice, 2026-11-28).

## Key Decisions

- **No `opsx:` names (deviation from the RFC row's wording).** OpenSpec 2 removed `/opsx:*`. The row's "`opsx:` names" becomes "`opsx:` names are reported as errors". This is a plan amendment, to be recorded on #18 and #23 (the veles rules must drop `opsx:` entries) and on the plan issue #10.
- **The arming skill is fixed** to `openspec-apply-change`. A SKILL.md read delivers rules but does not arm, as in veles, so a reviewer that only opens the apply skill is never blocked.
- **No block at a subagent's turn end or while subagents run** (`background > 0`). veles only checked the subagent case. The runtime's `background` count is newer, and a parent waiting on subagents will end its turn again.
- **Coexists with the verify gate.** The runtime joins `block` texts in handler-name order (`hooked-rules` before `verify-gate`). Both can block the same turn end. The stop line says to run verify first.
- **Record undone on release.** veles wrote the record in the same transaction as the block. The Node runtime offers `release` for an undelivered block, and the handler uses it so an undelivered reminder is not lost.
- **Change names**: only `--change <name>` / `--change=<name>` (quoted or not) on a successful shell command that contains `openspec`, the form every OpenSpec 2 skill uses. Store-scoped changes (`--store`) keep their receipts outside this checkout. They are not found and never block, which is the safe side.
- **Config errors**: an unknown key or predicate in the section is an error for `install`, `update` and `check`. At runtime, a rule naming a predicate the config does not switch on is a rule error reported at session start.

## Open Questions

- None blocking. veles's exact stop line text is reused, with "finalize pushes and creates the PR without asking" softened to "run finalize", because that authorization is veles's policy, not this tool's. The rule text carries a repository's own policy.
