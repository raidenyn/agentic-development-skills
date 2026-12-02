## Context

`superspec-setup` has onboard (fresh install with a stamp) and update (`references/update.md`: three-way merge of a
stamped copy, seven marked shell blocks, a report under `openspec/superspec-updates/`, an undo). An unstamped copy is
refused by both. The RFC's Single source contract says each rule lives in one file and Superspec hooked rules only
remind. The owner decided in brainstorm that migrate replaces the schema folder with the fork's `main` (fork wins),
after a migration plan that the test and the report use. Real unstamped copies: this repository and `line-mcp`
(byte-equal to fork commit `e1c8f41`), veles (v5, own rule runtime `scripts/agent_rules.py`, rules in
`.agents/hooked-rules/` and `.agents/rules/`).

## Goals / Non-Goals

**Goals:** a planned, reported replace of an unstamped copy; every Superspec rule elsewhere asked and left in one
file; restating hooked rules become reminders; policy, reminder and stamp added; one revertible commit.

**Non-Goals:** keeping local schema edits; a closest-commit base; running migrate on a real repository; a shipped
tool; changes to the fork or the templates.

## Decisions

### D1 `references/migrate.md` with marked blocks
Like update: seven blocks `# migrate:prepare`, `plan`, `apply`, `record`, `report`, `commit`, `undo`, each one shell
call, POSIX `sh`, printing `stop: <reason>` and exiting 1 on failure. The integration test extracts and runs exactly
that text. `SKILL.md` (313 lines) gets a short Modes entry and links.

### D2 Work area `$(git rev-parse --absolute-git-dir)/superspec-migrate/`
Separate from `superspec-update/` so the two modes never read each other's state. Holds `src/` (clone), `ours/`,
`theirs/`, `plan`, `dropped.diff`, `exact-match`, `head`, `date`, `theirs-commit`, `applied`, `status-at-prepare`, `extra` (agent-written: every path outside the
schema folder that migrate writes or changes, one per line), `manifest` (hash of every schema entry and `extra` path,
written by `record`), `report.md` (draft) and `report-hash`. Nothing in the repository changes before `apply`.

`prepare` runs `openspec validate --all` itself and stops when the schema folder or any likely target
(`AGENTS.md`, `CLAUDE.md`, `.agents/harness.json`, `.agents/hooked-rules/`, `.agents/rules/`, `openspec/config.yaml`,
`openspec/decision-policy.md`, `openspec/specs/`) has uncommitted, untracked or staged changes,
and saves `git status --porcelain -z --untracked-files=all --no-renames` to `status-at-prepare` with a
`git hash-object --no-filters` (or `absent`) per listed path. `record` refuses an `extra` path that was dirty at
prepare, any path dirty at prepare whose hash or status changed (listed or not), and any path whose status changed
since prepare that is neither in the schema folder, in `extra`, nor the report, so every file migrate touches started equal to `HEAD` and undo can restore it without losing user work. The
source is `https://github.com/raidenyn/superspec`; `SUPERSPEC_SOURCE` overrides it for tests, prepare prints
`source: <url>`, and the prose says to stop and ask when it is not the default.

