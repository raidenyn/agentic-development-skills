# Migrate an Unstamped Superspec Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `superspec-setup` migrates an unstamped Superspec copy: a planned replace by the fork's `main`, every
Superspec rule elsewhere asked and left in one file, policy, reminder, stamp, report, one commit.

**Architecture:** A new reference `skills/superspec-setup/references/migrate.md` holds seven marked POSIX shell blocks
(`# migrate:prepare`, `plan`, `apply`, `record`, `report`, `commit`, `undo`) for the mechanical work, with the judgment (rule search,
questions, reminder rewrite, report) as prose between them, exactly like `references/update.md`. An integration test
runs the blocks' text against temp repositories; a recorded fixture run proves the judgment parts.

**Tech Stack:** POSIX `sh`, `git`, `openspec`; Node 24 `node:test` strict `.mts` for the test.

**Spec:** `openspec/changes/migrate-unstamped-superspec/specs/superspec-migration/spec.md`,
`specs/superspec-onboarding/spec.md`, `design.md` (D1–D6), `brainstorm.md`.

## Global Constraints

- Instructions only: `git`, `openspec`, `diff`; no shipped tool, no new dependency.
- Stamp keys exactly `source`, `ref`, `commit`, `installed`, with update's two comment lines; `ref: main`.
- Default source `https://github.com/raidenyn/superspec`; the blocks read `SUPERSPEC_SOURCE` to override it (tests); prepare prints `source: <url>` and the prose says to stop and ask when it is not the default.
- Report path `openspec/superspec-updates/<YYYY-MM-DD>-<first 7 of fork commit>.md`; header and table as update's report.
- Commit subject `chore: migrate the Superspec schema to <7>`.
- `SKILL.md` under about 500 lines; description starts "Use when", at most 1024 characters, no `<` `>`.
- Biome limits apply to the test file: functions ≤ 80 lines, cognitive complexity ≤ 15.
- Never say migration is missing, "not yet", "not in this version" or "comes later" anywhere.

## Review Focus

- A copy whose folder has untracked or ignored files: prepare stops, nothing written (test `prepare stops without writing`).
- A file name with a space in a new subfolder the fork adds: plan lists it `added`, apply creates the folder and writes it (fixture `sub/new file.md`).
- An `extra` path outside the guarded targets that was dirty at prepare (`docs/x.md`): record stops and the edit survives (test `record refuses a path dirty at prepare`).
- A likely target (`AGENTS.md`) already modified before prepare: prepare stops, so undo can never wipe it (test `prepare stops without writing`).
- A migrated file edited after `record`: commit and undo both refuse (test `a file changed after record blocks commit and undo`).
- The repository's other staged work: commit leaves it staged (test `migration is one commit`).
- Undo after the agent added the policy and reminder: both untracked files removed, tracked `AGENTS.md` restored (test `undo restores`).

---

### Task 1: Migrate blocks and their test

**Files:**
- Create: `tests/integrations/superspec-setup/migrate.test.mts`
- Create: `skills/superspec-setup/references/migrate.md`

**Interfaces:**
- Produces: work area `$(git rev-parse --absolute-git-dir)/superspec-migrate/` with `src/`, `ours/`, `theirs/`,
  `plan` (`<kind>\t<path>`, kinds `unchanged|replaced|added|removed`, LC_ALL=C sorted), `dropped.diff`, `head`,
  `date`, `theirs-commit`, `applied`, `exact-match`, `status-at-prepare`, `extra` (agent-written, one repository path per line outside the schema folder:
  policy, reminder, `AGENTS.md`, `.agents/harness.json`, rule files edited by answers), `manifest` (written by
  `record`: `<blob hash> <path>` for every file under the schema folder and every existing `extra` path, `absent
  <path>` for a deleted one), `report.md` (draft), `report-hash`.
- Targets prepare guards (constant `targets` in prepare): `AGENTS.md CLAUDE.md .agents/harness.json
  .agents/hooked-rules .agents/rules openspec/config.yaml openspec/decision-policy.md openspec/specs`.
- Prepare prints `source: <url>`, `fork: <sha>`, `work: <path>`, `report: <path>`.

