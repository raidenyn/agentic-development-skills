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
targets="AGENTS.md CLAUDE.md .agents/harness.json .agents/harness .agents/hooked-rules .agents/rules openspec/config.yaml openspec/decision-policy.md openspec/specs"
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

| Kind        | Meaning                                              |
| ----------- | ---------------------------------------------------- |
| `unchanged` | the fork did not change it                           |
| `replaced`  | both have it and it differs; the fork's version wins |
| `added`     | only the fork has it                                 |
| `removed`   | only the copy has it; the replace deletes it         |

`exact-match` is the newest fork commit whose schema folder equals `HEAD`'s, or `none`. It is an exact tree match,
not a guess about the nearest version. Show the plan and the dropped diff to the owner; the diff holds the fork's
changes and the copy's local edits alike, because an unstamped copy has no base to tell them apart.

**Stop if** it prints `stop:`; show the line and write nothing.

## Find Superspec rules

The replace makes the schema folder the fork's, so every Superspec rule the repository states elsewhere needs a home.
Read these places, and list each rule with its file and lines:

- `openspec/config.yaml`: `context`, `rules` and `operations`.
- Every file under `.agents/hooked-rules/` and `.agents/rules/`, plus `AGENTS.md`, `CLAUDE.md` and any file they
  point to.
- `openspec/specs/`.
- Every check that pins a rule file's path, so an answer that moves, renames or deletes a file updates it too.
- Every file those point to for a Superspec step.

A Superspec rule is about an OpenSpec or Superspec step (brainstorm, new, continue, ff, apply, verify, sync, archive,
finalize), an artifact a step writes (proposal, design, specs, tasks, report), the ship flow (pull request, merge,
monitoring), or when to decide, ask or stop. A rule about code style, commit messages or this repository's tooling is
not one, even when it fires at a step. Compare a rule with the new schema copy in `$work/theirs/`: `apply` is what
puts that copy in the repository.

Each Superspec rule is one of three kinds, and each is asked with a recommendation:

| Kind            | The rule                                                                                                  | Recommendation                                                                                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `duplicate`     | also stated in the new schema copy, the policy template (`references/decision-policy.md`) or another file | keep one copy and make the other files point to it; name the file that should hold it                                                                                              |
| `contradiction` | conflicts with the fork's schema copy                                                                     | the fork's schema wins by default: drop the rule or align it; keep the repository's rule only by an owner-approved edit to the schema copy that says it                            |
| `placement`     | stated nowhere else, so its home is a choice                                                              | a step → the schema copy; decide, ask or stop → `openspec/decision-policy.md`; context that is not a step → stays in `config.yaml`; otherwise stays as the single copy where it is |

Show the owner each rule with its file and lines, the kind, the options with their consequences and the
recommendation. **Wait for the owner.** Write nothing for a rule before its answer.

A repository rule that fires at a Superspec step but is not a Superspec rule (commit types, function size, a language
rule) is `kept`: report it and leave its file unchanged unless the owner says otherwise. `kept` is an additive report
kind, used by migration alone.

After the answers, the rule's text is in one file: search the repository for the rule's sentence, not its title, and
check that every other file only points to it. A second copy, or a file that overrides another, is not finished. Keep
the counts the report needs: the rules found and the questions asked.

## Apply

Before the block, list every path outside `openspec/schemas/superspec/` the answers will write or change — a rule
file, `openspec/decision-policy.md`, the reminder, `AGENTS.md`,
`.agents/harness.json`, the files under `.agents/harness/` when step 4 installed `superspec-guards`, a check updated
for a moved, renamed or deleted rule file — and stop when any of them is already dirty at prepare: `grep -qixF -- "<path>"
"$work/prepared-paths"` (the plain list prepare wrote from `status-at-prepare`, compared without case) prints it. That path holds the owner's
own work; after `apply`, `record` refuses it and `undo` would restore over it. Write nothing, show the path, and ask the
owner to commit or revert it, then start again at prepare.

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
[ -f openspec/config.yaml ] || stop "openspec/config.yaml is missing"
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

**Stop if** it prints `stop:`. If a commit changed the copy, start again at prepare. If `openspec/config.yaml` is
missing, commit a config (or onboard) first and start again at prepare; never create one and rerun `apply`. If the owner
abandons the migration before this block, delete `$work`; if they abandon it after this block and before `record`, run
the `record` block, then the `undo` block, which needs the manifest `record` writes to restore every path migrate
changed. Do not add a path the owner was working on to `$work/extra` to get past `record`: `undo` removes an untracked
`extra` path and restores a tracked one, so that would lose or commit their work.

