# Migrate an unstamped Superspec

`openspec/schemas/superspec/` without a `.superspec-source.yaml` stamp is a copy of an older fork commit plus the
repository's own edits. This mode replaces it with the fork's `main`, reports every change and what the replace
dropped, places the repository's Superspec rules in one file each, adds the policy, the reminder and the stamp,
checks the result and makes one revertible commit. A copy with a stamp is not migrated: it is updated by
[update](update.md).

## Before you start

- Run every command from the repository root; a `cd` in one shell call does not reach the next.
- The schema and the policy are instructions you are about to install: read the diff before you commit, and
  migrate only from a source the owner trusts.
- Run every block as one shell call, exactly as written: `bash <<'BLOCK'`, then the block, then `BLOCK`. The blocks
  use POSIX `sh` features and run under `sh` too. A block prints `stop: <reason>` to stderr and exits 1 when it fails.
- `$work` below is the `work:` path the prepare block prints. Each block is its own shell call, so write that path
  out in every later command.
- The blocks write nothing in the repository before the apply block. State lives in `$work`, inside `.git`, so it
  survives the calls and the owner's thinking, and is never committed.

## Prepare

First run `openspec validate --all`. **Stop if** it already fails: say to fix that first, and write nothing.

Then run the block. It checks that the copy has no stamp, that it and the likely targets are committed, clones the
source inside `$work`, copies ours and theirs from Git's stored blobs, records the starting status and the hashes of
anything already dirty, and prints `source:`, `fork:`, `work:` and `report:`.

```bash
# migrate:prepare
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" && root="$(pwd -P)" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-migrate"
tab="$(printf '\t')"
targets="AGENTS.md CLAUDE.md .agents/harness.json .agents/hooked-rules .agents/rules openspec/config.yaml openspec/decision-policy.md openspec/specs"
for c in openspec git; do command -v "$c" >/dev/null || stop "$c is missing"; done
[ -d "$dir" ] || stop "$dir is missing; onboard first"
{ [ ! -e "$dir/.superspec-source.yaml" ] && [ ! -L "$dir/.superspec-source.yaml" ]; } || stop "$dir has a stamp; follow references/update.md"
openspec validate --all || stop "openspec validate --all fails; fix it first and write nothing"
changed="$(git status --porcelain --untracked-files=all --ignored -- "$dir")" || stop "git status failed"
[ -z "$changed" ] || stop "$dir has uncommitted, untracked or ignored files"
for t in $targets; do
  changed="$(git status --porcelain --untracked-files=all -- "$t")" || stop "git status failed"
  [ -z "$changed" ] || stop "$t has uncommitted changes; commit or revert them first"
done
git diff --cached --quiet -- "$dir" $targets || stop "$dir or a likely target has staged changes; unstage them first"
source="${SUPERSPEC_SOURCE:-https://github.com/raidenyn/superspec}"
rm -rf "$work" && mkdir -p "$work" || stop "cannot create $work"
git clone --quiet --no-checkout -- "$source" "$work/src" || stop "cannot clone $source"
theirs="$(git -C "$work/src" rev-parse --verify --quiet 'refs/remotes/origin/main^{commit}')" || stop "$source has no main branch"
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
export_tree "$work/src" "$theirs" theirs
export_tree "$root" HEAD ours
git rev-parse HEAD > "$work/head" && date +%F > "$work/date" \
  && printf '%s\n' "$theirs" > "$work/theirs-commit" && printf '%s\n' "$source" > "$work/source" \
  || stop "cannot record the run"
git status --porcelain -z --untracked-files=all --no-renames > "$work/status-at-prepare" || stop "cannot record the starting status"
tr '\0' '\n' < "$work/status-at-prepare" | cut -c4- | sed '/^$/d' > "$work/prepared-paths" || stop "cannot read the starting status"
: > "$work/dirty-hashes" || stop "cannot record the starting status"
while IFS= read -r p; do
  if [ -f "$p" ]; then h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"; else h=absent; fi
  printf '%s %s\n' "$h" "$p" >> "$work/dirty-hashes" || stop "cannot record the starting status"
done < "$work/prepared-paths"
echo "source: $source"; echo "fork: $theirs"; echo "work: $work"
echo "report: openspec/superspec-updates/$(cat "$work/date")-$(printf '%s' "$theirs" | cut -c1-7).md"
```

**Stop if** it prints `stop:`; show the line and write nothing.

- `has a stamp`: the copy is stamped, so it is not migrated. Point the owner to [update](update.md) and write nothing.
- `source:` is not `https://github.com/raidenyn/superspec`: **stop and ask the owner** before going on; a source they
  do not name is not one to install.

