# Update a stamped Superspec Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `superspec-setup` updates a stamped schema copy to the fork's `main` by a three-way merge, with owner answers, a consistency check, a report and one revertible commit.

**Architecture:** Instructions in `skills/superspec-setup/references/update.md`: seven marked bash blocks do the mechanical work, prose between them holds the judgment. State lives in `$(git rev-parse --git-dir)/superspec-update/`.

**Tech Stack:** Markdown skill, bash, `git merge-file`, `openspec` 2.2.0; integration test in strict `.mts` on `node:test`.

**Spec:** `openspec/changes/update-stamped-superspec/` (`design.md`, `specs/`), issue #111.

## Global Constraints

- Instructions only: no script or tool file under `skills/superspec-setup/`. No new dependencies.
- Do not change the fork, `references/decision-policy.md`, `references/superspec-reminder.md`, or the stamp's keys (`source`, `ref`, `commit`, `installed`).
- `description` starts with "Use when", at most 1024 characters, no `<` or `>`. `SKILL.md` stays under about 500 lines.
- Report path: `openspec/superspec-updates/<YYYY-MM-DD>-<7 characters of the fork commit>.md`.
- Report kinds, exactly: `taken from ours`, `taken from the fork`, `same on both sides`, `contradiction`, `duplicate`, `placement`.
- Commit subject: `chore: update the Superspec schema to <7>`.
- Conventional Commits; never change or delete an existing test to make it pass.

## Review Focus

- A file path with a space in the schema folder: merged like any other (test in Task 1).
- Another file staged before the update: not committed, stays staged (test in Task 1).
- An ignored file inside the schema folder: stop, or `apply` would delete it (test in Task 1).
- A file added under the schema folder while the owner reviews: `commit` and `undo` stop and leave it (test in Task 1).
- A symlinked report folder or report: `apply` and `commit` stop before writing outside the checkout (test in Task 1).
- The prepare block run again after a half-finished update: starts clean, old answers do not carry over (test in Task 1).
- `git revert` while other changes are staged: Git refuses; the skill says to commit or unstage them first (Task 1, Step 5).

---

## Task 1: Update mode

Covers tasks.md 1.1–1.3.

**Files:**
- Create: `skills/superspec-setup/references/update.md`
- Test: `tests/integrations/superspec-setup/update.test.mts`

**Interfaces:**
- Produces: bash blocks whose first line is `# update:prepare`, `# update:merge`, `# update:apply`, `# update:snapshot`, `# update:report`, `# update:commit`, `# update:undo`. Each is one self-contained script run from inside the repository, prints `stop: <reason>` to stderr and exits 1 on failure. They use only POSIX `sh` features; the skill runs them with `bash`.
- Produces: `status` lines `<kind>\t<path>`, kinds `unchanged`, `same-on-both`, `from-fork`, `from-ours`, `merged`, `conflict`, `contradiction`; `status` exists only when `merge` finished. `answered`, one path per line exactly as in `status`, appended by the agent after the owner answers. `applied` marks that the repository was changed, `applied-manifest` records every entry under the schema folder, `report.md` holds the report draft and `report-hash` its recorded hash; `approved`, one full path per line, names the changes an owner-approved check fix made, and `snapshot` records only those in the applied manifest.

- [ ] **Step 1: Write the failing test.** Helpers in the file:
  - `block(name)`: the text of the ```` ```bash ```` fence in `update.md` whose first line is `# update:<name>`; assert it exists.
  - `run(repo, name, shell = 'bash')`: `spawnSync(shell, ['-s'], { input: block(name), cwd: repo.dir, encoding: 'utf8' })` (on stdin, as the agent runs it) with a temp folder holding an executable `openspec` stub (`#!/bin/sh`, `exit 0`) first on `PATH`.
  - `fixture()`: a `tempRepo` fork with `openspec/schemas/superspec/` committed as base, then a second commit; a `tempRepo` consumer holding the base copy plus a stamp naming the fork's path and base SHA, with local edits, committed. Files (base → fork / ours):
    - `fork only`: `a` → `a2` / same
    - `ours.md`: `a` / `a2`
    - `both.md`: `a` → `z` / `z`
    - `merged.md`: lines `1..9`, fork edits line 1, ours edits line 9
    - `clash.md`: line `b`, fork `THEIRS`, ours `OURS`
    - `gone.md`: fork deletes / same
    - `mod.md`: fork edits / ours deletes
    - `new.md`: fork adds; `mine.md`: ours adds