`record` can still refuse after `apply`: an `extra` path was dirty at prepare, the owner kept editing their own file,
or a path migrate did not write changed. When `record` cannot pass, this manual restore is the only exit. Leave out
every path that `$work/status-at-prepare` lists (a case variant too) and every path that is the owner's own work: do
not restore or remove those, show `git diff -- <path>`, and have the owner back out migrate's edit to it by hand.
Show the owner exactly which paths it restores and removes first, then restore every remaining tracked path in
`$work/extra` from `HEAD`, remove every remaining untracked path in `$work/extra` and the report, restore the schema
folder from `HEAD`, clean it, and delete `$work`:

```bash
git restore --source=HEAD --staged --worktree -- openspec/schemas/superspec <each remaining tracked extra path>
git clean -fdx -- openspec/schemas/superspec
rm -f <each remaining untracked extra path> <report>
rm -rf "$work"
```

Write out the `extra` paths and the report path, and `$work` as the `work:` path prepare printed. If a dirty-at-prepare
path is already in `$work/extra`, leave it out of both lists; it holds work that started before the migration, and
neither `git restore` nor `rm` may touch it.

## Carry out the answers

`apply` made the folder the fork's plus the stamp; nothing outside it has changed. Carry out the answers in this
order:

1. Edit `openspec/schemas/superspec/` where an answer places a rule in a schema step. A `placement`, `duplicate` or
   `contradiction` answer that edits the schema copy is the owner's edit on top of the fork's folder: make it after
   `apply`, and report it with the schema file as its destination. Do not list it in `$work/extra`; it is inside the
   folder, which `record` covers.