## Plan

Run the block. It compares ours and theirs file by file, writes `$work/plan`, the diff of everything the replace
drops to `$work/dropped.diff`, and the fork commit whose schema folder equals the copy exactly to `$work/exact-match`.
It touches nothing in the repository.

```bash
# migrate:plan
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" && root="$(pwd -P)" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-migrate"
tab="$(printf '\t')"
[ -f "$work/theirs-commit" ] || stop "run the prepare block first"
[ -d "$work/theirs" ] || stop "run the prepare block first"
: > "$work/found" || stop "cannot list the copy"
for v in ours theirs; do (cd "$work/$v" && find . -type f) >> "$work/found" || stop "cannot list $v"; done
sed 's|^\./||' "$work/found" | LC_ALL=C sort -u > "$work/paths" || stop "cannot list the files"
: > "$work/plan" || stop "cannot write the plan"
while IFS= read -r rel; do
  o="$work/ours/$rel"; t="$work/theirs/$rel"
  if [ -f "$o" ] && [ -f "$t" ]; then
    if cmp -s "$o" "$t"; then kind=unchanged; else kind=replaced; fi
  elif [ -f "$t" ]; then kind=added
  elif [ -f "$o" ]; then kind=removed
  else continue
  fi
  printf '%s\t%s\n' "$kind" "$rel" >> "$work/plan" || stop "cannot write the plan"
done < "$work/paths"
git diff --no-index -- "$work/ours" "$work/theirs" > "$work/dropped.diff"; code=$?
[ "$code" -le 1 ] || stop "cannot write the dropped diff"
ours_tree="$(git rev-parse --verify --quiet "HEAD:$dir")" || stop "cannot read $dir at HEAD"
exact=none
if [ -n "$ours_tree" ]; then
  for c in $(git -C "$work/src" rev-list 'refs/remotes/origin/main'); do
    t="$(git -C "$work/src" rev-parse --verify --quiet "$c:$dir")" || continue
    if [ "$t" = "$ours_tree" ]; then exact="$c"; break; fi
  done
fi
printf '%s\n' "$exact" > "$work/exact-match" || stop "cannot record the exact match"
cat "$work/plan"
```

It prints `plan` lines, `<kind><tab><path>`, sorted by path, with these kinds:

| Kind | Meaning |
|---|---|
| `unchanged` | the fork did not change it |
| `replaced` | both have it and it differs; the fork's version wins |
| `added` | only the fork has it |
| `removed` | only the copy has it; the replace deletes it |

`exact-match` is the newest fork commit whose schema folder equals `HEAD`'s, or `none`. It is an exact tree match,
not a guess about the nearest version. Show the plan and the dropped diff to the owner; the diff holds the fork's
changes and the copy's local edits alike, because an unstamped copy has no base to tell them apart.

**Stop if** it prints `stop:`; show the line and write nothing.

## Apply

Run the block. It refuses when a commit changed the copy since prepare, then makes
`openspec/schemas/superspec/` the fork's `main` folder plus a new install stamp, rewriting only files whose content
differs. From here on the repository is changed.

```bash
# migrate:apply
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" && root="$(pwd -P)" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-migrate"
tab="$(printf '\t')"
[ -f "$work/plan" ] || stop "run the plan block first"
[ ! -f "$work/applied" ] || stop "already applied"
git diff --quiet "$(cat "$work/head")" HEAD -- "$dir" || stop "a commit changed $dir since the prepare block; start again"
changed="$(git status --porcelain --untracked-files=all --ignored -- "$dir")" || stop "git status failed"
[ -z "$changed" ] || stop "$dir changed since the prepare block; start again"
while IFS= read -r rel; do
  [ -f "$work/theirs/$rel" ] || continue
  git check-ignore -q -- "$dir/$rel" && stop "an ignore rule would leave $dir/$rel out of the commit; fix .gitignore and start again"
done < "$work/paths"
git check-ignore -q -- "$dir/.superspec-source.yaml" && stop "an ignore rule would leave $dir/.superspec-source.yaml out of the commit; fix .gitignore and start again"
source="$(cat "$work/source")"
theirs="$(cat "$work/theirs-commit")"
# Writes the stamp onboard writes, naming the fork commit this copy came from.
{
  printf '%s\n' '# Written by superspec-setup: the fork commit this schema copy came from.'
  printf '%s\n' '# superspec-setup reads it as the base of a three-way update. Do not edit.'
  printf 'source: %s\n' "$source"
  printf 'ref: main\n'
  printf 'commit: %s\n' "$theirs"
  printf 'installed: %s\n' "$(cat "$work/date")"
} > "$work/stamp" || stop "cannot write the stamp"
: > "$work/applied" || stop "cannot record the run"
# Only changed files are touched, so the rest keep their line endings and modes.
while IFS= read -r rel; do
  cur="$dir/$rel"; t="$work/theirs/$rel"
  if [ -f "$t" ]; then
    [ -f "$cur" ] && cmp -s "$t" "$cur" && continue
    mkdir -p "$(dirname "$cur")" && cp "$t" "$cur" || stop "cannot write $rel; show git status and ask the owner"
  else
    [ ! -f "$cur" ] || rm -f "$cur" || stop "cannot delete $rel; show git status and ask the owner"
  fi
done < "$work/paths"
find "$dir" -mindepth 1 -depth -type d -empty -exec rmdir {} \; || stop "cannot remove empty folders"
cp "$work/stamp" "$dir/.superspec-source.yaml" || stop "cannot write the stamp; show git status and ask the owner"
git status --short --untracked-files=all -- "$dir"
```