```ts
test('merge classifies every file and writes nothing in the repository', async () => {
  const { consumer } = await fixture();
  assert.equal(run(consumer, 'prepare').status, 0);
  const out = run(consumer, 'merge');
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(statusOf(consumer), {
    'both.md': 'same-on-both', 'clash.md': 'conflict', 'fork only': 'from-fork', 'gone.md': 'from-fork',
    'merged.md': 'merged', 'mine.md': 'from-ours', 'mod.md': 'contradiction', 'new.md': 'from-fork',
    'ours.md': 'from-ours',
  });
  assert.equal(consumer.git('status', '--porcelain'), '');
});

test('apply refuses until each contradiction is answered and no marker is left', async () => {
  // prepare, merge
  assert.match(run(consumer, 'apply').stderr, /not answered: mod\.md/);
  // append "mod.md" to answered
  assert.match(run(consumer, 'apply').stderr, /conflict markers/);
  assert.equal(consumer.git('status', '--porcelain'), '');
});

test('an answered update is one commit with a new stamp, and revert restores the copy', async () => {
  // stage an unrelated file "staged"; prepare, merge, answer mod.md (leave it absent), write result/clash.md = "OURS\n",
  // apply, write the report, commit
  // assert: schema files equal the expected contents; gone.md and mod.md are absent
  // read the work folder's date file before the commit block, which deletes the work folder
  // assert: stamp has commit: <fork HEAD>, installed: <that date>, source and ref unchanged
  // assert: `git show --name-only HEAD` lists only the schema folder and the report; "staged" is still staged
  // unstage "staged"; git revert --no-edit HEAD
  // assert: `git diff HEAD~2 -- openspec` is empty
});

test('prepare stops without writing', async () => {
  // each on a fresh fixture, expecting exit 1 and an unchanged `git status --porcelain --ignored`:
  //   no stamp                       -> /needs migration/
  //   uncommitted edit               -> /uncommitted, untracked or ignored/
  //   ignored file in the folder     -> /uncommitted, untracked or ignored/
  //   stamp commit "abc"             -> /40-character hex SHA/
  //   stamp commit "0" * 40          -> /does not have the stamp commit/
  //   source "/nonexistent"          -> /cannot clone/
  //   stamp commit not an ancestor of main -> /not in the history of main/
  //   symlink committed in the folder -> /not a regular file/
});

test('a copy at the fork main is up to date', async () => {
  // stamp commit = fork HEAD: prepare exits 0, stdout matches /already up to date/, no work folder, no commit
});

test('prepare again drops earlier answers', async () => {
  // prepare, merge, append to answered, prepare, merge: apply stderr matches /not answered: mod\.md/
});

test('a merge that did not finish cannot be applied', async () => {
  // prepare; run merge with a `git` stub first on PATH that exits 255 for `merge-file` and passes the rest on: exit 1
  // apply stderr matches /merge block has not finished/; merge again, without the stub, stderr matches /already ran/
});

test('a second merge refuses and keeps the resolved result', async () => {
  // prepare, merge, write result/clash.md; merge stderr matches /already ran/; result/clash.md unchanged
});

test('undo restores the repository after apply', async () => {
  // stage "staged"; prepare, merge, resolve, apply, write the report, `git add -A openspec`; undo exits 1 with /index has staged changes under/
  // unstage openspec: undo exits 0; `git status --porcelain` is exactly "A  staged\n"; undo again exits 1 with /nothing was applied/
});

test('apply refuses a file the repository ignores', async () => {
  // consumer commits .gitignore "new.md"; apply stderr matches /ignore rule/; status unchanged
});

test('CRLF checkouts update like LF ones', async () => {
  // consumer with .gitattributes "* text eol=crlf", schema folder checked out again:
  // prepare exits 0, merge gives the same status map; CRLF markers left in result/clash.md still stop apply
});

test('a fork that moved outside the schema folder still gets a new stamp', async () => {
  // second fork commit touches only README.md: every status is unchanged, apply changes only the stamp, commit succeeds
});

test('an unrelated commit during review does not block commit or undo', async () => {
  // prepare, merge, resolve, apply; commit another file; write the report: commit exits 0
});

test('apply leaves unchanged files alone and refuses an ignored report', async () => {
  // an unchanged file made executable and committed keeps its mode after apply
  // with openspec/.gitignore "superspec-updates/" committed: apply stderr matches /ignore rule/, status clean
});

test('the blocks run under sh too', async () => {
  // prepare, merge, resolve, apply, report, commit with shell 'sh': all exit 0
});

test('commit and undo stop when a changed file is edited after apply', async () => {
  // apply, report; edit a changed schema file: commit and undo stop, the edit stays, HEAD does not move
});

test('commit and undo stop when an ignored file appears after apply', async () => {
  // apply, report; an ignored file under the schema folder: commit and undo stop, the file stays
});

test('commit and undo stop when a mode or an empty folder changes after apply', async () => {
  // apply, report; chmod a file, then add an empty folder: commit and undo stop and leave both changes
});

test('commit refuses a report edited after its hash was recorded', async () => {
  // apply, report, record its hash, edit it: commit stops and the report stays as written
});

test('commit and undo stop when the report is staged with different bytes', async () => {
  // apply, report, stage an edited copy, restore the recorded worktree bytes: both stop on the index
});

test('apply refuses a symlinked report folder', async () => {
  // openspec/superspec-updates is a symlink: apply stops and status is unchanged
});

test('commit refuses a report folder replaced by a symlink after apply', async () => {
  // apply, write the report, move the report folder and link it: commit stops on the symlink and status is unchanged
});

test('the report block writes the draft and records its hash', async () => {
  // apply, write $work/report.md, run report: the report holds the draft and $work/report-hash matches it
});

test('the report block stops before writing when the report folder is a symlink', async () => {
  // apply, link openspec/superspec-updates: report stops before writing and status is unchanged
});

test('the report block refuses a report it did not write', async () => {
  // apply, a report at the run's path with no recorded hash: report stops and keeps it
});

test('the report block replaces a report whose recorded hash matches', async () => {
  // apply, report, then a new draft: report replaces it and records the new hash
});

test('the report block stops when openspec is a symlink', async () => {
  // apply, link openspec: report stops before writing and status is unchanged
});

test('the report block keeps the old report when the draft is unreadable', async () => {
  // apply, report, then a `cat` stub that fails on the draft: report stops and the old report is unchanged
});

test('the report block stops when the leaf becomes a directory symlink', async () => {
  // apply, report, a `cp` stub that swaps the leaf for a directory symlink after the hash check:
  // report stops, writes nothing outside, and leaves the target directory empty
});

test('the report block leaves a report written while replacing it', async () => {
  // apply, report, a `cat` stub that writes the leaf and fails: report stops, the new leaf stays,
  // and the old report stays in $work/report.old
});

test('merge stops when a file and a folder collide', async () => {
  // ours adds templates/example, the fork adds templates/example/step.md: merge stops, no status, repo untouched
});

test('merge accepts a layout both sides agreed on', async () => {
  // base has templates/example as a file; ours and theirs both delete it and add templates/example/step.md:
  // merge succeeds and the result holds the folder, not the file
});

test('merge accepts a file replacing a folder both sides deleted', async () => {
  // base has templates/example/step.md; ours and theirs both delete it and add the file templates/example:
  // merge succeeds and the result holds the file, not the folder
});

test('merge refuses when the last-byte probe fails', async () => {
  // an `od` stub that exits 1: merge stops and writes no status
});

test('merge refuses when the last-byte read fails before od', async () => {
  // a `tail` stub that exits 1: merge stops and writes no status
});

test('merge keeps every trailing newline in a conflict file', async () => {
  // a conflict whose last line ends in two newlines keeps both
});

test('a changed local file gives a report row even when the fork schema is unchanged', async () => {
  // a fork commit outside the schema folder and one local edit: from-ours is the only change and the report holds its full row
  // the separate no-local-edit case has every status unchanged and a report with no change rows
});

test('undo stops when the report path is in a later commit', async () => {
  // apply, report, commit the report path: undo stops and restores nothing
});

test('snapshot re-records an owner-approved fix so commit accepts it', async () => {
  // apply, report, edit a file: commit and undo stop; add the path to $work/approved, rewrite the report with the report block,
  // snapshot, then commit exits 0 and the fix is committed
});

test('snapshot re-records an owner-approved fix so undo restores it', async () => {
  // apply, report, edit a file: undo stops; add the path to $work/approved, snapshot, then undo exits 0 and restores the pre-update copy
});

test('snapshot refuses an unapproved change and accepts an approved one', async () => {
  // apply, report, add a late empty folder: snapshot stops with /unapproved change/; approve its path, snapshot and commit succeed
});

test('snapshot stops when the drift comparison fails', async () => {
  // a `comm` stub that exits 1: snapshot stops before recording and the manifest is unchanged
});

test('snapshot stops when the drift file cannot be read', async () => {
  // a `comm` stub that leaves drift unreadable: snapshot stops before recording and the manifest is unchanged
});

test('snapshot stops when it cannot read the whole drift', async () => {
  // a `wc` stub that overreports the drift lines: snapshot stops before recording and the manifest is unchanged
});

test('snapshot stops when it cannot consume the approvals', async () => {
  // an `mv` stub that refuses `approved`: snapshot stops before recording and leaves the old manifest and approvals
});

test('snapshot consumes approvals so the same path needs fresh approval', async () => {
  // approve and snapshot one edit; a second edit to the same path stops until it is approved again
});

test('commit checks ignore rules for a file an approved fix added', async () => {
  // apply, report, approve and snapshot an ignored file: commit stops on the ignore rule
});

test('undo refuses a report this run did not record', async () => {
  // apply, then a report at the run's path with no recorded hash: undo stops and keeps the report
});

test('undo refuses a report replaced by a symlink', async () => {
  // apply, report, replace it with a symlink to the same bytes: undo stops on the symlink
});

test('undo stops when openspec is a symlink', async () => {
  // apply, report, link openspec: undo stops and removes nothing
});
```

  Register fork and consumer cleanups in `after`, as `reminder.test.mts` does. Split helpers so each function stays under Biome's limits.