2. Rewrite a Superspec hooked rule that restates steps, never one that is `kept`. Keep its front matter (`pointer`,
   `skills`, `gates`, `commands`, `stops`), so it still fires at the same moments. Replace the body with only the
   pointer for the moment it fires: before a step, run `openspec instructions <step> --change <name>` and follow it;
   after archive, follow `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else reread `finalize` in `openspec/schemas/superspec/schema.yaml`; for a decision, ask or stop, read
   `openspec/decision-policy.md`. It names only when to look again and where, never what a step does. When the
   reminder file step 4 installs or keeps already fires at the same moments (the rule's `skills`, `gates`, `commands`
   and `stops` are within the reminder's), delete the rule instead: the reminder text lives only in the reminder file,
   and the rule must not repeat it. Report the answer under the rule's row with the single home as its destination: the
   schema file that states the step, or the reminder when that is the only file left that points to it.
3. Install `openspec/decision-policy.md` as onboard step 6 does ([SKILL.md](../SKILL.md) step 6): copy
   `references/decision-policy.md` when the file is missing. Keep an existing policy file, and add the rows the
   answers add to the policy whether it was just copied or already there, keeping its other rows and wording.
4. Install the reminder as [SKILL.md](../SKILL.md) "Reminder" says: run its block, which picks `rule-engine` or a
   `hooked-rules` of 0.18 or older, and on `install: superspec-guards` install that tool first. Every file the install
   wrote under `.agents/harness/` (`git status` lists them: the tool's folder and `.agents/harness/lock.json`) goes
   into `$work/extra`, so the commit holds them and the undo restores them. On `tool: none` it gets the `AGENTS.md`
   line, except where the repository has its own rule runtime (`.agents/hooked-rules/`, no
   `.agents/harness/rule-engine/cli.mjs`, no `.agents/harness/hooked-rules/cli.mjs`, and a script of its own that
   renders the pointer block): write the reminder as a rule file named by that repository's naming rule
   (`repo-superspec-reminder.md` in a repository whose rule files take a `repo-` prefix), regenerate the pointer block
   with that script, and keep an existing reminder under that name instead of adding a second. This one reminder file
   is the single home of the reminder text: a rule step 2 kept names only its own pointer, and a rule that repeated
   the reminder was deleted. A leftover `.agents/hooked-rules/` with no such script gets the `AGENTS.md` line.
5. Move, rewrite or delete the other rule files where the answers say, and make every file that mentioned the rule
   point to its one home. Update each check that pins a moved, renamed or deleted rule file's path.
6. After those edits, run [SKILL.md](../SKILL.md) [Lifecycle action](../SKILL.md#lifecycle-action) (follow the link; do
   not copy it here), with its check. When the block or your hand edit changed `openspec/config.yaml`, list it in
   `$work/extra`, so it is in the migration commit and its undo. A `dirty:` line is expected when an answer edited the
   file. Fix a failed check by hand and check again; if it cannot pass, run `record`, then `undo`.

When the edits are done, the whole reminder text is in exactly one file, the reminder step 4 installed or kept; a rule
step 2 rewrote names only its own pointer and never repeats it, and a rule the reminder already covers was deleted.

List every path outside `openspec/schemas/superspec/` that this work wrote or changed in `$work/extra`, one repository
path per line, exactly as `git status` prints it: a rule file an answer edited, moved or deleted,
`openspec/decision-policy.md`, the reminder, `AGENTS.md`,
`.agents/harness.json`, the files under `.agents/harness/` when step 4 installed `superspec-guards`, a check updated
for a moved, renamed or deleted rule file's path, `openspec/config.yaml` (when the lifecycle step changed it).
Run the `record` block after the owner has seen the edits; it writes the manifest `commit` and `undo` compare against.

## Record

Before running the block, list every path outside `openspec/schemas/superspec/` that the owner's answers make migrate
write or change in `$work/extra`, one repository path per line, for example `openspec/decision-policy.md`, `AGENTS.md`,
`.agents/harness.json`, `.agents/hooked-rules/<name>.md`, a rule file an answer edited, moved or deleted, or
`openspec/config.yaml` (when the lifecycle step changed it). Then run the block. It refuses a path that is unsafe, a
symlink, a directory, absent and untracked, ignored, dirty at prepare, or not announced; it writes `$work/manifest` and
prints the folder's status.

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
  [ ! -L "$p" ] || stop "$p is a symlink; list a regular file instead"
  git check-ignore -q -- "$p" && stop "$p is ignored; an ignore rule would leave it out of the commit"
  d="$(dirname "$p")"
  while [ ! -e "$d" ] && [ "$d" != . ] && [ "$d" != / ]; do d="$(dirname "$d")"; done
  [ -e "$d" ] || stop "$p is not a safe path: its folder is missing"
  real="$(cd "$d" && pwd -P)" || stop "cannot read the folder of $p"
  if [ "$d" = . ]; then [ "$real" = "$root" ] || stop "$p is not a safe path: its folder is a symlink"
  else [ "$real" = "$root/$d" ] || stop "$p is not a safe path: its folder is a symlink"; fi
  grep -qixF -- "$p" "$work/prepared-paths" 2>/dev/null \
    && stop "$p was dirty before the migration; keep that edit and do not continue this migration"
  [ -e "$p" ] || git cat-file -e "HEAD:$p" 2>/dev/null \
    || stop "$p is absent and not tracked at HEAD; list only a path migrate wrote or deleted"
done < "$work/extra-all"
mv "$work/extra-all" "$work/extra-ok" || stop "cannot record the list of extra paths"
git status --porcelain -z --untracked-files=all --no-renames > "$work/status-now" || stop "git status failed"
tr '\0' '\n' < "$work/status-now" | cut -c4- | sed '/^$/d' > "$work/now-paths" || stop "cannot read git status"
while IFS= read -r p; do
  case "$p" in "$dir"|"$dir"/*) continue ;; esac
  [ "$p" = "$report" ] && continue
  grep -qxF -- "$p" "$work/extra-ok" 2>/dev/null && continue
  grep -qxF -- "$p" "$work/prepared-paths" 2>/dev/null && continue
  stop "$p changed and is not listed in extra. If migrate wrote it, add it to $work/extra; if it is the owner's own work, stop and ask: undo would remove an untracked path and commit would include it"
done < "$work/now-paths"
while IFS= read -r line; do
  [ -n "$line" ] || continue
  p="${line#* }"; was="${line%% *}"
  if [ -f "$p" ]; then now="$(git hash-object --no-filters -- "$p")" || stop "cannot read $p"; else now=absent; fi
  [ "$now" = "$was" ] || stop "$p changed since prepare; keep the owner's work: put it back to the state prepare recorded and run this block again, or use the manual restore under Apply's Stop if"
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

**Stop if** it prints `stop:`. A path that was dirty at prepare holds the owner's own work: keep it, do not continue
the migration, and use the manual restore under Apply's "Stop if", leaving that path out of both of its lists; that
restore is the only exit when `record` cannot pass.
A path migrate changed that is not in `extra` must be listed there when migrate wrote it; when it is the owner's own
work, keep it and stop, and never add it to get past this block. Fix `$work/extra` with the paths migrate wrote and run
the block again; it may run as often as needed, and every later block refuses until `manifest` matches.

## Checks

Run all three:

1. `openspec schema validate superspec`
2. the Superpowers-name loop of [SKILL.md](../SKILL.md) step 5 (follow the link; do not copy it here)
3. `openspec validate --all`

**Stop if** any check fails: show the output and commit nothing. Ask the owner: fix a file (edit it, name what changed
in the report, and run all three checks again), or run the undo block. A fix changes a path after `record` wrote the
manifest: list a new path outside the folder in `$work/extra`, run the `record` block again, and update the report and
run its block again once it is written.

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

The report follows update's header and table:

```markdown
# Superspec migration <YYYY-MM-DD>