**Stop if** it prints `stop:`. If a commit changed the copy, start again at prepare. If the owner abandons the
migration before this block, delete `$work`.

## Record

Before running the block, list every path outside `openspec/schemas/superspec/` that the owner's answers make
migrate write or change in `$work/extra`, one repository path per line, for example
`openspec/decision-policy.md`, `AGENTS.md`, `.agents/harness.json`, `.agents/hooked-rules/<name>.md` or a rule file
an answer edited. Then run the block, which refuses a path that was already dirty at prepare, was not announced, or
is not safe to restore, writes `$work/manifest`, and prints the folder's status.

```bash
# migrate:record
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" && root="$(pwd -P)" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-migrate"
tab="$(printf '\t')"
[ -f "$work/applied" ] || stop "run the apply block first"
report="openspec/superspec-updates/$(cat "$work/date")-$(cut -c1-7 "$work/theirs-commit").md"
: > "$work/extra-all" || stop "cannot read the list of extra paths"
if [ -f "$work/extra" ]; then
  sed -e 's/\r$//' -e '/^$/d' "$work/extra" > "$work/extra-all" || stop "cannot read the list of extra paths"
fi
while IFS= read -r p; do
  case "$p" in
    .|./*|*/./*|*/|*//*) stop "$p is not a canonical path; write it exactly as git status prints it" ;;
  esac
  case "$p" in
    /*|..|../*|*/..|*/../*) stop "$p is not a safe path: it must stay inside the repository" ;;
    "$dir"|"$dir"/*) stop "$p is not a safe path: it is inside $dir" ;;
    .git|.git/*) stop "$p is not a safe path: it is inside .git" ;;
  esac
  [ ! -d "$p" ] || stop "$p is a directory; list each file instead"
  git check-ignore -q -- "$p" && stop "$p is ignored; an ignore rule would leave it out of the commit"
  d="$(dirname "$p")"
  while [ ! -e "$d" ] && [ "$d" != . ] && [ "$d" != / ]; do d="$(dirname "$d")"; done
  [ -e "$d" ] || stop "$p is not a safe path: its folder is missing"
  real="$(cd "$d" && pwd -P)" || stop "cannot read the folder of $p"
  if [ "$d" = . ]; then [ "$real" = "$root" ] || stop "$p is not a safe path: its folder is a symlink"
  else [ "$real" = "$root/$d" ] || stop "$p is not a safe path: its folder is a symlink"; fi
  grep -qixF -- "$p" "$work/prepared-paths" 2>/dev/null \
    && stop "$p was dirty before the migration; commit or revert that edit, then start again"
done < "$work/extra-all"
mv "$work/extra-all" "$work/extra-ok" || stop "cannot record the list of extra paths"
git status --porcelain -z --untracked-files=all --no-renames > "$work/status-now" || stop "git status failed"
tr '\0' '\n' < "$work/status-now" | cut -c4- | sed '/^$/d' > "$work/now-paths" || stop "cannot read git status"
while IFS= read -r p; do
  case "$p" in "$dir"|"$dir"/*) continue ;; esac
  [ "$p" = "$report" ] && continue
  grep -qxF -- "$p" "$work/extra-ok" 2>/dev/null && continue
  grep -qxF -- "$p" "$work/prepared-paths" 2>/dev/null && continue
  stop "$p is not listed in extra; add it to $work/extra"
done < "$work/now-paths"
while IFS= read -r line; do
  [ -n "$line" ] || continue
  p="${line#* }"; was="${line%% *}"
  if [ -f "$p" ]; then now="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"; else now=absent; fi
  [ "$now" = "$was" ] || stop "$p changed since prepare; put back the state prepare recorded and start again"
done < "$work/dirty-hashes"
: > "$work/manifest.unsorted" || stop "cannot record the result"
find "$dir" -type f -print > "$work/entries" || stop "cannot list $dir"
while IFS= read -r p; do
  h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"
  printf '%s %s\n' "$h" "$p" >> "$work/manifest.unsorted" || stop "cannot record the result"
done < "$work/entries"
while IFS= read -r p; do
  if [ -f "$p" ]; then h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"; else h=absent; fi
  printf '%s %s\n' "$h" "$p" >> "$work/manifest.unsorted" || stop "cannot record the result"
done < "$work/extra-ok"
LC_ALL=C sort -o "$work/manifest" "$work/manifest.unsorted" || stop "cannot sort the manifest"
rm -f "$work/manifest.unsorted"
git status --short --untracked-files=all -- "$dir"
```