- [ ] **Step 2: Run it.** `node --disable-warning=ExperimentalWarning --test tests/integrations/superspec-setup/update.test.mts`. Expected: FAIL, `update.md` does not exist.

- [ ] **Step 3: Create `update.md` with these blocks** (tried against the real fork; copy exactly).

```bash
# update:prepare
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-update"
tab="$(printf '\t')"
for c in openspec git; do command -v "$c" >/dev/null || stop "$c is missing"; done
stamp="$dir/.superspec-source.yaml"
[ -d "$dir" ] || stop "$dir is missing; onboard first"
[ -f "$stamp" ] || stop "no stamp: this copy needs migration, which is not in this version"
changed="$(git status --porcelain --untracked-files=all --ignored -- "$dir")" || stop "git status failed"
[ -z "$changed" ] || stop "$dir has uncommitted, untracked or ignored files"
source="$(tr -d '\r' < "$stamp" | sed -n 's/^source: //p')"
base="$(tr -d '\r' < "$stamp" | sed -n 's/^commit: //p')"
[ -n "$source" ] || stop "the stamp names no source"
printf '%s' "$base" | grep -qE '^[0-9a-f]{40}$' || stop "the stamp commit is not a 40-character hex SHA"
[ ! -f "$work/answered" ] || echo "dropping $(grep -c . "$work/answered") answers from an unfinished update"
rm -rf "$work" && mkdir -p "$work" || stop "cannot create $work"
git clone --quiet --no-checkout -- "$source" "$work/src" || stop "cannot clone $source"
theirs="$(git -C "$work/src" rev-parse --verify --quiet 'refs/remotes/origin/main^{commit}')" || stop "$source has no main branch"
git -C "$work/src" cat-file -e "$base^{commit}" 2>/dev/null || stop "$source does not have the stamp commit $base"
if [ "$base" = "$theirs" ]; then rm -rf "$work"; echo "already up to date: $base"; exit 0; fi
git -C "$work/src" merge-base --is-ancestor "$base" "$theirs" || stop "the stamp commit $base is not in the history of main"
# Copies a commit's schema folder as Git stores it: no line-ending, filter or export rules.
export_tree() {
  git -C "$1" -c core.quotePath=false ls-tree -r --full-tree "$2" -- "$dir" > "$work/tree" || stop "cannot list $3"
  [ -s "$work/tree" ] || stop "$3 has no $dir"
  while IFS="$tab" read -r meta file; do
    case "$meta" in 100*) ;; *) stop "$3 holds something that is not a regular file: $file" ;; esac
    case "$file" in '"'*) stop "$3 has an unsupported file name: $file" ;; esac
    to="$work/$3/${file#"$dir"/}"
    mkdir -p "$(dirname "$to")" && git -C "$1" cat-file blob "${meta##* }" > "$to" || stop "cannot copy $file from $3"
  done < "$work/tree"
}
export_tree "$work/src" "$base" base
export_tree "$work/src" "$theirs" theirs
export_tree "$root" HEAD ours
git rev-parse HEAD > "$work/head" && date +%F > "$work/date" && printf '%s\n' "$theirs" > "$work/theirs-commit" || stop "cannot record the run"
echo "base: $base"; echo "theirs: $theirs"; echo "work: $work"
echo "report: openspec/superspec-updates/$(cat "$work/date")-$(printf '%s' "$theirs" | cut -c1-7).md"
```

