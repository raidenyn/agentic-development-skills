# Superspec Authoring Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the released skills work with both Superspec layouts and register the `change.apply.completed` lifecycle action.

**Architecture:** Apply the tested bridge patch three-way, sweep what it never saw, then extend the instruction-only `superspec-setup` skill with one lifecycle shell block that onboard, update and migrate share. No code under `src/`.

**Tech Stack:** Markdown skills with POSIX shell blocks; `node:test` integration tests (`.mts`, Node built-ins only).

**Spec:** `openspec/changes/release-superspec-authoring-bridge/` — `design.md`, `specs/`, `tasks.md` (ids below are its checkboxes; tick each when its task is done).

## Global Constraints

- Old-layout fallback wording: "`<new entry point>` when present, else `<old path>`".
- OpenSpec "2.3.0 or newer is recommended (2.3.0 tested)"; stop only on a major version other than 2.
- No change under `src/`, `scripts/`, `skills/*/assets/`, `.agents/harness/` or `openspec/schemas/`; no new dependency.
- `skills/task-run/SKILL.md` stays at 85 lines or fewer; a `SKILL.md` stays about 500 lines or fewer.
- Tests are strict `.mts` in `tests/integrations/`, assert no wall-clock time, functions within Biome's 80-line and complexity-15 limits.
- Commits follow Conventional Commits and end with the session's attribution line.
- The pull request body says `Refs #195`, never `Closes`.

## Review Focus

- A consumer's `config.yaml` with CRLF line ends or no final newline: the block stays valid YAML and no line is glued; the appended lines are LF, so a CRLF file gets mixed line ends, which is accepted (Task 3).
- A commented example `# lifecycle:` in the config (as `openspec init` leaves comments): appended, not reported `merge:` (Task 3).
- A config with a quoted `"lifecycle":` key: `merge:`, never a second key (Task 3).
- Other staged work during update's lifecycle commit: it stays staged and out of the commit (Task 4).
- A repository whose schema copy is still the old layout: no skill pointer is left without its fallback (Task 2 sweep rules; checked by reading the diff).

---

## Task 1: Apply the bridge patch (tasks 1.1)

**Files:** the fifteen files of the patch (see design.md).

- [ ] **Step 1:** Fetch and check the patch, outside the repository:

```bash
p=openspec/changes/archive/2026-12-16-restructure-superspec-authoring/proof/cutover/consumer-bridge.patch
patch="$(git rev-parse --git-dir)/consumer-bridge.patch"
git -C /home/dev/repos/superspec show "b75471c:$p" > "$patch"   # without that clone:
# gh api "repos/raidenyn/superspec/contents/$p?ref=b75471c" -H "Accept: application/vnd.github.raw" > "$patch"
sha256sum "$patch"   # c23d965a3b722712ce31df8e436647c495b67fc9539cd4d5f32d77593437ff6a
git apply --3way "$patch"
```

Expected: conflicts in `openspec/specs/task-run-thread/spec.md`, `skills/task-run/SKILL.md`, `references/care-github.md` (two), `references/workflow-run.md`. A different digest is a stop.