- [ ] **Step 1: Write the failing test.** Copy the small helpers of `update.test.mts` that are needed (`run`, `ok`,
  `stops`, `blocks` keyed by `# migrate:<name>`) and an `openspec` stub that exits 1 when `STUB_VALIDATE_FAILS=1`.
  Fixture: fork temp repo with `${DIR}/a.md` `a\n`, `${DIR}/fork only` `x\n`, `${DIR}/gone.md` `g\n`; second fork
  commit edits `a.md` to `a2\n`, deletes `gone.md`, adds `new.md` and `sub/new file.md`. Consumer: the base files, no stamp, a committed
  `AGENTS.md`, then a committed local edit `a.md` → `mine\n` and a local-only `local.md`. Run blocks with
  `SUPERSPEC_SOURCE=<fork.dir>`. Unrelated staged work is staged before prepare. Tests:
  - `prepare stops without writing`: stamped copy → /has a stamp; follow references\/update\.md/; untracked and
    ignored file in the folder → /uncommitted, untracked or ignored/; modified `AGENTS.md` → /AGENTS\.md has
    uncommitted changes/; missing folder; fork without `main`; `STUB_VALIDATE_FAILS=1` → /openspec validate --all
    fails/; `git status --porcelain --ignored` unchanged after each.
  - `plan classifies every path and writes nothing`: plan is exactly `a.md replaced`, `fork only unchanged`,
    `gone.md removed`, `local.md removed`, `new.md added`, `sub/new file.md added`; consumer `git status` empty;
    `dropped.diff` contains `mine`; `exact-match` is `none`, and is the fork's first commit for a consumer without the
    local commit.
  - `update points an unstamped copy to migrate`: `update:prepare` on the unstamped consumer stops
    /references\/migrate\.md/.
  - `apply makes the folder the fork plus a stamp`: every file equals fork `main`'s, `local.md` gone, stamp `commit:`
    equals fork head, `source:` equals `SUPERSPEC_SOURCE`, `sub/new file.md` exists.
  - `migration is one commit`: stage an unrelated file; after apply write `openspec/decision-policy.md`, append to
    `AGENTS.md`, list both in `extra`; run record, write `report.md`, run report and commit. `git show --name-only HEAD`
    = changed schema files + stamp + report + the two extras; unrelated file still `A `; subject
    `chore: migrate the Superspec schema to <7>`; after unstaging it, `git revert --no-edit HEAD` restores the copy.
  - `a file changed after record blocks commit and undo`: edit `AGENTS.md` after record → commit stops /changed after
    it was recorded/, undo stops the same, file keeps the edit; with the report already written, running record again lets commit through.
  - `record refuses a path dirty at prepare`: `docs/x.md` modified before prepare (not a guarded target), listed in
    `extra` → record stops /dirty before the migration/, file keeps its edit; an unlisted changed `docs/y.md` → record
    stops /not listed in extra/; an unlisted `docs/x.md` dirty at prepare and edited again → record stops
    /changed since prepare/; an ignored existing file or a directory listed in `extra` → stop.
  - `record refuses unsafe paths`: `.git/config`, `../x`, `/tmp/x`, a path under a symlinked folder → stop.
  - `undo restores before the report`: apply, extras, record, then undo with no report → same result as below.
  - `undo restores`: after apply, extras, record and report, undo → `git status --porcelain` shows only the
    pre-staged file, `AGENTS.md` equals HEAD, policy file and report gone.