```bash
# update:merge
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-update"
tab="$(printf '\t')"
[ -f "$work/theirs-commit" ] || stop "run the prepare block first"
[ ! -e "$work/result" ] || stop "merge already ran; the prepare block starts again and drops every answer"
mkdir -p "$work/result" || stop "cannot create the result folder"
same() { if [ -f "$1" ] && [ -f "$2" ]; then cmp -s "$1" "$2"; else [ ! -f "$1" ] && [ ! -f "$2" ]; fi; }
put() { [ ! -f "$1" ] || { mkdir -p "$(dirname "$work/result/$2")" && cp "$1" "$work/result/$2"; } || stop "cannot write $2"; }
: > "$work/found"
for v in base ours theirs; do (cd "$work/$v" && find . -type f) >> "$work/found" || stop "cannot list $v"; done
sed 's|^\./||' "$work/found" | LC_ALL=C sort -u > "$work/paths" || stop "cannot list the files"
# A file ours or theirs still has, where another side has a folder, cannot be materialized.
# A file only the base has is a deletion both sides agreed on, so it is not a collision.
while IFS= read -r rel; do
  [ -f "$work/ours/$rel" ] || [ -f "$work/theirs/$rel" ] || continue
  while IFS= read -r longer; do
    [ -f "$work/ours/$longer" ] || [ -f "$work/theirs/$longer" ] || continue
    case "$longer" in "$rel"/*) stop "the repository and the fork disagree about whether $rel is a file or a folder (see $longer); resolve the layout, commit, and start again" ;; esac
  done < "$work/paths"
done < "$work/paths"
: > "$work/status.partial"
while IFS= read -r rel; do
  [ "$rel" = .superspec-source.yaml ] && continue
  b="$work/base/$rel"; o="$work/ours/$rel"; t="$work/theirs/$rel"
  if same "$o" "$t"; then
    if same "$o" "$b"; then kind=unchanged; else kind=same-on-both; fi; put "$o" "$rel"
  elif same "$o" "$b"; then kind=from-fork; put "$t" "$rel"
  elif same "$t" "$b"; then kind=from-ours; put "$o" "$rel"
  elif [ -f "$b" ] && [ -f "$o" ] && [ -f "$t" ]; then
    mkdir -p "$(dirname "$work/result/$rel")" || stop "cannot write $rel"
    git merge-file -p --diff3 -L ours -L base -L theirs "$o" "$b" "$t" > "$work/result/$rel"; code=$?
    [ "$code" -lt 128 ] || stop "git merge-file failed on $rel"
    if [ "$code" -eq 0 ]; then
      kind=merged
    else
      kind=conflict
      awk '
      {
        line=$0; sub(/\r$/, "", line)
        if (line == "<<<<<<< ours") inconflict=1
        if (inconflict && line == "=======") { print "======= superspec conflict"; next }
        if (line == ">>>>>>> theirs") inconflict=0
        print
      }
      ' "$work/result/$rel" > "$work/result/$rel.tmp" || stop "cannot mark the conflict in $rel"
      # awk ends every record with a newline; keep a last line that had none unterminated.
      if [ -s "$work/result/$rel" ]; then
        tail -c 1 "$work/result/$rel" > "$work/last-byte" || stop "cannot read $rel"
        last="$(od -An -tx1 "$work/last-byte")" || stop "cannot read $rel"
        case "$last" in
          *0a*) ;;
          *) body="$(cat "$work/result/$rel.tmp")" && printf '%s' "$body" > "$work/result/$rel.tmp" || stop "cannot mark the conflict in $rel" ;;
        esac
      fi
      mv "$work/result/$rel.tmp" "$work/result/$rel" || stop "cannot mark the conflict in $rel"
    fi
  else kind=contradiction
  fi
  printf '%s\t%s\n' "$kind" "$rel" | tee -a "$work/status.partial" || stop "cannot record the status for $rel"
done < "$work/paths"
mv "$work/status.partial" "$work/status" || stop "cannot finish the merge"
```

```bash
# update:apply
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-update"
tab="$(printf '\t')"
[ -f "$work/status" ] || stop "the merge block has not finished"
[ ! -f "$work/applied" ] || stop "already applied"
while IFS="$tab" read -r kind rel; do
  [ "$kind" != contradiction ] || grep -qxF -- "$rel" "$work/answered" 2>/dev/null || stop "not answered: $rel"
done < "$work/status"
grep -rnE '^(<{7} ours|\|{7} base|>{7} theirs|={7} superspec conflict)' "$work/result" && stop "conflict markers are left in the result"
git diff --quiet "$(cat "$work/head")" HEAD -- "$dir" || stop "a commit changed $dir since the prepare block; start again"
changed="$(git status --porcelain --untracked-files=all --ignored -- "$dir")" || stop "git status failed"
[ -z "$changed" ] || stop "$dir changed since the prepare block"
(cd "$work/result" && find . -type f) > "$work/found" || stop "cannot list the result"
sed 's|^\./||' "$work/found" > "$work/new-paths" || stop "cannot list the result"
while IFS= read -r rel; do
  git check-ignore -q -- "$dir/$rel" && stop "an ignore rule would leave $dir/$rel out of the commit"
done < "$work/new-paths"
# The report and its parents must stay inside the checkout, or Git cannot stage it.
{ [ ! -L openspec ] && [ -d openspec ]; } || stop "openspec is not a plain folder; the report cannot be written inside the checkout"
reports=openspec/superspec-updates
[ ! -L "$reports" ] || stop "$reports is a symlink; the report must stay inside the checkout"
{ [ ! -e "$reports" ] || [ -d "$reports" ]; } || stop "$reports is not a folder"
report="openspec/superspec-updates/$(cat "$work/date")-$(cut -c1-7 "$work/theirs-commit").md"
git check-ignore -q -- "$report" && stop "an ignore rule would leave $report out of the commit"
{ [ ! -e "$report" ] && [ ! -L "$report" ]; } || stop "the report path is already taken: $report"
git ls-files --error-unmatch -- "$report" >/dev/null 2>&1 && stop "the report path is already taken: $report"
git cat-file -e "$(cat "$work/head"):$report" 2>/dev/null && stop "the report path is already taken: $report"
git cat-file -e "HEAD:$report" 2>/dev/null && stop "the report path is already taken: $report"
sed -e "s/^commit: [0-9a-f]*/commit: $(cat "$work/theirs-commit")/" -e "s/^installed: [0-9-]*/installed: $(cat "$work/date")/" \
  "$work/ours/.superspec-source.yaml" > "$work/result/.superspec-source.yaml" || stop "cannot write the stamp"
: > "$work/applied" || stop "cannot record the run"
# Only changed files are touched, so the rest keep their line endings and modes.
while IFS= read -r rel; do
  [ -f "$work/result/$rel" ] || [ "$rel" = .superspec-source.yaml ] || [ ! -f "$dir/$rel" ] || rm -f "$dir/$rel" || stop "cannot delete $rel; show git status and ask the owner"
done < "$work/paths"
find "$dir" -mindepth 1 -depth -type d -empty -exec rmdir {} \; || stop "cannot remove empty folders; show git status and ask the owner"
while IFS= read -r rel; do
  [ -f "$work/ours/$rel" ] && cmp -s "$work/result/$rel" "$work/ours/$rel" && continue
  mkdir -p "$(dirname "$dir/$rel")" && cp "$work/result/$rel" "$dir/$rel" || stop "cannot write $rel; show git status and ask the owner"
done < "$work/new-paths"
cp "$work/result/.superspec-source.yaml" "$dir/.superspec-source.yaml" || stop "cannot write the stamp; show git status and ask the owner"
# Records every entry under $dir, so commit and undo can refuse a folder that changed later.
manifest() {
  find "$dir" -mindepth 1 -print > "$work/entries" || stop "cannot list $dir"
  LC_ALL=C sort -o "$work/entries" "$work/entries" || stop "cannot sort the list of $dir"
  : > "$1" || stop "cannot record the applied files"
  while IFS= read -r p; do
    if [ -L "$p" ]; then printf 'link %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    elif [ -d "$p" ]; then printf 'dir %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    elif [ -f "$p" ]; then
      h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"
      if [ -x "$p" ]; then x=x; else x=-; fi
      printf '%s %s %s\n' "$h" "$x" "$p" >> "$1" || stop "cannot record the applied files"
    else printf 'other %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    fi
  done < "$work/entries"
}
manifest "$work/applied-manifest"
while IFS= read -r rel; do
  git check-ignore -q -- "$dir/$rel" && stop "an ignore rule would leave $dir/$rel out of the commit; run the undo block"
done < "$work/new-paths"
git status --short --untracked-files=all -- "$dir"
```