**Stop if** it prints `stop:`. An `extra` path that was dirty at prepare must be committed or reverted first; a path
migrate changed that is not in `extra` must be listed there or put back. Fix `$work/extra` and run the block again;
it may run as often as needed, and every later block refuses until `manifest` matches.

## Report

Draft the report at the `report:` path the prepare block printed,
`openspec/superspec-updates/<YYYY-MM-DD>-<first 7 of the fork commit>.md`, in `$work/report.md`, then run the block.
It pins `openspec` and `openspec/superspec-updates` by changing into them and checking their physical paths, creates
the folder only as a plain folder, refuses an occupied or symlinked report path, writes with noclobber, and records
the report's hash. When a report at the path already has the recorded hash, it replaces that report from the draft.

```bash
# migrate:report
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" && root="$(pwd -P)" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-migrate"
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
git -C "$root" check-ignore -q -- "openspec/superspec-updates/$leaf" && stop "an ignore rule would leave openspec/superspec-updates/$leaf out of the commit; check .gitignore"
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

**Stop if** it prints `stop:`; show the line and keep the report as it is.

## Review and commit

Show the owner the plan, the report and the result:

```bash
git status --short --untracked-files=all -- openspec/schemas/superspec openspec/superspec-updates
git diff --no-index --ignore-cr-at-eol "$work/theirs" openspec/schemas/superspec
```

Neither command touches the index; `git diff --no-index` exits 1 when there are differences. `--ignore-cr-at-eol`
keeps a CRLF checkout's untouched files out of the diff.

**Wait for the owner's approval** before running the commit block, which stages only the schema folder, the report
and the `extra` paths, commits them with the pathspec form, and removes `$work`:

```bash
# migrate:commit
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" && root="$(pwd -P)" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-migrate"
tab="$(printf '\t')"
[ -f "$work/applied" ] || stop "run the apply block first"
[ -f "$work/manifest" ] || stop "run the record block first"
[ -f "$work/extra-ok" ] || stop "run the record block first"
short="$(cut -c1-7 "$work/theirs-commit")"
report="openspec/superspec-updates/$(cat "$work/date")-$short.md"
[ -f "$report" ] || stop "write the report first: $report"
[ ! -L "$report" ] || stop "$report is a symlink; write the report as a plain file"
[ -f "$work/report-hash" ] || stop "record the report's hash first by running the report block"
report_now="$(git hash-object --no-filters -- "$report")" || stop "cannot read $report"
[ "$(cat "$work/report-hash")" = "$report_now" ] || stop "the report changed after it was shown; show it again and record its hash"
while IFS= read -r rel; do
  [ -f "$work/theirs/$rel" ] || continue
  git check-ignore -q -- "$dir/$rel" && stop "an ignore rule would leave $dir/$rel out of the commit; check .gitignore"
