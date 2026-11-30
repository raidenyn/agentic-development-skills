## Design Summary

Input: task [#87 superspec-setup onboard](https://github.com/raidenyn/agentic-development-skills/issues/87),
milestone M1 of the accepted [RFC: Own the Superspec schema in a fork](../../design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md).
A task file from an accepted RFC is brainstorming's design approval (RFC, One schema): the scope, the
acceptance criteria and the contracts are settled, and only the task's open choices are decided here, by
the decision framework the RFC builds on, and listed under "Decided without you".

A new instruction-only skill, `skills/superspec-setup/`, onboards a git repository with no Superspec. It
replaces `~/.config/superspec-old/superspec-init` and the old `superspec-setup` skill and keeps all of their
features (the RFC's onboard inventory), then adds what the RFC asks for:

1. **Preflight.** `openspec` and `git` are installed, the shell is inside a git repository, and the commands
   run from its root. The OpenSpec version is checked against the fork's tested 2.2.0.
2. **OpenSpec.** `openspec init --tools <list> --profile custom --scope project --no-animation`, default
   `claude,opencode`. `--scope project` keeps the old behavior (skills written into the repository) and does
   not touch the machine-wide skill folders.
3. **Schema.** An existing `openspec/schemas/superspec/` is kept, and the skill says so (migrate and update
   are M2). Otherwise the fork's default branch is cloned shallowly into a temporary folder, the schema folder
   is copied unchanged, and an install stamp records the source and the fork commit.
4. **Config.** `schema: superspec` in `openspec/config.yaml`, keeping the other keys.
5. **Checks.** `openspec schema validate superspec`, and every `superpowers:<skill>` named in `schema.yaml`
   and `templates/` is installed for the agent. A failure stops onboard with a message naming what failed
   and what was already written.
6. **Decision policy.** `openspec/decision-policy.md` from the skill's generic template, kept if present.
7. **Reminder.** With the agent harness's hooked-rules handler installed: a hooked rule from the skill's
   template, the `superspec-finalize-pending` stop switched on, the `AGENTS.md` pointer block regenerated
   and both `check` and `pointers --check` run. Without it: one line in `AGENTS.md`.
8. **Finish.** `openspec schemas`, `openspec validate --all`, review the diff, and commit `openspec/`, the
   generated skill folders, and the reminder files.

The skill also keeps the old skill's "do not" list (never run upstream's global setup script, never commit
a schema without reviewing its diff) and its workflow cheat sheet, updated for v6.

## Alternatives Considered

### Alternative A: Instruction-only skill with templates in `references/` (chosen)
- **Approach**: `SKILL.md` lists the steps as shell commands the agent runs; the policy template and the
  reminder rule are files under `references/` that the agent copies.
- **Pros**: matches the RFC's agreed installer form (instructions only, `git`, `openspec`, `diff`); the
  templates are real files that tests and `check` can read as they are; follows `skills/feature-rfc/`.
- **Cons**: the agent runs each step, so a run can drift; the recorded runs in the PR are the evidence.
- **Why chosen**: it is the agreed decision; the drift risk is covered by explicit stop conditions.

### Alternative B: A shell script shipped in `assets/` (a port of `superspec-init`)
- **Approach**: keep `superspec-init` as a script inside the skill and have `SKILL.md` call it.
- **Pros**: deterministic; fewer agent steps.
- **Cons**: a shipped tool, which the task's out of scope rules out ("Any shipped tool: the RFC chose
  instructions only"); M2's three-way merge needs agent judgment anyway.
- **Why not chosen**: contradicts an agreed decision.

### Alternative C: Templates inlined in `SKILL.md`
- **Approach**: put the policy table and the rule text in code blocks inside `SKILL.md`.
- **Pros**: one file to read.
- **Cons**: the agent must extract text from fences, so copies drift; `SKILL.md` grows past what a run needs;
  the task's assumption in force puts the templates in `references/`.
- **Why not chosen**: contradicts the assumption in force and makes the templates untestable.

## Agreed Approach

Alternative A. `skills/superspec-setup/` holds `SKILL.md` (onboard, the do-not list, the cheat sheet) and
`references/decision-policy.md` (the policy template) and `references/superspec-reminder.md` (the hooked rule,
a complete rule file). An integration test installs the hook runtime and hooked-rules in a temp repo, copies
the reminder as onboard says, and runs `check` and `pointers --check`, so the template cannot drift from the
rule format. The skill joins `.claude-plugin/marketplace.json` and the README Skills table.

## Key Decisions

- **Install stamp** (open choice): `openspec/schemas/superspec/.superspec-source.yaml`, the name the RFC's
  inline spike proved still validates and lists. Keys: `source` (the fork URL), `ref` (`main`), `commit`
  (the full SHA), `installed` (date). A leading comment says it is the base for updates and is not edited.
- **Version check** (open choice): OpenSpec major version other than 2 stops; 2.x other than 2.2.0 goes on
  with a warning that it is not the tested version. Superpowers is checked by name, not version.
- **Superpowers check**: names come from `grep -ohE 'superpowers:[a-z0-9-]+'` over `schema.yaml` and
  `templates/`; each must be in the agent's available skills, or have a `<name>/SKILL.md` in one of the
  agent's skill folders (for Claude Code, the Superpowers plugin cache).
- **Reminder triggers** (open choice within the contract): `skills` lists the step skills the schema and
  workflow use (`openspec-new-change`, `-continue-change`, `-ff-change`, `-apply-change`, `-verify-change`,
  `-sync-specs`, `-archive-change`); `gates` on `gh pr create` and `gh pr ready` (before the command, in a
  context where the rule was not yet delivered, such as after a compaction); `commands` on `git push`
  (after it); `stops` on
  `superspec-finalize-pending`. The rule file is `.agents/hooked-rules/superspec-reminder.md`.
- **Reminder text**: says only where to look (`openspec instructions <step> --change <name>`; after
  archive, `finalize` in the schema copy; `openspec/decision-policy.md`), never what a step does.
- **Fallback rows not in the policy template**: the fork schema already states the feature-branch and
  worktree fallbacks in `finalize` (schema lines 381-418), so repeating them in the template would break
  Single source. The template holds the other rows of the RFC's appendix.
- **Existing files**: an existing schema, policy file, reminder rule or `AGENTS.md` line is kept and
  reported; onboard never overwrites.
- **Stop on failure**: files already written stay uncommitted, and the message lists them, so the owner
  can inspect or `git checkout`/`git clean` them.

## Decided without you

- Install stamp name and format (above).
- Version check wording (above).
- Reminder trigger lists and rule file name (above).
- The feature-branch and worktree fallbacks stay only in the schema, not in the policy template (Single
  source; found in the fork's `finalize`).
- The task's checks name the retired Python commands; this repo now runs `node scripts/skills.mts
  validate`, `claude plugin validate .` and `pnpm run check` (#97). Used those.
- An integration test for the reminder template, added as cheap drift protection.
- `openspec init` runs with `--scope project`, so skills land in the repository as with the old installer and
  no machine-wide folder changes.
- In a harness repository without `AGENTS.md`, onboard creates an empty one before `pointers`, which cannot
  run without it.

## Open Questions

None that block. M2 reads the stamp; its format is free to extend additively.
