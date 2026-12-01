# Brainstorm: migrate an unstamped Superspec and place its rules

Input: [issue #112](https://github.com/raidenyn/agentic-development-skills/issues/112), under the accepted RFC
`openspec/design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md` (M2).

Status: approved by the owner on 2026-12-01, with one change to the task: the schema copy is replaced by the fork's
version instead of merged three-way from a closest upstream commit.

## Design Summary

### Intent

`superspec-setup` refuses an unstamped schema copy ("needs migration, which comes later"). Migrate brings such a copy
onto the fork: the schema folder becomes the fork's `main`, every Superspec rule held elsewhere in the repository ends
in exactly one file after the owner answers where, a restating hooked rule becomes a reminder, and the repository
gains the decision policy, the reminder and an install stamp, in one commit with a report.

### Owner's change to the task

- **Fork wins in the schema folder.** No closest-commit base and no three-way merge. Every file of the copy that
  differs from the fork's `main` is replaced by the fork's version; a file only the copy has is removed; a file only
  the fork has is added. No per-file question.
- **Planned first.** Before anything is written, migrate builds a migration plan: every path with its status against
  the fork. The plan is what the integration test checks, what the owner sees before the replace, and the source of
  the report's schema rows. What the replace drops is kept in the report as a diff, so no local edit is lost unseen.

Measured: this repository's copy and `line-mcp`'s equal fork commit `e1c8f41` (upstream v4) byte for byte, so for them
the plan only shows the fork's v6 changes.

### Flow

1. **Preflight.** `openspec validate --all` passes; the schema folder exists, has no stamp (a stamped copy goes to
   update) and no uncommitted, untracked or ignored files; the fork clones and has `main`; its schema folder holds only
   regular files.
2. **Plan.** Export the fork's schema folder and the repository's `HEAD` copy from Git's stored blobs into
   `$(git rev-parse --git-dir)/superspec-migrate/`, and classify every path: `unchanged`, `replaced` (differs; the
   fork's version is taken), `added` (fork only), `removed` (copy only). Print the plan and the diff copy → fork.
   Nothing in the repository changes.
3. **Find Superspec rules elsewhere.** Read `openspec/config.yaml` (`context`, `rules`, `operations`), every file
   under `.agents/hooked-rules/` and `.agents/rules/`, `AGENTS.md` (and `CLAUDE.md` it includes),
   `openspec/specs/`, every check that pins a rule file's path, and every file those point to for a Superspec step.
   A Superspec rule is one about a Superspec step, artifact, the ship flow or when to decide, ask or stop.
4. **Ask.** For each rule: stated in the new schema copy or another file too → `duplicate`; contradicts the new
   schema → `contradiction`; otherwise → `placement` (schema copy, decision policy, or stays where it is as the
   single copy). Each is asked with a recommendation; nothing is moved before the answer. A repository rule that only
   fires at a Superspec step but is not a Superspec rule is listed as kept and left unchanged unless the owner says
   otherwise.
5. **Apply.** Write the fork's folder over the copy and the stamp (`source`, `ref: main`, the fork commit, today).
   Carry out the answers: other files point to the rule, never restate it; no file overrides another. A restating
   Superspec hooked rule is rewritten to say when to look again and where, never what. Add
   `openspec/decision-policy.md` from the template (plus rows the answers add) and the reminder as onboard installs
   it; for a repository whose hooked rules are delivered by its own runtime, the reminder is a rule file named by
   that repository's rule (veles: `repo-superspec-reminder.md`), regenerated with its pointer command; an existing
   reminder is kept.
6. **Checks.** `openspec schema validate superspec`, onboard's Superpowers-name check, `openspec validate --all`.
7. **Report and commit.** Report at `openspec/superspec-updates/<YYYY-MM-DD>-<fork 7>.md` in update's format: base
   "none: unstamped copy, replaced by the fork", the fork commit, one row per plan entry and per rule found, the
   owner's answers, and the dropped local diff. Show the diff, wait for approval, one pathspec commit of only the
   migration's files. An undo before the commit restores them.

### Goals

- Migrate an unstamped copy (older, hand-edited) onto the fork with nothing dropped unseen.
- Each Superspec rule in exactly one file; hooked rules only remind.
- Onboard points an unstamped copy to migrate; no "not yet" / "comes later" line remains in the skill, the
  `superspec-onboarding` spec Purpose or the README row; description and "When to use" name migrating.

### Non-goals

- Keeping local schema edits (owner: fork wins; they are reported).
- Running migrate on veles, `line-mcp` or this repository; deciding veles's own files' homes.
- Changing the fork, the policy template's generic rows or the reminder text; any shipped tool.

### Constraints

- Instructions run with `git`, `openspec` and `diff`; no tool, no new dependency.
- Stamp shape frozen; report format as update landed it.
- `SKILL.md` under about 500 lines; description starts "Use when", at most 1024 characters.

## Alternatives Considered

### Alternative A: three-way merge from the closest upstream commit (the task as written)
- **Approach**: score fork commits by changed lines against the copy, take the closest credible one as base, run
  update's merge.
- **Pros**: keeps local edits; matches the RFC's "Migrate and update".
- **Cons**: a heuristic base and a threshold to tune; more questions for the owner.
- **Why not chosen**: the owner chose the fork's version over local edits.

### Alternative B: replace without a plan
- **Approach**: copy the fork over the folder and stamp it.
- **Pros**: shortest.
- **Cons**: local edits vanish with no record; nothing for a test or a report to check.
- **Why not chosen**: the owner asked for a planned migration for testing and the report.

### Alternative C: planned replace, fork wins (chosen)
- **Approach**: classify every path against the fork, show and report it, then replace.
- **Pros**: deterministic; testable; losses visible in the report.
- **Cons**: local edits must be re-applied by hand if wanted.

## Agreed Approach

C. The owner prioritised the fork's version and asked for a planned migration that the tests and the report use. Rule
placement outside the schema folder stays as the task describes.

## Key Decisions

| Decision | By |
|---|---|
| Schema folder: fork's `main` wins; no closest-commit base, no three-way merge | owner |
| A migration plan precedes the replace and feeds the test and the report | owner |
| Dropped local edits are kept as a diff in the report | proposed (owner rule: list losses first) |
| Instructions in `references/migrate.md` with marked shell blocks, like update | proposed |
| Rules outside the schema: duplicate / contradiction / placement, each asked with a recommendation | task |
| Reminder for another hooked-rule runtime follows that runtime's naming and pointer command | task assumption |

## Open Questions

None. The deviation from the RFC decision "Migrate and update" and from issue #112's acceptance criteria 1 and 7
(closest base; no credible base) is the owner's call and is listed in the PR.