done < "$work/paths"
git check-ignore -q -- "$dir/.superspec-source.yaml" && stop "an ignore rule would leave $dir/.superspec-source.yaml out of the commit; check .gitignore"
git check-ignore -q -- "$report" && stop "an ignore rule would leave $report out of the commit; check .gitignore"
set -- "$dir" "$report"
while IFS= read -r p; do set -- "$@" "$p"; done < "$work/extra-ok"
git diff --cached --quiet -- "$@" || stop "the index has staged changes on the migration's paths; unstage them and run this block again"
git diff --quiet "$(cat "$work/head")" HEAD -- "$@" || stop "the migration changed after it was recorded; show the change, then run record again"
manifest() {
  find "$dir" -type f -print > "$work/entries" || stop "cannot list $dir"
  : > "$work/manifest.unsorted" || stop "cannot record the result"
  while IFS= read -r p; do
    h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"
    printf '%s %s\n' "$h" "$p" >> "$work/manifest.unsorted" || stop "cannot record the result"
  done < "$work/entries"
  while IFS= read -r p; do
    if [ -f "$p" ]; then h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"; else h=absent; fi
    printf '%s %s\n' "$h" "$p" >> "$work/manifest.unsorted" || stop "cannot record the result"
  done < "$work/extra-ok"
  LC_ALL=C sort -o "$1" "$work/manifest.unsorted" || stop "cannot sort the manifest"
  rm -f "$work/manifest.unsorted"
}
manifest "$work/now-manifest"
cmp -s "$work/manifest" "$work/now-manifest" || stop "the migration changed after it was recorded; show the change, then run record again"
rm -f "$work/now-manifest"
git add -A -- "$@" || stop "cannot stage the migration"
git commit -q -m "chore: migrate the Superspec schema to $short" -- "$@" || stop "the commit failed; if git add staged the migration, run git restore --staged -- $dir $report before retrying or running the undo block"
rm -rf "$work"
git log -1 --stat
```

**Stop if** you have not shown the report and the diff, or the owner has not approved. The commit block refuses when
any schema file or `extra` path changed after `record`, when the report changed after its hash was recorded, or when
the index has staged changes on those paths; show the change and run the record block again. Work the owner staged
elsewhere stays out of the commit and stays staged.

## Undo

Before the commit, the undo block restores the schema folder and the tracked `extra` paths from `HEAD`, removes the
untracked `extra` paths and the report, keeps other staged work staged and deletes `$work`. It runs only after
`apply` and `record`. It acts only when every recorded path still matches `$work/manifest`; when one changed
afterwards it stops and leaves the work alone. It pins `openspec` and `openspec/superspec-updates` before reading or
removing the report leaf; a symlinked parent, symlinked report, missing hash or changed hash stops it. When no report
was written it skips the report.

```bash
# migrate:undo
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" && root="$(pwd -P)" || stop "not inside a git repository"
dir=openspec/schemas/superspec
work="$(git rev-parse --absolute-git-dir)/superspec-migrate"
tab="$(printf '\t')"
[ -f "$work/applied" ] || stop "nothing was applied, so there is nothing to undo"
[ -f "$work/manifest" ] || stop "run the record block first"
[ -f "$work/extra-ok" ] || stop "run the record block first"
short="$(cut -c1-7 "$work/theirs-commit")"
leaf="$(cat "$work/date")-$short.md"
report="openspec/superspec-updates/$leaf"
set -- "$dir"
while IFS= read -r p; do set -- "$@" "$p"; done < "$work/extra-ok"
git diff --cached --quiet -- "$@" "$report" || stop "the index has staged changes on the migration's paths; unstage them and run this block again"
git diff --quiet "$(cat "$work/head")" HEAD -- "$@" || stop "the migration changed after it was recorded; show the change, then run record again"
manifest() {
  find "$dir" -type f -print > "$work/entries" || stop "cannot list $dir"
  : > "$work/manifest.unsorted" || stop "cannot record the result"
  while IFS= read -r p; do
    h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"
    printf '%s %s\n' "$h" "$p" >> "$work/manifest.unsorted" || stop "cannot record the result"
  done < "$work/entries"
  while IFS= read -r p; do
    if [ -f "$p" ]; then h="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"; else h=absent; fi
    printf '%s %s\n' "$h" "$p" >> "$work/manifest.unsorted" || stop "cannot record the result"
  done < "$work/extra-ok"
  LC_ALL=C sort -o "$1" "$work/manifest.unsorted" || stop "cannot sort the manifest"
  rm -f "$work/manifest.unsorted"
}
manifest "$work/now-manifest"
cmp -s "$work/manifest" "$work/now-manifest" || stop "the migration changed after it was recorded; show the change, then run record again"
rm -f "$work/now-manifest"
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
while IFS= read -r p; do
  if git -C "$root" ls-files --error-unmatch -- "$p" >/dev/null 2>&1; then
    git -C "$root" restore --source=HEAD --staged --worktree -- "$p" || stop "cannot restore $p"
  else
    rm -f "$root/$p" || stop "cannot remove $p"
  fi
done < "$work/extra-ok"
if [ -n "$pinned" ] && { [ -e "./$leaf" ] || [ -L "./$leaf" ]; }; then
  rm -f "./$leaf" || stop "cannot remove $report"
fi
cd "$root" || stop "cannot return to the repository root"
rm -rf "$work"
git status --short
```

**Stop if** it prints `stop:`; show the line and leave the work as it is. To change an answer, run the undo block
and start again at prepare.

After the commit, `git revert <commit>`; Git refuses while other changes are staged, so commit or unstage them first.