```bash
# update:snapshot
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-update"
tab="$(printf '\t')"
[ -f "$work/applied" ] || stop "run the apply block first"
[ -f "$work/applied-manifest" ] || stop "the apply block did not record the result; show git status and ask the owner"
manifest() {
  find "$dir" -mindepth 1 -print > "$work/entries" || stop "cannot list $dir"
  LC_ALL=C sort -o "$work/entries" "$work/entries" || stop "cannot sort the list of $dir"
  : > "$1" || stop "cannot record the applied files"
  while IFS= read -r p; do
    if [ -L "$p" ]; then printf 'link %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    elif [ -d "$p" ]; then printf 'dir %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    elif [ -f "$p" ]; then
      h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"
      if [ -x "$p" ]; then x=x; else x=-; fi
      printf '%s %s %s\n' "$h" "$x" "$p" >> "$1" || stop "cannot record the applied files"
    else printf 'other %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    fi
  done < "$work/entries"
}
manifest "$work/now-manifest"
LC_ALL=C sort -o "$work/applied.sorted" "$work/applied-manifest" || stop "cannot sort the applied result"
LC_ALL=C sort -o "$work/now.sorted" "$work/now-manifest" || stop "cannot sort the current result"
LC_ALL=C comm -3 "$work/applied.sorted" "$work/now.sorted" > "$work/drift" || stop "cannot compare the applied result"
[ -f "$work/drift" ] && [ -r "$work/drift" ] || stop "cannot read the drift"
exec 3< "$work/drift" || stop "cannot read the drift"
total="$(wc -l < "$work/drift")" || stop "cannot count the drift"
checked=0
while IFS= read -r line; do
  checked=$((checked + 1))
  line=${line#"$tab"}
  case "$line" in
    dir\ *|link\ *|other\ *) path=${line#* } ;;
    *) rest=${line#* }; path=${rest#* } ;;
  esac
  grep -qxF -- "$path" "$work/approved" 2>/dev/null || stop "unapproved change: $path"
done <&3
exec 3<&-
[ "$checked" -eq "$total" ] || stop "cannot read the whole drift; inspect $work/drift"
if [ -e "$work/approved" ] || [ -L "$work/approved" ]; then
  mv "$work/approved" "$work/approved.used" || stop "cannot consume the approvals"
fi
mv "$work/now-manifest" "$work/applied-manifest" || stop "cannot record the approved result"
rm -f "$work/approved.used" "$work/applied.sorted" "$work/now.sorted"
git status --short -- "$dir"
```

```bash
# update:report
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-update"
tab="$(printf '\t')"
[ -f "$work/applied" ] || stop "run the apply block first"
[ -f "$work/report.md" ] || stop "write the report draft to $work/report.md first"
{ [ ! -L "$root/openspec" ] && [ -d "$root/openspec" ]; } || stop "openspec is not a plain folder; the report cannot be written inside the checkout"
cd "$root/openspec" || stop "cannot enter openspec"
[ "$(pwd -P)" = "$root/openspec" ] || stop "openspec is not a plain folder; the report cannot be written inside the checkout"
if [ -e superspec-updates ] || [ -L superspec-updates ]; then
  { [ ! -L superspec-updates ] && [ -d superspec-updates ]; } || stop "openspec/superspec-updates is not a plain folder; the report cannot be written inside the checkout"
fi
mkdir -p superspec-updates || stop "cannot create openspec/superspec-updates"
cd superspec-updates || stop "cannot enter openspec/superspec-updates"
[ "$(pwd -P)" = "$root/openspec/superspec-updates" ] || stop "openspec/superspec-updates is not a plain folder; the report cannot be written inside the checkout"
leaf="$(cat "$work/date")-$(cut -c1-7 "$work/theirs-commit").md"
cat "$work/report.md" > "$work/report.out" || stop "cannot read the report draft"
if [ -e "./$leaf" ] || [ -L "./$leaf" ]; then
  [ ! -L "./$leaf" ] || stop "openspec/superspec-updates/$leaf is a symlink; the report must stay inside the checkout"
  [ -f "$work/report-hash" ] || stop "the report path is already taken: openspec/superspec-updates/$leaf"
  report_now="$(git hash-object --no-filters -- "./$leaf")" || stop "cannot read openspec/superspec-updates/$leaf"
  [ "$(cat "$work/report-hash")" = "$report_now" ] || stop "the report changed after it was shown; show it again and record its hash"
  cp "./$leaf" "$work/report.old" || stop "cannot keep the old report"
  if [ -d "./$leaf" ]; then
    rm -f "$work/report.old"
    stop "the report path became a folder: openspec/superspec-updates/$leaf"
  fi
  rm -f "./$leaf" || stop "cannot replace the report"
  if ! ( set -C; cat "$work/report.out" > "./$leaf" ); then
    if [ -e "./$leaf" ] || [ -L "./$leaf" ]; then
      stop "the report path was taken while writing; the old report is in $work/report.old; inspect it"
    fi
    ( set -C; cat "$work/report.old" > "./$leaf" ) || stop "cannot restore the old report"
    rm -f "$work/report.old"
    stop "cannot write the report; the old report is restored"
  fi
  rm -f "$work/report.old"
else
  ( set -C; cat "$work/report.out" > "./$leaf" ) || stop "the report path is already taken: openspec/superspec-updates/$leaf"
fi
git hash-object --no-filters -- "./$leaf" > "$work/report-hash" || stop "cannot read openspec/superspec-updates/$leaf"
cd "$root" || stop "cannot return to the repository root"
git status --short -- "$dir" "openspec/superspec-updates/$leaf"
```