- [ ] **Step 2:** In each conflict keep `main`'s content and make only the patch's path and operation-name substitutions. For the spec, the block to end with is the one in `specs/task-run-thread/spec.md` of this change.
- [ ] **Step 3:** Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/task-run/care-auto-merge.test.mts tests/integrations/task-run/workflow-run.test.mts tests/integrations/project-conductor/restart-recovery.test.mts tests/integrations/hooked-rules/delivery.test.mts` — all pass; `git diff --check` is clean and no `<<<<<<<` remains.
- [ ] **Step 4:** Commit `fix(skills): point the run and breakdown skills at the new Superspec entry points`.

## Task 2: Sweep and pin the cited paths (tasks 1.2, 1.3)

**Files:**
- Modify: hits under `skills/`, `.agents/hooked-rules/`, `openspec/specs/{task-run-thread,hooked-rules-delivery,unattended-run-setup}/spec.md`
- Create: `tests/integrations/superspec-setup/schema-paths.test.mts`

- [ ] **Step 1:** Write the test `every Superspec file a skill or hooked rule cites exists`. Scan `skills/**/*.md` (skip `skills/*/assets/`) and `.agents/hooked-rules/*.md`. Collect `openspec/schemas/superspec/<path>` where `<path>` ends in `.md` or `.yaml`, and every `entrypoints/<name>.md`; resolve both under `openspec/schemas/superspec/`. Ignore `rules/review.md`. Assert the list of `"<file>: <missing path>"` is `[]`, and that at least one path was collected.
- [ ] **Step 2:** Run it. A failure names a pointer to fix in step 3; a pass is fine (Task 1 may have fixed all).
- [ ] **Step 3:** Run design.md's grep and apply its rewrite and keep rules. Make each living requirement named by a delta of the three capabilities equal that delta's block; change no other requirement.
- [ ] **Step 4:** Re-run the grep: every remaining hit falls under a keep rule or a fallback. Run the new test and Task 1's test command — pass.
- [ ] **Step 5:** Commit `fix(skills): sweep the remaining old Superspec layout pointers`.

## Task 3: Version, scope and the lifecycle block in `superspec-setup` (tasks 2.1, 2.2)

**Files:**
- Modify: `skills/superspec-setup/SKILL.md`
- Create: `tests/integrations/superspec-setup/onboard.test.mts`

**Interfaces:**
- Produces: the `SKILL.md` section `## Lifecycle action` with a `bash` fence whose first line is `# onboard:lifecycle`, printing one of `skipped:`, `kept:`, `merge:`, `wrote:` on stdout, `dirty:` before them when the config has uncommitted changes, and `stop: …` on stderr with exit 1.

- [ ] **Step 1:** Write the text test `onboard names the recommended version, both scopes and the machine-wide skill folders`: `SKILL.md` matches `2\.3\.0 or newer is recommended`, `--scope global`, and its `find ` line holds `~/.claude/skills` and `~/.agents/skills` (both names already occur elsewhere in the file); it does not match `2\.2\.0 is tested` or ``Run `openspec init` without `--scope project` ``.
- [ ] **Step 2:** Edit `SKILL.md` as design.md "OpenSpec version and skill scope stay non-breaking" says (step 1, step 2 and its "Stop if", "Before you start", step 5's `find` paths, "Do not") and the cheat sheet if Task 2 left it. Run the test — pass.
- [ ] **Step 3:** Write the block tests, extracting the fence by its `# onboard:lifecycle` line (as `update.test.mts`'s `blocks()` does) and running it with `bash` (and the first case also with `sh`) in a `tempRepo` that holds `openspec/schemas/superspec/entrypoints/apply-completed.md`:
  - `appends the action to a committed config`: `schema: superspec\n# lifecycle:\n` → stdout `wrote:`, no `dirty:`, the file is the old text followed by the exact block.
  - `adds the missing newline`: `schema: superspec` without `\n` → the second line is `lifecycle:`; the CRLF input `schema: superspec\r\n` → `wrote:` and `^lifecycle:` on its own line.
  - `keeps a registered action`: second run → stdout holds `kept:` (after `dirty:`), file unchanged.
  - `leaves an existing lifecycle key to the agent`: `lifecycle:\n  actions: {}\n` and `"lifecycle": {}\n` → `merge:`, unchanged.
  - `reports a dirty config`: uncommitted line → `dirty:` then `wrote:`.
  - `skips without the entry point`: `skipped:`, unchanged.
  - `stops without a config`: exit 1, stderr `stop: openspec/config.yaml is missing`.
- [ ] **Step 4:** Run them — fail (no block yet).
- [ ] **Step 5:** Add the section, with this block:

```bash
# onboard:lifecycle
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
config=openspec/config.yaml
[ -f openspec/schemas/superspec/entrypoints/apply-completed.md ] \
  || { echo "skipped: the schema copy has no entrypoints/apply-completed.md"; exit 0; }
[ -f "$config" ] || stop "$config is missing"
changes="$(git status --porcelain --untracked-files=all -- "$config")" || stop "git status failed"
[ -z "$changes" ] || echo "dirty: $config"
if grep -q '^ *superspec-apply-completed:' "$config" \
  && grep -q '^ *- on: change\.apply\.completed' "$config" \
  && grep -q '^ *action: superspec-apply-completed' "$config"; then echo "kept: $config"; exit 0; fi
if grep -Eq "^[\"']?lifecycle[\"']? *:" "$config"; then echo "merge: $config"; exit 0; fi
[ -z "$(tail -c1 "$config")" ] || printf '\n' >> "$config" || stop "cannot write $config"
cat >> "$config" <<'EOF' || stop "cannot write $config"
lifecycle:
  actions:
    superspec-apply-completed:
      title: Finish Superspec apply
      description: Write the apply receipt and verify the change
      instructions: |
        After the last task, follow `openspec/schemas/superspec/entrypoints/apply-completed.md`.
  triggers:
    - on: change.apply.completed
      action: superspec-apply-completed
      mode: auto
EOF
echo "wrote: $config"
```

Around it, state: the hand merge rules of design.md step 5 (a `merge:` that needs no edit is reported as kept); the verification (`openspec lifecycle actions --at change.apply.completed --json` on 2.3.0 or newer, stop on non-zero exit or no such action; below, report unverified and continue); that step 4 runs this section and onboard ignores `dirty:`; and that skills generated by an older `openspec init` need `openspec update` to call hooks. Step 4 of Onboard links the section; no step is renumbered. Step 8's commit already takes `openspec/`.

- [ ] **Step 6:** Run the tests and `node scripts/skills.mts validate` — pass.
- [ ] **Step 7:** Commit `feat(superspec-setup): register the apply-completed action and allow machine-wide skills`.

## Task 4: Lifecycle step in update and migrate (tasks 2.3, 2.4)

**Files:**
- Modify: `skills/superspec-setup/references/{update,migrate}.md`, `tests/integrations/superspec-setup/{update,migrate}.test.mts`

**Interfaces:**
- Consumes: `SKILL.md` › Lifecycle action (link it; do not copy its block).
- Produces: in `update.md`, fences `# update:register` (add and commit `openspec/config.yaml` alone, message `chore: register the Superspec apply-completed action`) and `# update:unregister` (`git restore -- openspec/config.yaml`), each with the file's `stop()` and repository-root lines; in `migrate.md`'s `migrate:apply`, `[ -f openspec/config.yaml ] || stop "openspec/config.yaml is missing"` right after the `already applied` check.

- [ ] **Step 1:** In `update.test.mts` write (both use `fixture({ extraBase: { 'openspec/config.yaml': 'schema: superspec\n' } })`, so the config is tracked; the shared default fixture stays as it is):
  - `update:register commits the config alone`: after `update:commit`, edit `openspec/config.yaml`, stage another file, run `register` → HEAD's subject is the message, `git show --name-only` lists only the config, the other file stays staged.
  - `update:unregister restores the config`: edit, run → `git status --porcelain -- openspec/config.yaml` is empty.
- [ ] **Step 2:** In `migrate.test.mts`:
  - Add `'openspec/config.yaml': 'schema: superspec\n'` to the default consumer files in `fixture()` (not the per-test `consumerFiles` option); add nothing to the fork (no migrate test runs the lifecycle block, and a new fork file would change the lists `plan classifies every path` and `migration is one commit` compare).
  - `migrate:apply stops without a config`: run `prepare` and `plan`, then delete the file from disk and run `apply` → stderr matches `openspec/config.yaml is missing`, the schema folder is unchanged and the work folder has no `applied` file.
  - `the migration commit holds the config`: after `apply`, append a line to the config, list it in `extra`, `record`, report, `commit` → `git show --name-only HEAD` includes it; in a second fixture run `undo` instead → the config equals the committed one.
- [ ] **Step 3:** Run both files — the existing tests pass, the new ones fail (except `the migration commit holds the config`, which the existing `extra` mechanism already satisfies).
- [ ] **Step 4:** Edit `migrate.md`: the `migrate:apply` line; its "Stop if" (commit a config or onboard first, start again at prepare, never create one and rerun `apply`); in "Carry out the answers", after the answers' edits, a step that runs Lifecycle action and puts a changed config in `$work/extra` (`dirty:` there is expected; a failed check is fixed and rechecked, else `record` then `undo`). Keep the reminder pointer wording the patch added.
- [ ] **Step 5:** Edit `update.md`: a closing section run after `update:commit` and from §1's up-to-date exit: run Lifecycle action; if the file changed and no `dirty:`, show `git diff -- openspec/config.yaml`, wait for approval, run `register`; on a refusal or a failed check run `unregister`; after `dirty:` leave it and say so.
- [ ] **Step 6:** Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test "tests/integrations/superspec-setup/**/*.test.mts"` — pass.
- [ ] **Step 7:** Commit `feat(superspec-setup): register the apply-completed action on update and migrate`.

## Task 5: This repository's config (task 3.1)

- [ ] **Step 1:** Run the `# onboard:lifecycle` block from the repository root — `wrote: openspec/config.yaml`.
- [ ] **Step 2:** `openspec lifecycle actions --at change.apply.completed --json` lists `superspec-apply-completed` with `"mode": "auto"`; `openspec validate --all` passes.
- [ ] **Step 3:** Commit `chore: register the Superspec apply-completed action`.

## Task 6: Checks (task 4.1)

- [ ] **Step 1:** `pnpm install --frozen-lockfile`, then `openspec validate --all`, `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` — all pass. Fix what fails and commit the fix.
