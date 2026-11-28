## Why

veles-android's stop reminder is hard-coded in its Python rule engine. After a session ran the OpenSpec apply skill, the reminder blocks the turn end once while a change has an apply receipt and no finalize receipt. veles's onboarding (#23) needs that reminder in the Node hooked-rules tool, which rejects `stops` today. The RFC moves it from hard-coded to switched on by config. OpenSpec 2 removed the `/opsx:*` commands, so the `opsx:` alias table the RFC row names has nothing left to resolve. Rules that still list those names must be found, not silently ignored.

## What Changes

**`stops` in rule files**
- From: a rule that lists `stops` is an error naming the key as not supported.
- To: a rule may list `stops: ["superspec-finalize-pending"]`. Each entry must be a known predicate, and the predicate must be switched on in `.agents/harness.json`. `requires` and `exempt` stay unsupported.
- Reason: veles's `repo-superspec-closeout` rule uses it.
- Impact: non-breaking; rules that list `stops` were errors before.

**Config section**
- From: `"hooked-rules": {}`; any key is an error.
- To: `"hooked-rules": {"stops": ["superspec-finalize-pending"]}` switches the predicate on. An unknown key or predicate is an error for `install`, `update` and `check`.
- Reason: the RFC's "switched on by config".
- Impact: non-breaking; an empty section keeps today's behaviour.

**Stop reminder at turn end**
- The handler now also handles `turn.end`.
- The turn end it acts on must be in the main context, with no running subagents, in a session that invoked `openspec-apply-change`.
- At such a turn end, the change must be one the session named in a successful `openspec … --change <name>` call. It must have `apply.md`, no `finalize.md`, no archived copy, and no failed verify for its newest iteration. For that change, the handler blocks once per phase. The block text is a line naming the change, followed by the texts of the rules that list the predicate.
- If the block is not delivered, its record is removed again.

**`opsx:` skill names**
- From: an `opsx:<x>` entry in `skills` is accepted, and it never matches anything.
- To: it is a rule error that names the OpenSpec 2 skill to list instead (for example, `opsx:apply` names `openspec-apply-change`).
- Reason: OpenSpec 2 removed `/opsx:*`. This deviates from the RFC row's "`opsx:` names", and the plan amendment is recorded on #18, #23 and #10.
- Impact: veles's rules must drop their `opsx:` entries during its onboarding.

**This repository**
- `.agents/harness.json` switches the predicate on.
- A new rule `repo-superspec-finalize.md` reminds to verify and finalize after apply.
- The pointer block is regenerated.

**Release**
- hooked-rules goes from 0.1.0 to 0.2.0. The installed copy is refreshed with `pnpm run harness:update`, and the skill's Onboard section documents the switch.

## Capabilities

### New Capabilities

- `openspec-stop-reminder`: the `superspec-finalize-pending` turn-end reminder. Covers arming by the apply skill, the session change set, the receipt checks across worktrees, the once-per-phase block with its record and release, coexistence with other turn-end blocks, and the config switch.

### Modified Capabilities

- `hooked-rules-delivery`: rule files may list `stops` (no longer "not supported"); `opsx:` skill names are rule errors; the config section accepts `stops`; this repository delivers a stop rule.

## Impact

- `src/hooked-rules/` changes:
  - The handler gains `turn.end`.
  - `lib/rules.mts` changes how it parses `stops` and validates `opsx:` names.
  - A new `lib/stops.mts` holds the predicate and the receipt checks.
  - A new `lib/session.mts` holds the session state.
  - The CLI validates the config.
- `tool.json` goes to 0.2.0. `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/` are regenerated.
- `skills/agent-harness-hooked-rules/SKILL.md` documents the config switch and the OpenSpec 2 names.
- Tests for the handler, the rule parsing and the CLI are in `tests/agent-harness/`.
- In this repository, the changes are `.agents/harness.json`, `.agents/hooked-rules/repo-superspec-finalize.md` and the `AGENTS.md` pointer block.
- No change to the hook runtime or its handler interface.