### D3 Plan
For every path in `ours` (HEAD's copy) or `theirs` (fork `main`): `unchanged`, `replaced`, `added`, `removed`,
written as `<kind><tab><path>` to `plan`. `plan` also writes `$work/dropped.diff` = `git diff --no-index ours theirs`
for `replaced` and `removed` paths. Without a base it holds fork changes and local edits alike; the report embeds it
under "Differences the replace dropped (local edits and fork changes alike)". `plan` also writes `exact-match`: the
first commit of `git rev-list main` whose `<c>:openspec/schemas/superspec` tree id equals `HEAD`'s, or `none`; the
report names it (an exact tree match, not a closeness heuristic). Alternative rejected:
closest-commit base plus three-way merge (owner).

### D4 Rules outside the schema folder are judgment, not a block
The agent reads the listed places (brainstorm Flow 3) and lists each Superspec rule with its file and lines. Kind:
`duplicate` (also stated in the new schema copy, the policy template or another file), `contradiction` (conflicts with
the fork's schema), `placement` (anywhere else). Each is asked with a recommendation: a step → schema copy; decide /
ask / stop → `openspec/decision-policy.md`; context that is not a step → stays in `config.yaml`; otherwise stays as the
single copy. Edits wait for the answers and happen after `apply`; each path outside the schema folder is listed in `$work/extra`.
An answer that edits the schema copy (placement, duplicate or contradiction) is an owner-approved edit on top of the
fork's folder, reported with its destination. An existing policy file is kept and gains the rows the answers add. A hooked rule that only fires at a Superspec step but states a repository rule is `kept`.

### D5 Reminder
Restating Superspec hooked rule → keep its front matter (triggers) and rewrite the body to a pointer that says when to
look again and where, or delete the rule when its triggers are within the reminder's; the reminder is the single home
of the reminder text. Install the reminder as onboard step 7 does. With another runtime (a
`.agents/hooked-rules/` folder, no `.agents/harness/hooked-rules/cli.mjs`, and a script in the repository that renders
the pointer block; a leftover folder with no such script gets the `AGENTS.md` line instead), write the reminder as a rule file named by that repository's naming rule, regenerate with its pointer command,
and keep an existing reminder under that name.

### D6 Apply, record, report, commit, undo
`apply` refuses if HEAD's copy changed since `prepare` or if a path the answers will write outside the folder was
already dirty at prepare, writes `theirs` over the folder (rewriting only differing files, deleting `removed`) and
writes a new stamp. The agent then carries out the answers and installs the policy and reminder, listing every path
outside the folder in `$work/extra`. `record` refuses an `extra` path that is absolute, has `..`, lies under the schema
folder or `.git/`, has a symlinked parent (checked from the nearest existing folder; a root-level path's parent is
`$root`), is a directory, is a symlink, is absent and not tracked at `HEAD`, is matched by `git check-ignore`, or was
dirty at prepare, and any unlisted path whose status changed since prepare; then it writes `manifest`. It runs after the
owner has seen the edits, and again after any approved fix; commit's and undo's refusal say "show the change, then run
record again". An owner who abandons before `apply` deletes `$work`; after `apply` and before `record`, runs `record`,
then `undo`. When `record` cannot pass (a path was dirty at prepare, or the owner's own work changed again), the only
exit is the reference's manual restore: restore the folder and tracked `extra` paths from `HEAD`, remove untracked
`extra` paths and the report, and delete `$work`; never add the owner's own work to `extra`, because `undo` would
remove it or commit it. `report` writes the draft into the pinned
`openspec/superspec-updates/` folder like update's block and records `report-hash`. Report in update's format with
`Base: none (unstamped copy; replaced by the fork)` plus the `exact-match` line, `Consistency check: not run (fork
wins); rules found: <N>, questions: <M>`, rows from `plan` (`taken from the fork`, destination `deleted`
for removed), from D4 (`duplicate`, `contradiction`, `placement`, `kept`; `kept` is an additive kind) and the dropped
differences section. `commit` and `undo` refuse when `git diff --quiet "$(cat $work/head)" HEAD -- <folder> <extra paths>` fails (a
commit during review took part of the migration). `commit` refuses when any schema entry or `extra` path differs from
`manifest`, an ignore rule covers any file under the folder or an `extra` path, the report hash
differs, or the index has staged changes on those paths; it stages exactly the folder, the report and `extra` with the
pathspec form; subject `chore: migrate the Superspec schema to <7>`. `undo` refuses on the same manifest mismatch,
then restores the folder and tracked `extra` paths from `HEAD`, removes untracked `extra` paths and the report (pinned
folder, hash check; skipped when no report was written yet), and deletes `$work`. Because `prepare` required every target to equal `HEAD`, restoring from
`HEAD` loses no user work.

## Risks / Trade-offs

- [Local schema edits are lost; the dropped diff also holds fork changes] → plan shown before apply; dropped diff in the report; the owner can re-apply.
- [Finding rules is judgment] → a fixed list of places to read and a recorded fixture run with a planted duplicate,
  doc rule and non-Superspec hooked rule.
- [Deviates from RFC "Migrate and update"] → owner's decision, stated in the PR; veles task should note it.
- [Source untrusted] → cloned after `--`, regular files only, nothing executed, diff shown before commit.

## Migration Plan

Additive instructions; onboard and update unchanged except the pointer wording. Rollback: revert the PR. A user's
migration is one commit they can revert.

## Open Questions

None.