```bash
# update:commit
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-update"
tab="$(printf '\t')"
[ -f "$work/applied" ] || stop "run the apply block first"
[ -f "$work/applied-manifest" ] || stop "the apply block did not record the result; show git status and ask the owner"
git diff --cached --quiet -- "$dir" || stop "the index has staged changes under $dir; unstage them and run this block again"
git diff --quiet "$(cat "$work/head")" HEAD -- "$dir" || stop "a commit changed $dir since the prepare block; check git log"
short="$(cut -c1-7 "$work/theirs-commit")"
report="openspec/superspec-updates/$(cat "$work/date")-$short.md"
[ -f "$report" ] || stop "write the report first: $report"
[ ! -L "$report" ] || stop "$report is a symlink; write the report as a plain file"
git diff --cached --quiet -- "$report" || stop "the index has staged changes to $report; unstage them and run this block again"
{ [ ! -L openspec ] && [ -d openspec ]; } || stop "openspec is not a plain folder; the report must stay inside the checkout"
reports=openspec/superspec-updates
[ ! -L "$reports" ] || stop "$reports is a symlink; the report must stay inside the checkout"
[ -d "$reports" ] || stop "$reports is not a folder"
[ -f "$work/report-hash" ] || stop "record the report's hash first: git hash-object --no-filters -- \"$report\" > \"$work/report-hash\""
report_now="$(git hash-object --no-filters -- "$report")" || stop "cannot read $report"
[ "$(cat "$work/report-hash")" = "$report_now" ] || stop "the report changed after it was shown; show it again and record its hash"
while IFS= read -r line; do
  case "$line" in
    dir\ *|link\ *|other\ *) path=${line#* } ;;
    *) rest=${line#* }; path=${rest#* } ;;
  esac
  git check-ignore -q -- "$path" && stop "an ignore rule would leave $path out of the commit; check .gitignore"
done < "$work/applied-manifest"
git check-ignore -q -- "$report" && stop "an ignore rule would leave $report out of the commit; check .gitignore"
manifest() {
  find "$dir" -mindepth 1 -print > "$work/entries" || stop "cannot list $dir"
  LC_ALL=C sort -o "$work/entries" "$work/entries" || stop "cannot sort the list of $dir"
  : > "$1" || stop "cannot record the applied files"
  while IFS= read -r p; do
    if [ -L "$p" ]; then printf 'link %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    elif [ -d "$p" ]; then printf 'dir %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    elif [ -f "$p" ]; then
      h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"
      if [ -x "$p" ]; then x=x; else x=-; fi
      printf '%s %s %s\n' "$h" "$x" "$p" >> "$1" || stop "cannot record the applied files"
    else printf 'other %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    fi
  done < "$work/entries"
}
manifest "$work/now-manifest"
cmp -s "$work/applied-manifest" "$work/now-manifest" || stop "the schema folder changed after apply; show git status and ask the owner"
rm -f "$work/now-manifest"
git add -A -- "$dir" "$report" || stop "cannot stage the update; run the undo block"
git commit -q -m "chore: update the Superspec schema to $short" -- "$dir" "$report" || stop "the commit failed; if git add staged the update, run git restore --staged -- \"$dir\" \"$report\" before retrying or running the undo block"
rm -rf "$work"
git log -1 --stat
```

```bash
# update:undo
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-update"
tab="$(printf '\t')"
[ -f "$work/applied" ] || stop "nothing was applied, so there is nothing to undo"
[ -f "$work/applied-manifest" ] || stop "the apply block did not record the result; show git status and ask the owner"
git diff --cached --quiet -- "$dir" || stop "the index has staged changes under $dir; unstage them and run this block again"
manifest() {
  find "$dir" -mindepth 1 -print > "$work/entries" || stop "cannot list $dir"
  LC_ALL=C sort -o "$work/entries" "$work/entries" || stop "cannot sort the list of $dir"
  : > "$1" || stop "cannot record the applied files"
  while IFS= read -r p; do
    if [ -L "$p" ]; then printf 'link %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    elif [ -d "$p" ]; then printf 'dir %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    elif [ -f "$p" ]; then
      h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"
      if [ -x "$p" ]; then x=x; else x=-; fi
      printf '%s %s %s\n' "$h" "$x" "$p" >> "$1" || stop "cannot record the applied files"
    else printf 'other %s\n' "$p" >> "$1" || stop "cannot record the applied files"
    fi
  done < "$work/entries"
}
manifest "$work/now-manifest"
cmp -s "$work/applied-manifest" "$work/now-manifest" || stop "the schema folder changed after apply; show git status and ask the owner"
rm -f "$work/now-manifest"
git diff --quiet "$(cat "$work/head")" HEAD -- "$dir" || stop "a commit changed $dir since the prepare block; check git log first"
short="$(cut -c1-7 "$work/theirs-commit")"
leaf="$(cat "$work/date")-$short.md"
report="openspec/superspec-updates/$leaf"
git cat-file -e "$(cat "$work/head"):$report" 2>/dev/null && stop "the report path existed before the update; check git log first"
git cat-file -e "HEAD:$report" 2>/dev/null && stop "the report path exists in a commit; check git log first"
git diff --cached --quiet -- "$report" || stop "the index has staged changes to $report; unstage them and run this block again"
# Pin the report folder before reading or removing its leaf.
{ [ ! -L "$root/openspec" ] && [ -d "$root/openspec" ]; } || stop "openspec is not a plain folder; inspect it"
cd "$root/openspec" || stop "cannot enter openspec"
[ "$(pwd -P)" = "$root/openspec" ] || stop "openspec is not a plain folder; inspect it"
pinned=
if [ -e superspec-updates ] || [ -L superspec-updates ]; then
  { [ ! -L superspec-updates ] && [ -d superspec-updates ]; } || stop "openspec/superspec-updates is not a plain folder; inspect it"
  cd superspec-updates || stop "cannot enter openspec/superspec-updates"
  [ "$(pwd -P)" = "$root/openspec/superspec-updates" ] || stop "openspec/superspec-updates is not a plain folder; inspect it"
  pinned=1
  if [ -e "./$leaf" ] || [ -L "./$leaf" ]; then
    [ ! -L "./$leaf" ] || stop "$report is a symlink; inspect it"
    [ -f "$work/report-hash" ] || stop "the report was not written by this run; inspect it"
    report_now="$(git hash-object --no-filters -- "./$leaf")" || stop "cannot read $report"
    [ "$(cat "$work/report-hash")" = "$report_now" ] || stop "the report changed after it was shown; show it again and record its hash"
  fi
fi
git -C "$root" restore --source=HEAD --staged --worktree -- "$dir" || stop "cannot restore $dir"
git -C "$root" clean -qfdx -- "$dir" || stop "cannot clean $dir"
git -C "$root" reset -q -- "$report" || stop "cannot remove $report"
if [ -n "$pinned" ]; then rm -f "./$leaf" || stop "cannot remove $report"; fi
cd "$root" || stop "cannot return to the repository root"
rm -rf "$work"
git status --short
```