- [ ] **Step 2:** `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/superspec-setup/migrate.test.mts` → FAIL (`migrate.md` missing).
- [ ] **Step 3: Write `migrate.md` blocks.** Model each on update.md's block of the same role (`export_tree` from
  blobs; report folder pinning and noclobber from `update:report`). `prepare` reads
  `source="${SUPERSPEC_SOURCE:-https://github.com/raidenyn/superspec}"`, runs `openspec validate --all`, checks the
  folder and `targets` with `git status --porcelain --untracked-files=all` (plus `--ignored` for the folder) and
  `git diff --cached --quiet -- "$dir" $targets`; saves `status-at-prepare` (`git status --porcelain -z
  --untracked-files=all --no-renames`) and `dirty-hashes` (`<git hash-object --no-filters | absent> <path>` per path in
  it); prints `source:`. `plan` compares paths with `cmp -s` and writes `exact-match` from `git rev-parse <c>:$dir` over `git rev-list main`
  in the clone against `git rev-parse HEAD:$dir`. `apply` refuses when HEAD changed the folder since
  prepare, rewrites only differing files, deletes `removed`, writes the stamp. `record` refuses an `extra` path that
  is absolute, contains `..`, lies under the schema folder or `.git/`, is a directory, matches `git check-ignore`, has a
  symlinked parent
  (`d=$(dirname "$p")`; walk `d` up to its nearest existing folder; expect `pwd -P` of it to equal `$root` when it is
  `.`, else `$root/$d`), or is in `status-at-prepare`, and any path
  changed since prepare that is neither under the folder, in `extra`, nor the report path (from `$work/date` and
  `theirs-commit`), and any path in `dirty-hashes` whose hash changed; then writes `manifest`; it may run again. `commit` and `undo` recompute the
  manifest and refuse when `git diff --quiet "$(cat "$work/head")" HEAD -- "$dir" <extra paths>` fails, on any
  difference ("changed after it was recorded; show the change, then run record again"), a report differing from `report-hash`, or staged changes on those paths.
  `commit` stages folder + report + `extra` with `git add -A --` and commits with the pathspec form. `undo` runs
  `git restore --source=HEAD --staged --worktree` on the folder and tracked `extra` paths, `git clean -fdx` on the
  folder, removes untracked `extra` paths and the report (pinned folder; skipped when `report-hash` is missing and
  no file is at the report path; refused when a file is there without a recorded hash), deletes `$work`.
- [ ] **Step 4:** rerun the same command → every test PASS; `pnpm run lint` clean.
- [ ] **Step 5:** commit `feat(superspec-setup): migrate an unstamped Superspec copy`.

### Task 2: Judgment prose in `migrate.md`

**Files:** Modify `skills/superspec-setup/references/migrate.md`.

- [ ] **Step 1:** Between plan and apply, add "Find Superspec rules": the places (spec requirement list), what
  counts as a Superspec rule (about a step, an artifact, the ship flow, or deciding/asking/stopping), the three kinds
  with the recommendation table from design D4, "wait for the owner; write nothing for a rule before its answer",
  `kept` for repository rules at Superspec steps, and "after the answers the rule's text is in one file; search for it".
- [ ] **Step 2:** After apply: carry out answers; rewrite a restating Superspec hooked rule to a pointer (keep front
  matter triggers; body names only when to look again and where) or delete it when its triggers are within the
  reminder's, which holds the reminder text; install policy (onboard step 6)
  and reminder (SKILL.md "Reminder"), or for another runtime (`.agents/hooked-rules/`, no
  `.agents/harness/hooked-rules/cli.mjs`, and a repository script that renders the pointer block): a rule file named
  by that repository's rule-naming rule, regenerated with its pointer command, an existing reminder under that name
  kept; a leftover folder with no such script gets the `AGENTS.md` line. A placement into the schema copy is edited
  after apply and reported. So is a duplicate or contradiction answer that edits it. An existing policy file is kept and
  gains the rows the answers add. List each written path outside the folder in `$work/extra`, then run `record` after
  the owner has seen the edits; after any approved fix, run `record` again. An owner who abandons after `apply` and
  before `record` runs `record`, then `undo`; when `record` cannot pass, the manual restore under Apply's "Stop if"
  leaves out every path dirty at prepare; one who abandons before `apply` deletes `$work`. When prepare prints a
  `source:` that is not the default, stop and ask.
- [ ] **Step 3:** Checks (link SKILL.md step 5 loop; do not copy), report format (update's header with
  `Base: none (unstamped copy; replaced by the fork)`, an `Exact match: <exact-match>` line,
  `Consistency check: not run (fork wins); rules found: <N>, questions: <M>`, kinds incl. `placement` and `kept`, and
  a section "Differences the replace dropped (local edits and fork changes alike)" embedding `dropped.diff`); draft in
  `$work/report.md`, run the `report` block, show the diff, wait for approval, run `commit`. Stop conditions per block. Note `kept` as an additive report kind.
