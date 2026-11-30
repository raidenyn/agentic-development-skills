## Context

The RFC [Own the Superspec schema in a fork](../../design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md)
is accepted. Its first M1 task, the fork schema v6, is merged in `raidenyn/superspec` (`main` at `1469308`).
This task is the second: the installer. Today's installer, `superspec-init` (bash), and the old skill now live
in `~/.config/superspec-old/` and are read-only references.

What exists to build on:

- The hooked-rules handler (`skills/agent-harness-hooked-rules/`): rule file format, `stops` config in
  `.agents/harness.json`, `pointers` and `check` CLIs.
- `skills/feature-rfc/`: an instruction-only skill with `references/`.
- The fork schema names `openspec/decision-policy.md` in every step after brainstorm and already decides the
  feature-branch and worktree fallbacks in `finalize`.
- Superpowers skills it names: `brainstorming`, `writing-plans`, `using-git-worktrees`,
  `subagent-driven-development`, `executing-plans`, `test-driven-development`, `finishing-a-development-branch`.

## Goals / Non-Goals

**Goals:**

- An agent following the skill onboards a git repository with no OpenSpec to the fork's v6 schema plus
  install stamp, `schema: superspec`, a decision policy file and the reminder.
- Onboard keeps an existing schema (and every other existing file it would write) and says so.
- Onboard stops with a message if the schema does not validate or a named Superpowers skill is missing.
- Every item of the RFC's onboard inventory is in the skill.

**Non-Goals:**