- [ ] **Step 4: Run the test.** Same command. Expected: PASS.

- [ ] **Step 5: Add the prose around the blocks.** Title `# Update a stamped Superspec`; sections in this order, each block in its section:
  - **Before you start:** run from the repository root; the schema and the stamp's `source` are instructions you are about to install, so read the diff; the source must be one the owner trusts. Run every block with `bash`, as one call: `bash <<'BLOCK'`, the block, `BLOCK`. `$work` below is the `work:` path prepare prints; write it out in later commands.
  - **1. Prepare:** first run `openspec validate --all`; **Stop if** it already fails, and say to fix that first. Then the block. **Stop if** it prints `stop:` (show it). "needs migration": say migration is not in this version, write nothing. "already up to date": report it and end.
  - **2. Merge:** the block, then `git diff --no-index "$work/base" "$work/ours"` and `git diff --no-index "$work/base" "$work/theirs"` to read the changes. **Stop if** it prints `stop:`; the only way on is prepare again. If it says a path is a file on one side and a folder on the other, the owner chooses the layout by reconciling the copy, committing and starting again at prepare.
  - **3. Resolve:** in a `conflict` file, a block where no line was changed by both sides is two one-sided changes: keep both, report both. Inside a conflict block every `=======` line is written `======= superspec conflict`, so it can never be mistaken for a Markdown heading; remove it with the labels, and change a heading underline you keep back to seven `=`. Any other block, and each `contradiction` path, is shown with both versions (and the base) and a recommendation; **wait for the owner**; write nothing for it before the answer. Then edit `$work/result/<path>` (delete or create it for a `contradiction`) and record it: `printf '%s\n' '<path>' >> "$work/answered"`.
  - **4. Consistency check:** read each `merged`, `conflict`, `from-ours`, `same-on-both` and answered `contradiction` file in `$work/result/` whole, and the files it names. Also search `$work/result/` for the name of every file deleted on either side and read each hit. Look for: leftover markers; rules that contradict each other; a rule stated twice; a reference to a step, name or file that no longer exists; broken step order or numbering. Show each finding with a recommendation and ask; never fix one silently; report it as `contradiction` or `duplicate`.
  - **5. Apply:** the block records every entry under the folder in `$work/applied-manifest`. If it stops on a changed folder, start again at prepare. If the owner abandons the update before this step, delete `$work`. If it stops after saying to run the undo block, run it.
  - **6. Checks:** `openspec schema validate superspec`, the Superpowers-name loop of `SKILL.md` step 5 (link it, do not copy it), `openspec validate --all`. **Stop if** any fails: show the output and commit nothing. Ask the owner: fix a file (edit it, add a report row, run all three checks again) or run the undo block. An approved fix changes the applied result: put the updated report in `$work/report.md` and run the report block, then run snapshot. If it stops `unapproved change: <path>`, show `$work/drift` and ask the owner, write only the approved paths to `$work/approved`, and run snapshot again; do not pre-fill approvals. A short drift read stops snapshot. A successful snapshot consumes `$work/approved` before it records the new manifest, so a failed publication leaves the old manifest and a later edit to the same path needs fresh approval.
  - **7. Report:** write the report at the `report:` path prepare printed. Every path whose status is not `unchanged` has at least one row; a file taken whole is one change; a `merged` or `conflict` file has one row per change; a local edit taken from `ours` gets a row even when the fork did not change the schema, and the no-rows case is a copy identical to the base; `Owner's answer` is `-` where nothing was asked. Draft the report in `$work/report.md`, then run the report block: it changes into `openspec` and `openspec/superspec-updates` and checks each physical path, creates the folder only as a plain folder, refuses an occupied or symlinked report path, writes from the pinned folder with noclobber and records `$work/report-hash`. A replacement copies the old report aside, removes the leaf (refusing a folder), and writes the draft with noclobber; a failed write leaves a leaf that appeared, keeps the old bytes in `$work/report.old`, and restores the old bytes only when the leaf is absent. It replaces an existing report only when its recorded hash matches, so a report this run did not write stops it. Run it again after an approved check fix.

    ```markdown
    # Superspec update <YYYY-MM-DD>

    - Source: <url>
    - Base: <40-hex> (install stamp)
    - Fork commit: <40-hex>
    - Consistency check: <number> files read, <number> findings

    | Source file | Change | Kind | Destination file | Owner's answer |
    |---|---|---|---|---|
    ```

    | Status | Kind in the report |
    |---|---|
    | `from-ours` | `taken from ours` |
    | `from-fork` | `taken from the fork` |
    | `same-on-both` | `same on both sides` |
    | `merged`, `conflict` | one row per change, each with its own kind: the three above, or `contradiction` where the owner was asked |
    | `contradiction` | `contradiction` |
    | consistency finding | `contradiction` or `duplicate` |
    | — | `placement` is reserved for migration; a stamped update never uses it |

    `Source file` is the path in the version the change came from (`ours` or the fork); `Destination file` is the path in the updated folder, or `deleted`. With no changed file, the table has no rows and says the schema folder did not change.

  - **8. Review and commit:** show the report, then `git status --short --untracked-files=all -- openspec/schemas/superspec openspec/superspec-updates` and `git diff --no-index --ignore-cr-at-eol "$work/ours" openspec/schemas/superspec` (exit code 1 means there are differences; the flag keeps a CRLF checkout's untouched files out of the diff, and Git stores the result normalized, so the committed blobs match the LF result). Neither touches the index. **Wait for the owner's approval**, then the commit block; it refuses when an entry under the folder changed after apply (or since an approved snapshot), when the index has staged changes under the folder or to the report, when the report changed after its hash, or when the report or its folder is a symlink, and leaves the folder alone. **Stop if** you have not shown the report and the diff. If a check fix was approved, run the report block and snapshot and show the fixed diff and report first. If `git add` succeeded and the commit itself failed, run `git restore --staged -- openspec/schemas/superspec <report>` before retrying or running the undo block, since both refuse the update's own staged changes. If the owner rejects the result, run the undo block; to change an answer, run it and start again at prepare.
  - **Undo:** before the commit, the undo block restores the folder and removes the report, but only when the folder is exactly what apply (or an approved snapshot) recorded, the index has no staged change under it or to the report, and the report is a plain file whose recorded hash still matches. It pins `openspec` and `openspec/superspec-updates` by changing into them and checking their physical paths before reading or removing the leaf; a symlinked parent or report, a missing hash or a changed hash stops it and leaves everything alone. After the commit, `git revert <commit>`; Git refuses while other changes are staged, so commit or unstage them first.

- [ ] **Step 6: Verify and commit.** `node .agents/harness/verify-gate/cli.mjs run` passes, then:

```bash
git add skills/superspec-setup/references/update.md tests/integrations/superspec-setup/update.test.mts openspec/changes/update-stamped-superspec
git commit -m "feat(superspec-setup): add update mode for a stamped schema"
```

## Task 2: Skill, spec and README wording

Covers tasks.md 2.1–2.2.

**Files:**
- Modify: `skills/superspec-setup/SKILL.md`, `README.md` (Skills table row), `.claude-plugin/marketplace.json` (the `superspec-setup` description), `openspec/specs/superspec-onboarding/spec.md` (Purpose only)

**Interfaces:**
- Consumes: `references/update.md` from Task 1.

- [ ] **Step 1: Set the `description`** to: `"Use when setting up or updating spec-driven development in a repository with OpenSpec and the Superspec schema: onboarding a repository that has no openspec/ directory or no Superspec schema, installing v6 from the raidenyn/superspec fork with its decision policy and reminder, updating a stamped Superspec copy from the fork, or when asked how to install, enable or update superspec or openspec in a repo."`
- [ ] **Step 2: Rewrite the other places in `SKILL.md`.**
  - Intro: add "It also updates a stamped copy from the fork."
  - "When to use": add "A repository has a stamped schema copy and wants the fork's later changes; see [update](references/update.md)." Last bullet: "Not for migrating a copy without a stamp. Migration comes later."
  - "Modes": keep **Onboard**; add "**Update.** For a stamped copy: follow [references/update.md](references/update.md)."; add "**Migrate: not yet.** A copy without a stamp is kept unchanged; say it needs migration, which comes later." Keep "never copy over an existing schema".
  - Step 3, after the block: "An existing schema is kept byte-identical and reported (`commit:` or `no stamp`): a stamped copy is brought up to date by [update](references/update.md); an unstamped one needs migration, which comes later." In "Install stamp", "reads it as the base of a three-way update" stays true.
  - "Do not", last bullet: "Copy a schema over an existing one, or claim a copy was migrated. A stamped copy changes only through update; migration is not in this version."
  - "Install stamp": "never on a kept schema" and "do not write a stamp on an existing schema" become rules of onboard ("onboard never writes ..."), and add that update rewrites `commit` and `installed`.
  - "Do not", the overwrite bullet: scope it to onboard for `openspec/schemas/superspec/`.
  - Preflight, "Before you start" and cheat sheet: change only sentences that deny update exists.
- [ ] **Step 3: README row:** "Onboard a repository to OpenSpec with the Superspec schema from the `raidenyn/superspec` fork (install stamp, decision policy file and reminder), and update a stamped copy by a three-way merge; migration comes later."
- [ ] **Step 3a: Marketplace description:** say the same as the README row. Never add `version`.
- [ ] **Step 4: Spec Purpose:** replace the last sentence with "This capability covers the instruction-only `superspec-setup` skill's onboard mode; `superspec-migration` covers update, and migration comes later."
- [ ] **Step 5: Check.** `grep -rniE 'update[^.]*(come|later|not yet|not in this version)' skills/superspec-setup README.md .claude-plugin/marketplace.json openspec/specs/superspec-onboarding` shows no line saying update is missing (read each hit). `node scripts/skills.mts validate` and `claude plugin validate .` pass.
- [ ] **Step 6: Commit** `docs(superspec-setup): name update in the skill, spec and README`.

## Task 3: Recorded run and final checks

Covers tasks.md 3.1–3.3.

**Files:**
- Create: `openspec/changes/update-stamped-superspec/run/` (`commands.md`, `report.md`, `update.diff`)

**Interfaces:**
- Consumes: the finished skill.

- [ ] **Step 1: Scratch repository** in the scratchpad: copy the fork's schema folder at `2f08080^` (`e1c8f41`), stamp it with `source: https://github.com/raidenyn/superspec` and that SHA, run `openspec init --tools claude --profile custom --scope project --no-animation`, set `schema: superspec` in `openspec/config.yaml`, add a local edit in a part the fork did not change, one to a line the fork changed differently, one next to (not on) a line the fork changed, and one that names a step or file the fork removed, commit. `openspec validate --all` passes before the update.
- [ ] **Step 2: Follow `update.md` as written** with real `openspec`. At the clash and at the consistency finding, **ask the owner in the session** and wait; do not answer for them. Record every command, its output, the questions and the answers, and the neighboring edit kept without a question.
- [ ] **Step 3: Record proof:** the report, the diff, `git log -1 --stat`, `diff -r` against the fork's `main` (only the local edits, the owner's choices and the stamp differ), the three checks, then `git revert` and an empty `git diff HEAD~2`.
- [ ] **Step 4: Unstamped copy:** remove the stamp in a second scratch copy, run prepare, record `needs migration` and a clean `git status`.
- [ ] **Step 5:** `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm install --frozen-lockfile && pnpm run check`: all pass.
- [ ] **Step 6: Commit** `docs(openspec): record the Superspec update run`.

At archive (finalize), after the spec sync, replace the "TBD" Purpose of `openspec/specs/superspec-migration/spec.md` with: "Bring an existing Superspec schema copy to the fork's current version without losing the repository's edits. Covers update of a stamped copy; migration of an unstamped one comes later."