- [ ] **Step 4:** `node scripts/skills.mts validate`; commit `docs(superspec-setup): migrate rule placement`.

### Task 3: Wording

**Files:** `skills/superspec-setup/SKILL.md`, `skills/superspec-setup/references/update.md` (intro line 6–7, prepare
stop line 38, the `needs migration` bullet), `README.md:19`, `.claude-plugin/marketplace.json:89`,
`openspec/specs/superspec-onboarding/spec.md` Purpose, `openspec/specs/superspec-migration/spec.md` Purpose.

- [ ] **Step 1:** SKILL.md description adds "migrating an unstamped, older or hand-edited Superspec copy onto the
  fork"; "When to use" bullet replaces "Not for migrating…"; Modes "Migrate" links `references/migrate.md`; step 3
  note and "Do not" last bullet say an unstamped copy goes to migrate; Modes' "never copy over an existing schema" and
  "Do not"'s "Copy a schema over an existing one, or claim a copy was migrated" become "except through migrate's plan
  and the owner's approval". update.md's stop text becomes
  `no stamp: this copy needs migration; follow references/migrate.md` (keeps `needs migration`, so
  `update.test.mts:501` and the `update.md:73` bullet key stay unchanged; no existing test is edited); the intro and
  the bullet point to migrate. New Purpose texts — `superspec-migration`: "Bring an existing Superspec schema copy to
  the fork's current version. Update merges a stamped copy three-way and keeps the repository's edits; migrate replaces
  an unstamped copy with the fork's, reports what it dropped, and places the repository's Superspec rules in one file
  each." `superspec-onboarding`: last sentence becomes "`superspec-migration` covers update and migrate."
- [ ] **Step 2:** `grep -rniE "migrat[^.]*(comes later|not in this version|not yet)|Not for migrating" skills/superspec-setup README.md .claude-plugin/marketplace.json` → no hits; `sed -n "/^## Purpose/,/^## Requirements/p" openspec/specs/superspec-onboarding/spec.md openspec/specs/superspec-migration/spec.md | grep -niE "later|not yet|not in this version"` → no hits. The main-spec requirement texts (`superspec-onboarding` "Existing schema kept") change only at sync, so rerun `grep -rniE "migrat[^.]*comes later" openspec/specs/superspec-onboarding openspec/specs/superspec-migration` after finalize's sync → no hits.
- [ ] **Step 3:** `node scripts/skills.mts validate && claude plugin validate .`; commit `docs(superspec-setup): point unstamped copies to migrate`.

### Task 4: Proof

**Files:** Create `openspec/changes/migrate-unstamped-superspec/run/commands.md`, `run/report.md`, `run/migrate.diff`.

- [ ] **Step 1:** Scratch repo under the session scratchpad: `git archive e1c8f41 openspec/schemas/superspec` from the
  fork, no stamp, plus a local edit; `openspec/config.yaml` `rules.tasks` restating "after apply run verify";
  `.agents/hooked-rules/repo-superspec-finalize.md` (this repo's text) and a `repo-commit-types.md`; harness installed
  via this repo's `.agents/harness/` copy; `docs/workflow.md` with a Superspec rule found nowhere else. Commit.
- [ ] **Step 2:** Run migrate as written, recording every block, the plan, each question with its recommendation and
  the answer (the doc rule's answer is "schema copy": record `git diff --no-index <fork folder>
  openspec/schemas/superspec` showing only that edit and its `placement` row), the report, `grep -rn "<rule text>"` showing one file, the rewritten or deleted hooked rule, `repo-commit-types.md`
  unchanged, the three checks, `git log -1 --stat`.
- [ ] **Step 3:** Second small fixture for another runtime: `.agents/hooked-rules/` with an existing
  `repo-superspec-reminder.md`, a stub pointer script like veles's `scripts/agent_rules.py`, no
  `.agents/harness/hooked-rules/cli.mjs`. Record that the reminder is kept, no second one appears, and the pointer
  block is regenerated by the script.
- [ ] **Step 4:** `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`; tick tasks.md; commit `docs: record the migrate fixture run`.