- Migrate and update (M2), three-way comparison, reading the stamp.
- Conductor-only policy rows (slots, `blocked`, parking: #39).
- Any shipped tool or script; onboarding the owner's repositories, this one included.
- Changing the machine-wide OpenSpec config without the user.

## Decisions

### D1. Skill layout

```text
skills/superspec-setup/
  SKILL.md                         when to use, onboard steps, do-not list, cheat sheet
  references/decision-policy.md    the policy template, copied as is
  references/superspec-reminder.md the hooked rule, a complete rule file copied as is
```

The templates are whole files the agent copies with `cp`, so nothing is extracted from fences and a test can
read them. Alternative: templates inline in `SKILL.md` (rejected: drift, untestable, against the task's
assumption in force).

### D2. Onboard steps

`SKILL.md` gives each step as commands and its stop condition:

1. **Preflight.** `command -v openspec git`; `cd "$(git rev-parse --show-toplevel)"` or stop. `openspec
   --version`: a major other than 2 stops; anything but 2.2.0 warns (tested version) and goes on.
   The workflows the schema uses (`new`, `continue`, `ff`, `apply`, `verify`, `sync`, `archive`) must be in
   the machine's OpenSpec profile: read `openspec config list`. If one is missing, stop before
   `openspec init` (which would leave those skills out) and give the user the fork README's commands
   (`openspec config set profile custom`, `openspec config set workflows '[...]'`) to run before onboarding
   again; onboard never changes the global config itself. Last, snapshot
   `git status --short --untracked-files=all` so a later stop can name only the files onboard wrote.
2. **OpenSpec init.** `openspec init --tools <list> --profile custom --scope project --no-animation`,
   default `claude,opencode`; the user may name others (`openspec init --help`). `--scope project` writes the
   skills into the repository (`.agents/skills/`, `.claude/skills/`, …), as the old installer did, and leaves
   the machine-wide `~/.agents/skills/` alone. A rerun leaves `git status` clean.
3. **Schema.** If `openspec/schemas/superspec/` exists: keep it, report its stamp commit or "no stamp",
   and say update and migration come with a later version of the skill. Otherwise:
   `git clone --depth 1 https://github.com/raidenyn/superspec.git "$tmp/src"`, `commit=$(git -C "$tmp/src"
   rev-parse HEAD)`, `mkdir -p openspec/schemas` (`openspec init` does not create it; without it `cp` would
   spill the schema's files into `openspec/schemas/`), `cp -R "$tmp/src/openspec/schemas/superspec"
   openspec/schemas/`, then write the stamp.
4. **Config.** Set `schema: superspec` in `openspec/config.yaml`, replacing an existing `schema:` line or
   adding one at the top, keeping every other key.
5. **Checks** (stop on failure): `openspec schema validate superspec`; the Superpowers names from
   `grep -ohE 'superpowers:[a-z0-9-]+' openspec/schemas/superspec/schema.yaml
   openspec/schemas/superspec/templates/* | sort -u`, each in the agent's available skills or with a
   `<name>/SKILL.md` in the agent's skill folders (the fork at `1469308` names seven). The checks run on the
   schema the repository ends up with, kept or newly installed. The stop message names each failure and lists the files
   onboard wrote so far (`git status --short --untracked-files=all` entries not in the preflight snapshot; a file that was already
   modified and that onboard changed again is listed as "changed, was already modified"), left uncommitted.
6. **Decision policy.** If `openspec/decision-policy.md` is missing, copy `references/decision-policy.md`.
7. **Reminder.** See D4.
8. **Finish.** `openspec schemas` (lists `superspec`), `openspec validate --all` (no changes yet is fine),
   show `git status` and `git diff --stat`, skim the schema and policy diff, and commit `openspec/`, the skill
   folders `openspec init --scope project` wrote, and the reminder files, as one Conventional Commit if the
   repository uses them.

### D3. Install stamp

`openspec/schemas/superspec/.superspec-source.yaml`:

```yaml
# Written by superspec-setup: the fork commit this schema copy came from.
# superspec-setup reads it as the base of a three-way update. Do not edit.
source: https://github.com/raidenyn/superspec
ref: main
commit: <40-hex SHA>
installed: <YYYY-MM-DD>
```

A dotfile, so `openspec schemas` and `schema validate` ignore it (the RFC's spike checked this name). The
copy equals the fork's `main` plus this one file. M2 reads `commit` as the merge base; added keys are
compatible.

### D4. Reminder

With `.agents/harness/hooked-rules/cli.mjs` present:

1. Copy `references/superspec-reminder.md` to `.agents/hooked-rules/superspec-reminder.md` unless it exists.
2. In `.agents/harness.json`, add `superspec-finalize-pending` to `hooked-rules.stops` if it is absent, never
   twice, because the rule lists that stop and `check` fails on an unswitched predicate. (The handler knows
   only this predicate today; any future entries stay.)
3. Create an empty `AGENTS.md` if it is missing: `pointers` cannot run without it.
4. `node .agents/harness/hooked-rules/cli.mjs pointers`, then `check` and `pointers --check`; a failure stops.

The rule:

- `pointer`: "Superspec: before each step reread its instructions; decide by openspec/decision-policy.md"
- `skills`: `openspec-new-change`, `openspec-continue-change`, `openspec-ff-change`,
  `openspec-apply-change`, `openspec-verify-change`, `openspec-sync-specs`, `openspec-archive-change`
- `gates`: `gh pr create`, `gh pr ready` (deny once before the command, but only in a context where the rule
  was not delivered yet, e.g. after a compaction; a rule delivered at a skill never denies)
- `commands`: `git push` (after it)
- `stops`: `superspec-finalize-pending`
- Body: run `openspec instructions <step> --change <name>` before each step and follow it; after archive,
  reread `finalize` in `openspec/schemas/superspec/schema.yaml`; decide, ask or stop by
  `openspec/decision-policy.md`. Nothing about what a step does.

Without the hooked-rules handler: append one bullet with the same content to `AGENTS.md` (create the file if
missing), unless a line mentioning `openspec/decision-policy.md` and `openspec instructions` already exists.

### D5. Policy template

A short header (what the file is, the single home for when to decide, ask or stop; edit it to fit the
repository; how to ask) and one table, Situation | Action, from the RFC appendix:

| Situation | Action |
|---|---|
| An open design choice; internal structure and names; wording no document fixes | Decide |
| An assumption contradicted by the code, with an obvious fix inside scope | Decide, list in the PR |
| A new dependency that the task or design names, or that replaces no library doing a similar job, maintained and at a current supported version | Decide, list in the PR |
| Any other new dependency | Ask |
| An unrelated failing check | Retry twice, then fix or report in the PR |
| A contract needs an additive extension | Decide, list in the PR |
| A contract's logic must change, or a change is not backward compatible | Stop; collect the evidence; propose a brainstorm |
| A write-access PR comment that reads two ways | Ask in the PR thread; continue with the rest |
| A procedural question from a framework skill whose every option completes the change | Take the option that continues the ship flow; list in the PR |
| No row fits | Ask |

"Ask" means ask in the session (in a conductor-started run, the task thread): the question, the options with
their consequences and a recommendation, then wait. "List in the PR" means record the call where the schema
step says; the template does not restate where that is (Single source). Dropped from
the ADR: task size, real devices, parking (conductor rows come with #39). The feature-branch and worktree
fallbacks are not rows: the schema's `finalize` holds them.

### D6. Test

`tests/integrations/superspec-setup/reminder.test.mts`, modeled on `tests/integrations/hooked-rules/cli.test.mts`:
a temp repo with an empty `AGENTS.md` (D4 step 3), `hook-runtime install`, `hooked-rules install`, copy the
template as D4 says, switch the stop on, run `pointers`, then assert `check` and `pointers --check` exit 0 and
the `AGENTS.md` block names the rule. A second test starts with the stop already on, applies the merge, and
asserts no duplicate and `check` exits 0. Content tests assert the rule body names `openspec instructions` and
`openspec/decision-policy.md`, and that the policy template has the "No row fits" row and does not restate the
schema (no `finalize copies`, no `change/<change-name>`). This guards drift between the templates and the rule format;
the onboard flow itself is proved by the recorded runs.

## Risks / Trade-offs

- [An agent skips or reorders a step] → each step has an explicit stop condition and the finish step lists
  the expected results; the recorded runs check the flow.
- [Superpowers detection differs per host] → two accepted proofs: the agent's skill list, or a `SKILL.md`
  on disk; the skill names the Claude Code plugin cache and the OpenCode skill folder.
- [The gate rarely fires, because the step skills usually deliver the rule first] → intended: it covers
  contexts where nothing delivered it (after a compaction, a fresh context); the retry passes.
- [Global OpenSpec workflows missing] → reported with the fix command, not changed silently.
- [The fork's `main` moves] → the stamp records the commit actually installed.

## Migration Plan

None: a new skill. It ships at the next manual release. Until then the recorded runs load it through
`ln -s <checkout>/skills/superspec-setup ~/.claude/skills/superspec-setup`. Rollback is reverting the PR.

## Open Questions

None.