- Source: <url>
- Base: none (unstamped copy; replaced by the fork)
- Fork commit: <40-hex>
- Exact match: <exact-match>
- Consistency check: not run (fork wins); rules found: <N>, questions: <M>

| Source file | Change | Kind | Destination file | Owner's answer |
|---|---|---|---|---|
```

`Source` is `$work/source`, the title's date is `$work/date`, `Fork commit` is `$work/theirs-commit`, and `Exact
match` is `$work/exact-match`: the fork commit whose schema folder equals the copy before the migration, or `none`.
`rules found` counts every rule row in the table, including a `kept` rule that was not asked; `questions` counts the
questions put to the owner (a `kept` rule that stays unchanged needs none, so it has a row but no question). The
consistency check is not run because the fork wins: there is no merge result to read. `Change` describes what happened
in words; `Kind` is one of the values below.

| Plan or rule                        | `Source file`                  | `Kind`                | `Destination file`                                                                                                 |
| ----------------------------------- | ------------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| plan `replaced` or `added`          | the fork's path                | `taken from the fork` | the same path under `openspec/schemas/superspec/`                                                                  |
| plan `removed`                      | the copy's path                | `taken from the fork` | `deleted`                                                                                                          |
| rule stated twice                   | the file the rule was found in | `duplicate`           | the one file that now states it, or the reminder that is the only file left that points to it                      |
| rule that contradicted the fork     | the file the rule was found in | `contradiction`       | the file that now states it, or `deleted`                                                                          |
| rule with a home to choose          | the file the rule was found in | `placement`           | where it now lives: a schema file, `openspec/decision-policy.md`, `openspec/config.yaml`, or the file it stayed in |
| repository rule at a Superspec step | the file the rule was found in | `kept`                | the same file, unchanged                                                                                           |

Every plan entry whose kind is not `unchanged` has a row, and so does every rule found. `Owner's answer` is the
answer for a rule that was asked, and `-` for a plan row and for a `kept` rule that was left alone. `kept` is an
additive kind, used by migration alone; a stamped update uses neither it nor `placement`. Below the table, name the
paths in `$work/extra` that are not a rule's destination with `wrote` or `kept`: the policy, the reminder, the
`AGENTS.md` pointer block, the `.agents/harness.json` stop, the `superspec-guards` install and the lifecycle action in `openspec/config.yaml`.

End the report with a `## Differences the replace dropped (local edits and fork changes alike)` section whose body is
the contents of `$work/dropped.diff` in one diff code block, whole: it holds the fork's changes and the copy's local
edits alike, because an unstamped copy has no base to tell them apart. When the diff is empty, say the copy held
nothing the replace dropped.

## Review and commit

Show the owner the plan, the report and the result:

```bash
git status --short --untracked-files=all -- openspec/schemas/superspec openspec/superspec-updates
git diff --no-index --ignore-cr-at-eol "$work/theirs" openspec/schemas/superspec
```

Neither command touches the index; `git diff --no-index` exits 1 when there are differences. `--ignore-cr-at-eol`
keeps a CRLF checkout's untouched files out of the diff.

The folder diff does not hold the `extra` paths: show `git diff -- <path>` for each one that changed and the whole
file for each new one, so the owner sees the policy, the reminder and every rule file the answers changed before
approving. The report's rows name what each edit did.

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
find "$dir" -type f -print > "$work/commit-files" || stop "cannot list $dir"
while IFS= read -r f; do
  git check-ignore -q -- "$f" && stop "an ignore rule would leave $f out of the commit; check .gitignore"
done < "$work/commit-files"
rm -f "$work/commit-files"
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
# A tool folder the migration installed leaves no empty folder behind.
[ ! -d "$root/.agents/harness" ] || find "$root/.agents/harness" -mindepth 1 -depth -type d -empty -exec rmdir {} + \
  || stop "cannot remove an empty folder under .agents/harness"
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
