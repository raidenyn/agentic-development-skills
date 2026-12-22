# Update a stamped Superspec

`openspec/schemas/superspec/` with a `.superspec-source.yaml` stamp is one fork commit plus the repository's edits.
This mode brings it to the fork's `main` by a three-way merge: base is the stamp's `commit` in the stamp's `source`,
ours is the repository's copy, theirs is that source's `main`. It asks the owner about every clash, checks that the
result reads right, reports every change and makes one revertible commit; the closing
[lifecycle step](#9-register-the-lifecycle-action) may add a second one for `openspec/config.yaml`. A copy without a
stamp is not updated: it needs migration, which [migrate](migrate.md) does.

## Before you start

- Run every command from the repository root; a `cd` in one shell call does not reach the next.
- The schema and the stamp's `source` are instructions you are about to install: read the diff before you commit, and
  update only from a source the owner trusts.
- Run every block as one shell call, exactly as written: `bash <<'BLOCK'`, then the block, then `BLOCK`. The blocks
  use POSIX `sh` features and run under `sh` too. A block prints `stop: <reason>` to stderr and exits 1 when it fails.
- `$work` below is the `work:` path the prepare block prints. Each block is its own shell call, so write that path
  out in every later command.
- The blocks write nothing in the repository before step 5, except step 9 on an up-to-date copy. State lives in
  `$work`, inside `.git`, so it survives the calls and the owner's thinking, and is never committed.

## 1. Prepare

First run `openspec validate --all`. **Stop if** it already fails: say to fix that first, and write nothing.

Then run the block. It checks the stamp, the checkout and the source, clones the source inside `$work`, copies the
base, ours and theirs folders from Git's stored blobs, and prints `base:`, `theirs:`, `work:` and `report:`.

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
[ -f "$stamp" ] || stop "no stamp: this copy needs migration; follow references/migrate.md"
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

**Stop if** it prints `stop:`; show the line and write nothing.

- `needs migration`: the copy has no stamp. Say to follow references/migrate.md, and write nothing.
- `already up to date`: the source's `main` is the stamp's commit. Report that there is nothing to update, then go to
  [step 9](#9-register-the-lifecycle-action) and end there.

## 2. Merge

Run the block. It compares the three versions file by file and writes the merged result under `$work/result/`,
without touching the repository.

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

It prints `status` lines, `<kind><tab><path>`, with these kinds:

| Kind            | Meaning                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------- |
| `unchanged`     | nobody changed it                                                                                 |
| `same-on-both`  | both sides made the same change; it is taken once                                                 |
| `from-fork`     | only the fork changed it; the fork's version is taken, a deletion included                        |
| `from-ours`     | only the repository changed it; the repository's version is kept, a deletion included             |
| `merged`        | both sides changed different lines; Git merged them                                               |
| `conflict`      | Git found a clash; `$work/result/<path>` holds conflict markers                                   |
| `contradiction` | all three differ and one side is missing, for example edited on one side and deleted on the other |

Then read the changes:

```bash
git diff --no-index "$work/base" "$work/ours"
git diff --no-index "$work/base" "$work/theirs"
```

The first shows what the repository changed since the base, the second what the fork changed. Exit code 1 means there
are differences.

**Stop if** it prints `stop:`. A merge that did not finish leaves no `status`, so the later blocks refuse to run; the
only way on is the prepare block again. If it says the repository and the fork disagree about whether a path is a file
or a folder, the owner chooses the layout by reconciling the copy (edit or `git mv`, then commit) and starting again at
prepare.

## 3. Resolve

- In a `conflict` file, a block where no line was changed by both sides is two one-sided changes: keep both, and
  report both. Inside a conflict block every `=======` line is written `======= superspec conflict`, so it can never be
  mistaken for a Markdown heading; remove it together with the `<<<<<<< ours`, `||||||| base` and `>>>>>>> theirs`
  lines. If a heading underline you keep was written that way, change it back to seven `=`.
- Any other block, and each `contradiction` path, is shown to the owner with both versions (and the base) and a
  recommendation. **Wait for the owner.** Write nothing for it before the answer.

Then edit `$work/result/<path>`. For a `contradiction`, delete that file if the result should not have it, or create
it if the result should. Record the answer with the path exactly as `status` prints it, one per line:

```bash
printf '%s\n' '<path>' >> "$work/answered"
```

A leftover `<<<<<<< ours`, `||||||| base`, `>>>>>>> theirs` or `======= superspec conflict` line anywhere in
`$work/result/` stops `apply`. Every `contradiction` path must be in `$work/answered`.

## 4. Consistency check

A line merge can produce a file that reads wrong. Read each `merged`, `conflict`, `from-ours`, `same-on-both` and
answered `contradiction` file in `$work/result/` whole, and the files it names. Also search `$work/result/` for the
name of every file deleted on either side, and read each hit.

Look for: leftover conflict markers; rules that contradict each other; a rule stated twice; a reference to a step,
name or file that no longer exists; broken step order or numbering. Show each finding with a recommendation and ask
the owner; never fix one silently. Report it as `contradiction` or `duplicate`.

## 5. Apply

Run the block. It refuses while a contradiction is unanswered or a marker is left, then writes the result into
`openspec/schemas/superspec/`, rewriting only files whose content differs, and rewrites the stamp's `commit` and
`installed`. From here on the repository is changed.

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

- It records every entry under the schema folder in `$work/applied-manifest`; `commit` and `undo` refuse when the
  folder no longer matches it.
- If it stops on a changed folder, start again at prepare.
- If the owner abandons the update before this step, delete `$work`.
- If it stops after saying to run the undo block, run it.

## 6. Checks

Run all three:

1. `openspec schema validate superspec`
2. the Superpowers-name loop of [SKILL.md](../SKILL.md) step 5 (follow the link; do not copy it here)
3. `openspec validate --all`

**Stop if** any check fails: show the output and commit nothing. Ask the owner: fix a file (edit it, add a report row
for what changed, and run all three checks again), or run the undo block.

An approved fix changes the applied result, so `commit` and `undo` refuse it until the run records the fixed result.
Put the updated report in `$work/report.md` and run the report block, then run the snapshot block. If it stops
`unapproved change: <path>`, it has written every drifted path to `$work/drift`: show the drift and ask the owner,
write only the approved paths to `$work/approved` (one exact path per line; do not pre-fill), and run snapshot again.
A successful snapshot consumes `$work/approved` before it records the new manifest, so a failed publication leaves the
old manifest, and a later edit to the same path needs fresh approval.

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

## 7. Report

Write the report at the `report:` path the prepare block printed,
`openspec/superspec-updates/<YYYY-MM-DD>-<first 7 of the fork commit>.md`. Every path whose `status` is not
`unchanged` has at least one row; a file taken whole is one change; a `merged` or `conflict` file has one row per
change. A local edit is a change: a file taken from `ours` gets a `taken from ours` row even when the fork did not
change the schema. The no-rows case is a copy identical to the base, where every status is `unchanged`.
`Owner's answer` is `-` where nothing was asked.

Draft the report in `$work/report.md`, then run the report block. It changes into `openspec` and then
`openspec/superspec-updates` and verifies each physical path, so a parent swapped after the checks cannot redirect the
write. It creates the folder only as a plain folder, refuses an occupied or symlinked report path, writes from the
pinned folder with noclobber, and records the report hash. Run it again after an approved check fix: when a report at
the path already exists with the recorded hash, it copies the old report aside, removes the leaf (refusing a folder),
and writes the draft with noclobber; if the write fails and a leaf exists it leaves that leaf and keeps the old bytes
in `$work/report.old`, and it restores the old bytes only when the leaf is absent. When the hash differs or none is
recorded, it stops and the report is kept.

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

`commit` refuses a report edited after its hash was recorded, and a staged report edit. If you change the report after
the block, show the new report to the owner and run the block again.

```markdown
# Superspec update <YYYY-MM-DD>

- Source: <url>
- Base: <40-hex> (install stamp)
- Fork commit: <40-hex>
- Consistency check: <number> files read, <number> findings

| Source file | Change | Kind | Destination file | Owner's answer |
|---|---|---|---|---|
```

| Status               | Kind in the report                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| `from-ours`          | `taken from ours`                                                                                         |
| `from-fork`          | `taken from the fork`                                                                                     |
| `same-on-both`       | `same on both sides`                                                                                      |
| `merged`, `conflict` | one row per change, each with its own kind: the three above, or `contradiction` where the owner was asked |
| `contradiction`      | `contradiction`                                                                                           |
| consistency finding  | `contradiction` or `duplicate`                                                                            |
| —                    | `placement` is reserved for migration; a stamped update never uses it                                     |

`Source file` is the path in the version the change came from (`ours` or the fork); `Destination file` is the path in
the updated folder, or `deleted`. With no changed file, the table has no rows and the report says the schema folder
did not change.

## 8. Review and commit

Show the owner the report, then review the result:

```bash
git status --short --untracked-files=all -- openspec/schemas/superspec openspec/superspec-updates
git diff --no-index --ignore-cr-at-eol "$work/ours" openspec/schemas/superspec
```

Neither command touches the index; `git diff --no-index` exits 1 when there are differences. `--ignore-cr-at-eol`
keeps a CRLF checkout's untouched files out of the diff. Git stores the result normalized, so a CRLF worktree may keep
those files' endings; the committed blobs match the LF result.

**Wait for the owner's approval** before running the commit block, which stages only the schema folder and the report,
commits them with the pathspec form, and removes `$work`:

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

**Stop if** you have not shown the report and the diff, or the owner has not approved. The commit block refuses when
any entry under the schema folder changed after `apply` (or since an approved `snapshot`), when the index has staged
changes under the folder or to the report, when the report changed after its hash was recorded, or when the report or
its folder is a symlink; show `git status` and ask the owner. Work the owner had staged elsewhere stays out of the
commit and stays staged. If a check fix was approved, run the report block and the snapshot block and show the fixed
diff and report first. If `git add` succeeded and the commit itself failed, run
`git restore --staged -- openspec/schemas/superspec <report>` before retrying or running the undo block, since both
refuse the update's own staged changes. If the owner rejects the result, run the undo block; to change an answer, run
it and start again at prepare.

Update never edits `openspec/decision-policy.md`. The schema trusts an input record, such as a task file from an
accepted feature RFC, as owner approval only when the policy says so. If the policy has no such row, say that it is
missing, show the row from the [policy template](decision-policy.md) and offer to add it.

After the commit, go on with [step 9](#9-register-the-lifecycle-action).

## Undo

Before the commit, the undo block restores the schema folder, removes the report, keeps other staged work staged and
deletes `$work`. It runs only after `apply`. It acts only when the folder is exactly what `apply` (or an approved
`snapshot`) recorded and the index has no staged change under it or to the report: if any entry changed afterwards, it
stops and leaves the folder alone, so work added during review is not deleted. It pins `openspec` and
`openspec/superspec-updates` by changing into them and verifying their physical paths before it reads or removes the
report leaf; a symlinked parent, symlinked report, missing hash or changed hash stops it.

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

After the commit, `git revert <commit>`. When [step 9](#9-register-the-lifecycle-action) committed the lifecycle
action, revert that commit first, then the update's (newest first). Git refuses while other changes are staged, so
commit or unstage them first.

## 9. Register the lifecycle action

Run this after the commit block, and also when prepare printed `already up to date`. Run [SKILL.md](../SKILL.md)
[Lifecycle action](../SKILL.md#lifecycle-action) (follow the link; do not copy it here), with its check.

- The block printed `dirty:`: the file had uncommitted changes before this step. Leave the edit uncommitted and say so;
  run neither block below, also when the check failed. Report a failed check's output.
- `openspec/config.yaml` did not change: there is nothing to commit. Report a failed check with its output.
- It changed: show `git diff -- openspec/config.yaml` and **wait for the owner's approval**. Approved, run the register
  block, which commits that file alone. On a refusal or a failed check, run the unregister block, which restores it,
  and report the check's output when it failed.

```bash
# update:register
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
git add -- openspec/config.yaml && git commit -q -m "chore: register the Superspec apply-completed action" -- openspec/config.yaml || stop "the commit failed; if git add staged the file, run git restore --staged -- openspec/config.yaml before retrying or running the unregister block"
git log -1 --stat
```

```bash
# update:unregister
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
git restore -- openspec/config.yaml || stop "cannot restore openspec/config.yaml"
```

**Stop if** a block prints `stop:`; show the line and ask the owner.
