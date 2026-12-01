# Superspec migrate run: 2026-12-01 (unstamped copy)

Recorded proof for the `migrate-unstamped-superspec` change, tasks 3.1 and 3.2. This is the run that follows
`skills/superspec-setup/references/migrate.md` as written; every block below is copied from that file and was run with
`bash` as one shell call. The two scratch repositories live under `/tmp/opencode` and are never part of this
worktree. Record worktree: `/home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95` at
`af20d17c`. Output is as printed, with ANSI colour codes stripped; `openspec init` printed coloured check marks, shown
plain here.

Fixture 1 (`/tmp/opencode/superspec-migrate-run`) is the harness repository: an unstamped copy of the fork's
`e1c8f41` schema folder plus one committed local edit, a `config.yaml` rule that restates a schema step, a hooked rule
that restates the same step, a repository hooked rule that fires at apply, a doc rule found nowhere else, and this
repository's harness. Its migration is one commit, `58a2fc2`.

Fixture 2 (`/tmp/opencode/superspec-own-runtime-run`) is a repository with its own rule runtime and an existing
reminder. It is recorded down to the reminder step, which is the step in question.

The controller ruling that overrides the plan's wording is recorded under "Carry out the answers": the finalize rule's
triggers fall within the reminder's, so Task 2's prose deletes it instead of rewriting it, and the reminder is the
single home.

## Environment

```text
$ openspec --version
2.2.0
$ node --version
v26.13.1
```

The fork was cloned once, outside the scratch repositories, to read `e1c8f41`'s schema folder:

```text
$ cd /tmp/opencode
$ git clone -q https://github.com/raidenyn/superspec.git superspec-fork
$ git -C superspec-fork log --oneline -3
1469308 Merge pull request #3 from raidenyn/docs/fork-v6-docs
829c354 docs: describe superspec v6 and install it from the fork
565a409 Merge pull request #2 from raidenyn/feat/superspec-issue-1
$ git -C superspec-fork rev-parse HEAD
1469308f193bc406487da8403900051df0960652
```

## Fixture 1: the scratch repository

The copy is `e1c8f41`'s schema folder with no stamp and one local edit: a `## Rollout` section appended to
`templates/design.md`, a file the fork did not change, so the plan shows the edit and the replace drops it.

```text
$ rm -rf /tmp/opencode/superspec-migrate-run
$ mkdir -p /tmp/opencode/superspec-migrate-run
$ cd /tmp/opencode/superspec-migrate-run
$ git init -q -b main
$ git config user.name "Superspec Migrate Run"; git config user.email "superspec-migrate-run@example.invalid"
$ git -C /tmp/opencode/superspec-fork archive e1c8f41 openspec/schemas/superspec | tar -x -C .
$ cat >> openspec/schemas/superspec/templates/design.md <<'EOF'

## Rollout

<!-- How the change reaches production and who watches it -->
EOF
$ NO_COLOR=1 openspec init --tools claude --profile custom --scope project --no-animation >/dev/null 2>&1; echo "init=$?"
init=0
$ sed -i 's/^schema: .*/schema: superspec/' openspec/config.yaml
$ cat >> openspec/config.yaml <<'EOF'

rules:
  tasks:
    - "After the last apply task, run verify and then finalize in the same turn."
EOF
$ cp -R /home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95/.agents/harness .agents/harness
$ cp /home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95/.agents/harness.json .agents/harness.json
$ mkdir -p .agents/hooked-rules
$ cp /home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95/.agents/hooked-rules/repo-superspec-finalize.md .agents/hooked-rules/
$ cp /home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95/.agents/hooked-rules/repo-commit-types.md .agents/hooked-rules/
$ cat > AGENTS.md <<'EOF'
# Fixture repository

A repository with an unstamped Superspec schema copy.

Read `docs/workflow.md` for this repository's workflow notes.
EOF
$ node .agents/harness/hooked-rules/cli.mjs pointers
hooked-rules: pointers written
$ mkdir -p docs
$ cat > docs/workflow.md <<'EOF'
# Workflow

This repository runs OpenSpec 2 with the Superspec schema.

## Tasks

Leave a task unticked when it depends on an unmerged change, and name that change in the task line.
EOF
$ git add -A
$ git commit -q -m "chore: add an unstamped Superspec copy and this repository's rules"
$ git log --oneline
2fd2af6 chore: add an unstamped Superspec copy and this repository's rules
$ git status --short
$ openspec validate --all
No items found to validate.
```

The harness was installed by copying this repository's `.agents/harness/` and `.agents/harness.json`. That
`.agents/harness.json` already lists `superspec-finalize-pending` under `hooked-rules.stops`, so the reminder step's
stop merge keeps it and the file does not change; nothing else runs the harness in the fixture.

## Prepare

```text
$ bash <<'BLOCK'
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
BLOCK
No items found to validate.
source: https://github.com/raidenyn/superspec
fork: 1469308f193bc406487da8403900051df0960652
work: /tmp/opencode/superspec-migrate-run/.git/superspec-migrate
report: openspec/superspec-updates/2026-12-01-1469308.md
```

The default source is printed, so no owner question about it. `$work` is
`/tmp/opencode/superspec-migrate-run/.git/superspec-migrate`.

## Plan

```text
$ bash <<'BLOCK'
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
BLOCK
replaced	INTEGRATION.md
replaced	README.md
replaced	schema.yaml
replaced	templates/apply.md
replaced	templates/brainstorm.md
replaced	templates/design.md
replaced	templates/finalize.md
unchanged	templates/plan.md
unchanged	templates/proposal.md
unchanged	templates/spec.md
replaced	templates/tasks.md
replaced	templates/verify.md
$ echo "--- exact: $(cat .git/superspec-migrate/exact-match)"
--- exact: none
$ echo "--- dropped.diff lines: $(wc -l < .git/superspec-migrate/dropped.diff)"
--- dropped.diff lines: 2023
```

`templates/design.md` is `replaced` because of the local `## Rollout` edit; every other `replaced` file is the fork's
change. `exact-match` is `none`, as it should be for `e1c8f41` plus an edit. The dropped diff is 2023 lines and holds
the fork's changes and the local edit together; the report's last section embeds it whole and `run/report.md` carries
it.

## Find Superspec rules

Read in the places migrate.md names. `openspec/specs/` is empty, there is no `.agents/rules/`, and no check in this fixture pins a rule file's path.
`AGENTS.md` points at `docs/workflow.md` and at the hooked-rule files read here, so both the doc rule and the hooked
rules are found where migrate.md says to look.

```text
$ nl -ba openspec/config.yaml | tail -5
    32	#         - Summarize the archive outcome before finishing
    33	
    34	rules:
    35	  tasks:
    36	    - "After the last apply task, run verify and then finalize in the same turn."

$ nl -ba .agents/hooked-rules/repo-superspec-finalize.md
     1	---
     2	pointer: "After apply, run verify then finalize; delivered at apply, verify and archive and at a stop before finalize; read this file then if it was not."
     3	skills: ["openspec-apply-change", "openspec-verify-change", "openspec-archive-change"]
     4	stops: ["superspec-finalize-pending"]
     5	---
     6	
     7	After the last apply task, run `openspec-verify-change`, then the finalize artifact
     8	(`openspec instructions finalize --change <name>`), in the same turn. Stop only when verify fails or the
     9	user said to stop.

$ nl -ba .agents/hooked-rules/repo-commit-types.md
     1	---
     2	pointer: "Conventional Commits for commits and PR titles"
     3	skills: ["openspec-apply-change"]
     4	gates: ["\\bgit\\b[^;&|\\n]*?\\scommit\\b", "\\bgh\\s+pr\\s+(create|edit)\\b"]
     5	---
     6	
     7	Commits and PR titles follow Conventional Commits: `type(optional scope): summary`.
     8	
     9	- Allowed types: `feat`, `fix`, `perf`, `docs`, `chore`, `ci`, `build`, `refactor`, `test`, `style`, `revert`.
    10	- `feat` bumps the minor version; `!` after the type or a `BREAKING CHANGE:` line bumps the major version; anything else bumps the patch version.
    11	- A PR title is at most 92 characters. GitHub squashes with the PR title as the commit subject, so the title picks the bump, and the parser matches `BREAKING CHANGE:` even inside a code fence.

$ nl -ba docs/workflow.md
     1	# Workflow
     2	
     3	This repository runs OpenSpec 2 with the Superspec schema.
     4	
     5	## Tasks
     6	
     7	Leave a task unticked when it depends on an unmerged change, and name that change in the task line.

$ nl -ba AGENTS.md
     1	# Fixture repository
     2	
     3	A repository with an unstamped Superspec schema copy.
     4	
     5	Read `docs/workflow.md` for this repository's workflow notes.
     6	
     7	## Hook-delivered rules
     8	<!-- hooked-rules:begin -->
     9	- Conventional Commits for commits and PR titles — .agents/hooked-rules/repo-commit-types.md
    10	- After apply, run verify then finalize; delivered at apply, verify and archive and at a stop before finalize; read this file then if it was not. — .agents/hooked-rules/repo-superspec-finalize.md
    11	<!-- hooked-rules:end -->

$ ls .agents/rules openspec/specs 2>&1
ls: cannot access '.agents/rules': No such file or directory
openspec/specs:
```

Compared with the new schema copy:

```text
$ grep -n "Convergence loop" -A 3 .git/superspec-migrate/theirs/schema.yaml
735:       Convergence loop — react to the verify outcome:
736-       - PASS or PASS_WITH_WARNINGS → go on to the `finalize` artifact.
737-       - FAIL with code-fixable items → fix the verify findings in the
738-         apply worktree (directly, or as new tasks in tasks.md), commit,

$ grep -rn "depends on an unmerged change" .git/superspec-migrate/theirs
exit=1

$ tail -3 .git/superspec-migrate/theirs/templates/tasks.md
- [ ] 2.2 <!-- Task description -->

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
```

Four Superspec rules found; three questions asked. `repo-commit-types.md` is a repository rule, so it is `kept` and
asked nothing.

### Q1: `duplicate`, `openspec/config.yaml:34-36`

The rule: "After the last apply task, run verify and then finalize in the same turn."

It is stated in the new schema copy twice: the `apply:` block's convergence loop (`schema.yaml:736`, "PASS or
PASS_WITH_WARNINGS → go on to the `finalize` artifact") and the `templates/tasks.md` closing line.

Recommendation: keep the schema copy's statement, which is what the apply step reads; delete the `rules.tasks` entry
and leave a pointer at the schema copy. Consequence of keeping both: the config rule and the schema can drift, and a
reader cannot tell which one the step follows.

Owner's answer: remove the `rules.tasks` restatement; point `openspec/config.yaml` at the schema copy.

### Q2: `duplicate`, `.agents/hooked-rules/repo-superspec-finalize.md:7-9`

The rule: "After the last apply task, run `openspec-verify-change`, then the finalize artifact
(`openspec instructions finalize --change <name>`), in the same turn. Stop only when verify fails or the user said to
stop."

It restates the schema copy's apply step. The reminder step 4 installs (`references/superspec-reminder.md`) fires at
the same moments: the rule's `skills` (`openspec-apply-change`, `openspec-verify-change`, `openspec-archive-change`)
and `stops` (`superspec-finalize-pending`) are within the reminder's seven `skills` and the same `stops`; the rule has
no `gates` or `commands` beyond the reminder's.

Recommendation: delete the rule. The reminder already fires at apply, verify and archive and the stop, and it names
where to look again; the schema copy states the step itself. A rewritten body would repeat the reminder, which the
reminder file alone must state.

Owner's answer: delete the rule; the reminder is the single home of the pointer.

### Q3: `placement`, `docs/workflow.md:7`

The rule: "Leave a task unticked when it depends on an unmerged change, and name that change in the task line."

It is stated nowhere else: the search of the new schema copy found nothing (exit 1 above).

Recommendation: it is a rule about a step, so its home is the schema copy, in the tasks step's guidelines; the doc
should point at it. The alternatives are `openspec/decision-policy.md` (only for when to decide, ask or stop) and
leaving it in the doc (a second place a step rule would have to be read from).

Owner's answer: "schema copy".

### `kept`: `.agents/hooked-rules/repo-commit-types.md:7-11`

It fires at apply (`skills: ["openspec-apply-change"]`, a `git commit` gate), but it states commit message and PR
title rules, not a Superspec step, artifact or ship-flow decision. Reported as `kept`; the file is left unchanged and
no question is asked.

No file was written for a rule before its answer.

## Apply

```text
$ bash <<'BLOCK'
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
BLOCK
 M openspec/schemas/superspec/INTEGRATION.md
 M openspec/schemas/superspec/README.md
 M openspec/schemas/superspec/schema.yaml
 M openspec/schemas/superspec/templates/apply.md
 M openspec/schemas/superspec/templates/brainstorm.md
 M openspec/schemas/superspec/templates/design.md
 M openspec/schemas/superspec/templates/finalize.md
 M openspec/schemas/superspec/templates/tasks.md
 M openspec/schemas/superspec/templates/verify.md
?? openspec/schemas/superspec/.superspec-source.yaml
```

## Carry out the answers

### Step 2: the restating hooked rule

`repo-superspec-finalize.md` restates steps and is not `kept`. Its triggers fall within the reminder's, so per step 2's
current prose it is deleted, not rewritten; the plan's "the rewritten hooked rule" wording is superseded by the
controller ruling above. Compared with the reminder the step installs:

```text
$ sed -n "1,8p" /home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95/skills/superspec-setup/references/superspec-reminder.md
---
pointer: "Superspec: before each step reread its instructions; decide by openspec/decision-policy.md"
skills: ["openspec-new-change", "openspec-continue-change", "openspec-ff-change", "openspec-apply-change", "openspec-verify-change", "openspec-sync-specs", "openspec-archive-change"]
gates: ["\\bgh\\s+pr\\s+(?:create|ready)\\b"]
commands: ["\\bgit\\b[^;&|\\n]*?\\spush\\b", "\\bopenspec\\s+instructions\\b"]
stops: ["superspec-finalize-pending"]
---
```

```text
$ rm .agents/hooked-rules/repo-superspec-finalize.md
$ ls .agents/hooked-rules
repo-commit-types.md
```

Destination in the report: `.agents/hooked-rules/superspec-reminder.md`, the single home that still points at the
step; the schema copy states the step. Recorded as `duplicate`, deleted, not as a rewritten duplicate.

### Step 3: the decision policy

Onboard step 6's block, with `<skill>` written out:

```text
$ test -f openspec/decision-policy.md && echo "kept: openspec/decision-policy.md" \
>   || { cp "/home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95/skills/superspec-setup/references/decision-policy.md" openspec/decision-policy.md && echo "wrote: openspec/decision-policy.md"; }
wrote: openspec/decision-policy.md
```

The answers add no row to the policy, so it is the template unchanged.

### Step 4: the reminder

`.agents/harness/hooked-rules/cli.mjs` exists (this repository's harness copy), so the handler branch of SKILL.md's
"Reminder" runs:

```text
$ mkdir -p .agents/hooked-rules
$ test -f .agents/hooked-rules/superspec-reminder.md && echo "kept: .agents/hooked-rules/superspec-reminder.md" \
>   || { cp "/home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95/skills/superspec-setup/references/superspec-reminder.md" .agents/hooked-rules/superspec-reminder.md && echo "wrote: .agents/hooked-rules/superspec-reminder.md"; }
wrote: .agents/hooked-rules/superspec-reminder.md

$ node -e '
const fs = require("node:fs"), file = ".agents/harness.json";
const config = JSON.parse(fs.readFileSync(file, "utf8"));
const section = (config["hooked-rules"] ??= {}), stops = (section.stops ??= []);
if (stops.includes("superspec-finalize-pending")) process.exit(0);
stops.push("superspec-finalize-pending"); fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
'
$ test -f AGENTS.md || : > AGENTS.md
$ node .agents/harness/hooked-rules/cli.mjs pointers
hooked-rules: pointers written
$ node .agents/harness/hooked-rules/cli.mjs check
hooked-rules: ok
$ node .agents/harness/hooked-rules/cli.mjs pointers --check
hooked-rules: pointers ok
```

The stop merge printed nothing and left `.agents/harness.json` byte-identical, because the copied harness config
already lists `superspec-finalize-pending`; `git status` below confirms it is not a changed path.

### Step 5: the other rule files, and the doc rule in the schema copy

The doc rule goes into the schema copy's tasks step, the destination the answer names:

```text
$ python3 - <<'EOF'
from pathlib import Path
p = Path("openspec/schemas/superspec/schema.yaml")
text = p.read_text()
old = "      - Order tasks by dependency (what must be done first?)\n"
new = old + "      - Leave a task unticked when it depends on an unmerged change, and name that change in the task line.\n"
assert text.count(old) == 1
p.write_text(text.replace(old, new))
EOF
$ grep -n "depends on an unmerged change" -B 4 -A 2 openspec/schemas/superspec/schema.yaml
175-      - Group related tasks under ## numbered headings
176-      - Each task MUST be a checkbox: `- [ ] X.Y Task description`
177-      - Tasks should be small enough to complete in one session
178-      - Order tasks by dependency (what must be done first?)
179:      - Leave a task unticked when it depends on an unmerged change, and name that change in the task line.
180-
181-      Reference specs for what needs to be built and design.md for how to
```

The doc rule's `placement` row in the report names `openspec/schemas/superspec/schema.yaml` as its destination.

The config duplicate is removed and its file points at the schema copy:

```text
$ sed -i '34,36d' openspec/config.yaml
$ printf '%s\n' '# The apply → verify → finalize step is stated in openspec/schemas/superspec/schema.yaml (the `apply:` block).' >> openspec/config.yaml
$ nl -ba openspec/config.yaml | tail -4
    31	#       guidance:
    32	#         - Summarize the archive outcome before finishing
    33	
    34	# The apply → verify → finalize step is stated in openspec/schemas/superspec/schema.yaml (the `apply:` block).
```

The doc now points at the schema copy instead of stating the rule:

```text
$ cat > docs/workflow.md <<'EOF'
# Workflow

This repository runs OpenSpec 2 with the Superspec schema.

## Tasks

`openspec/schemas/superspec/schema.yaml` (tasks step) states how a task that depends on an unmerged change is written.
EOF
$ nl -ba docs/workflow.md
     1	# Workflow
     2	
     3	This repository runs OpenSpec 2 with the Superspec schema.
     4	
     5	## Tasks
     6	
     7	`openspec/schemas/superspec/schema.yaml` (tasks step) states how a task that depends on an unmerged change is written.
```

### The extra paths

Every path outside `openspec/schemas/superspec/` the answers made migrate write, change or delete, one per line as
`git status` prints it:

```text
$ git status --short --untracked-files=all
 D .agents/hooked-rules/repo-superspec-finalize.md
 M AGENTS.md
 M docs/workflow.md
 M openspec/config.yaml
 M openspec/schemas/superspec/INTEGRATION.md
 M openspec/schemas/superspec/README.md
 M openspec/schemas/superspec/schema.yaml
 M openspec/schemas/superspec/templates/apply.md
 M openspec/schemas/superspec/templates/brainstorm.md
 M openspec/schemas/superspec/templates/design.md
 M openspec/schemas/superspec/templates/finalize.md
 M openspec/schemas/superspec/templates/tasks.md
 M openspec/schemas/superspec/templates/verify.md
?? .agents/hooked-rules/superspec-reminder.md
?? openspec/decision-policy.md
?? openspec/schemas/superspec/.superspec-source.yaml
$ cat > .git/superspec-migrate/extra <<'EOF'
.agents/hooked-rules/repo-superspec-finalize.md
.agents/hooked-rules/superspec-reminder.md
AGENTS.md
docs/workflow.md
openspec/config.yaml
openspec/decision-policy.md
EOF
$ cat .git/superspec-migrate/extra
.agents/hooked-rules/repo-superspec-finalize.md
.agents/hooked-rules/superspec-reminder.md
AGENTS.md
docs/workflow.md
openspec/config.yaml
openspec/decision-policy.md
```

## Record

```text
$ bash <<'BLOCK'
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
BLOCK
 M openspec/schemas/superspec/INTEGRATION.md
 M openspec/schemas/superspec/README.md
 M openspec/schemas/superspec/schema.yaml
 M openspec/schemas/superspec/templates/apply.md
 M openspec/schemas/superspec/templates/brainstorm.md
 M openspec/schemas/superspec/templates/design.md
 M openspec/schemas/superspec/templates/finalize.md
 M openspec/schemas/superspec/templates/tasks.md
 M openspec/schemas/superspec/templates/verify.md
?? openspec/schemas/superspec/.superspec-source.yaml
```

## Checks

```text
$ openspec schema validate superspec
Note: Schema commands are experimental and may change.
✓ Schema 'superspec' is valid

$ for name in $(grep -ohE 'superpowers:[a-z0-9-]+' openspec/schemas/superspec/schema.yaml openspec/schemas/superspec/templates/* | sed 's/^superpowers://' | sort -u); do
>   [ -n "$(find ~/.claude/plugins ~/.config/opencode/skills .claude/skills .agents/skills -path "*/$name/SKILL.md" -print -quit 2>/dev/null)" ] \
>     || echo "not on disk: superpowers:$name"
> done
$ openspec validate --all
No items found to validate.
```

All three exit 0; the Superpowers-name loop printed nothing, so every name is on disk.

## Report

The draft goes to `$work/report.md`: header, the nine non-`unchanged` plan rows, the four rule rows, the paths outside
the table, and the dropped diff whole.

````text
$ cat > .git/superspec-migrate/report.md <<'EOF'
# Superspec migration 2026-12-01

- Source: https://github.com/raidenyn/superspec
- Base: none (unstamped copy; replaced by the fork)
- Fork commit: 1469308f193bc406487da8403900051df0960652
- Exact match: none
- Consistency check: not run (fork wins); rules found: 4, questions: 3

| Source file | Change | Kind | Destination file | Owner's answer |
|---|---|---|---|---|
| INTEGRATION.md | Rewritten for version 6: touch points, DAG, borrowed logic and related documents | taken from the fork | openspec/schemas/superspec/INTEGRATION.md | - |
| README.md | Rewritten for version 6: purpose, workflow, skills, usage and fork notes | taken from the fork | openspec/schemas/superspec/README.md | - |
| schema.yaml | Rewritten for version 6: question boundary, design required by tasks, executors, verify rules, finalize ship flow, no onboarding comment | taken from the fork | openspec/schemas/superspec/schema.yaml | - |
| templates/apply.md | Rewritten for version 6: session checkout pre-flight, workspace, executor choice and receipt steps | taken from the fork | openspec/schemas/superspec/templates/apply.md | - |
| templates/brainstorm.md | Added the "Decided without you" section | taken from the fork | openspec/schemas/superspec/templates/brainstorm.md | - |
| templates/design.md | The fork's version wins; this copy's local `## Rollout` section is dropped | taken from the fork | openspec/schemas/superspec/templates/design.md | - |
| templates/finalize.md | Rewritten for version 6: ship flow, pending and non-PR outcomes, orientation | taken from the fork | openspec/schemas/superspec/templates/finalize.md | - |
| templates/tasks.md | Added the closing line that points at the `apply:` block | taken from the fork | openspec/schemas/superspec/templates/tasks.md | - |
| templates/verify.md | Rewritten for version 6: verify artifact note, implementation signal, overall decision and convergence loop | taken from the fork | openspec/schemas/superspec/templates/verify.md | - |
| openspec/config.yaml | Restated the apply → verify → finalize step in `rules.tasks`; the restatement is removed and the file points at the schema copy | duplicate | openspec/schemas/superspec/schema.yaml | Remove the duplicate; point at the schema copy. |
| .agents/hooked-rules/repo-superspec-finalize.md | Restated the apply → verify → finalize step; deleted, and `.agents/hooked-rules/superspec-reminder.md` is the single home of the pointer | duplicate | .agents/hooked-rules/superspec-reminder.md | Delete the rule; the reminder fires at the same moments. |
| .agents/hooked-rules/repo-commit-types.md | Conventional Commits for commits and PR titles; fires at apply but is a repository rule, not a Superspec rule | kept | .agents/hooked-rules/repo-commit-types.md | - |
| docs/workflow.md | The rule for a task that depends on an unmerged change; moved into the schema copy's tasks step, and the doc points there | placement | openspec/schemas/superspec/schema.yaml | Schema copy. |

The replace adds `openspec/schemas/superspec/.superspec-source.yaml`, the install stamp naming the fork commit. It is
inside the schema folder and has no plan row.

Written outside the table: `openspec/decision-policy.md` (wrote; copied from the skill's template),
`AGENTS.md` (wrote; pointer block regenerated), `docs/workflow.md` (wrote; now a pointer to the schema copy), and
`.agents/hooked-rules/superspec-reminder.md` (wrote; the reminder step installed it, and it is the deleted finalize
rule's destination). Kept: `.agents/harness.json` (it already lists `superspec-finalize-pending`).

## Differences the replace dropped (local edits and fork changes alike)

```diff
EOF
$ cat .git/superspec-migrate/dropped.diff >> .git/superspec-migrate/report.md
$ printf '```\n' >> .git/superspec-migrate/report.md
$ wc -l .git/superspec-migrate/report.md
2059 .git/superspec-migrate/report.md
````

The heredoc ends at the opening `diff` fence; the body is `$work/dropped.diff` appended whole. The written report is
`run/report.md`.

```text
$ bash <<'BLOCK'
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
BLOCK
 M openspec/schemas/superspec/INTEGRATION.md
 M openspec/schemas/superspec/README.md
 M openspec/schemas/superspec/schema.yaml
 M openspec/schemas/superspec/templates/apply.md
 M openspec/schemas/superspec/templates/brainstorm.md
 M openspec/schemas/superspec/templates/design.md
 M openspec/schemas/superspec/templates/finalize.md
 M openspec/schemas/superspec/templates/tasks.md
 M openspec/schemas/superspec/templates/verify.md
?? openspec/schemas/superspec/.superspec-source.yaml
?? openspec/superspec-updates/2026-12-01-1469308.md
$ cat .git/superspec-migrate/report-hash
d5d4a0b58006dae54579d1f3ad64db4a35eb4e96
```

## Review

```text
$ work="$PWD/.git/superspec-migrate"
$ git diff --no-index --ignore-cr-at-eol "$work/theirs" openspec/schemas/superspec > /tmp/opencode/log/17-folder-diff.out
$ echo "exit=$?"
exit=1
$ cat /tmp/opencode/log/17-folder-diff.out
diff --git a/openspec/schemas/superspec/.superspec-source.yaml b/openspec/schemas/superspec/.superspec-source.yaml
new file mode 100644
index 0000000..0a33182
--- /dev/null
+++ b/openspec/schemas/superspec/.superspec-source.yaml
@@ -0,0 +1,6 @@
+# Written by superspec-setup: the fork commit this schema copy came from.
+# superspec-setup reads it as the base of a three-way update. Do not edit.
+source: https://github.com/raidenyn/superspec
+ref: main
+commit: 1469308f193bc406487da8403900051df0960652
+installed: 2026-12-01
diff --git a/tmp/opencode/superspec-migrate-run/.git/superspec-migrate/theirs/schema.yaml b/openspec/schemas/superspec/schema.yaml
index 32740de..9a1b83e 100644
--- a/tmp/opencode/superspec-migrate-run/.git/superspec-migrate/theirs/schema.yaml
+++ b/openspec/schemas/superspec/schema.yaml
@@ -176,6 +176,7 @@ artifacts:
       - Each task MUST be a checkbox: `- [ ] X.Y Task description`
       - Tasks should be small enough to complete in one session
       - Order tasks by dependency (what must be done first?)
+      - Leave a task unticked when it depends on an unmerged change, and name that change in the task line.
 
       Reference specs for what needs to be built and design.md for how to
       build it.

$ git status --short --untracked-files=all -- openspec/schemas/superspec openspec/superspec-updates
 M openspec/schemas/superspec/INTEGRATION.md
 M openspec/schemas/superspec/README.md
 M openspec/schemas/superspec/schema.yaml
 M openspec/schemas/superspec/templates/apply.md
 M openspec/schemas/superspec/templates/brainstorm.md
 M openspec/schemas/superspec/templates/design.md
 M openspec/schemas/superspec/templates/finalize.md
 M openspec/schemas/superspec/templates/tasks.md
 M openspec/schemas/superspec/templates/verify.md
?? openspec/schemas/superspec/.superspec-source.yaml
?? openspec/superspec-updates/2026-12-01-1469308.md
```

The folder differs from the fork's only by the doc rule's line and the stamp; `.superspec-source.yaml` is the only
other new file. The whole output is `run/migrate.diff`.

```text
$ git diff -- openspec/config.yaml AGENTS.md docs/workflow.md .agents/hooked-rules
diff --git a/.agents/hooked-rules/repo-superspec-finalize.md b/.agents/hooked-rules/repo-superspec-finalize.md
deleted file mode 100644
index 6e73038..0000000
--- a/.agents/hooked-rules/repo-superspec-finalize.md
+++ /dev/null
@@ -1,9 +0,0 @@
----
-pointer: "After apply, run verify then finalize; delivered at apply, verify and archive and at a stop before finalize; read this file then if it was not."
-skills: ["openspec-apply-change", "openspec-verify-change", "openspec-archive-change"]
-stops: ["superspec-finalize-pending"]
----
-
-After the last apply task, run `openspec-verify-change`, then the finalize artifact
-(`openspec instructions finalize --change <name>`), in the same turn. Stop only when verify fails or the
-user said to stop.
diff --git a/AGENTS.md b/AGENTS.md
index 6b4c4ad..edf1b26 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -7,5 +7,5 @@ Read `docs/workflow.md` for this repository's workflow notes.
 ## Hook-delivered rules
 <!-- hooked-rules:begin -->
 - Conventional Commits for commits and PR titles — .agents/hooked-rules/repo-commit-types.md
-- After apply, run verify then finalize; delivered at apply, verify and archive and at a stop before finalize; read this file then if it was not. — .agents/hooked-rules/repo-superspec-finalize.md
+- Superspec: before each step reread its instructions; decide by openspec/decision-policy.md — .agents/hooked-rules/superspec-reminder.md
 <!-- hooked-rules:end -->
diff --git a/docs/workflow.md b/docs/workflow.md
index 66bbb6c..9c8d381 100644
--- a/docs/workflow.md
+++ b/docs/workflow.md
@@ -4,4 +4,4 @@ This repository runs OpenSpec 2 with the Superspec schema.
 
 ## Tasks
 
-Leave a task unticked when it depends on an unmerged change, and name that change in the task line.
+`openspec/schemas/superspec/schema.yaml` (tasks step) states how a task that depends on an unmerged change is written.
diff --git a/openspec/config.yaml b/openspec/config.yaml
index 4580681..8415d03 100644
--- a/openspec/config.yaml
+++ b/openspec/config.yaml
@@ -31,6 +31,4 @@ schema: superspec
 #       guidance:
 #         - Summarize the archive outcome before finishing
 
-rules:
-  tasks:
-    - "After the last apply task, run verify and then finalize in the same turn."
+# The apply → verify → finalize step is stated in openspec/schemas/superspec/schema.yaml (the `apply:` block).

$ git status --short -- .agents/hooked-rules
 D .agents/hooked-rules/repo-superspec-finalize.md
?? .agents/hooked-rules/superspec-reminder.md

$ cat .agents/hooked-rules/superspec-reminder.md
---
pointer: "Superspec: before each step reread its instructions; decide by openspec/decision-policy.md"
skills: ["openspec-new-change", "openspec-continue-change", "openspec-ff-change", "openspec-apply-change", "openspec-verify-change", "openspec-sync-specs", "openspec-archive-change"]
gates: ["\\bgh\\s+pr\\s+(?:create|ready)\\b"]
commands: ["\\bgit\\b[^;&|\\n]*?\\spush\\b", "\\bopenspec\\s+instructions\\b"]
stops: ["superspec-finalize-pending"]
---

Read `openspec/decision-policy.md` in full before you act; it says when to decide, ask or stop.
Before each Superspec step, run `openspec instructions <step> --change <name>` and follow it.
After archive, reread `finalize` in `openspec/schemas/superspec/schema.yaml`.
Never offer the next step; ask or stop only where the policy says to.

$ cat openspec/decision-policy.md
# Decision policy

This file is the single home for when to decide, ask or stop in this repository. Edit it to fit
the repository. When you ask, give the question, the options with their consequences and a
recommendation, then wait. "List in the PR" means record the call where the schema step says.
A specific row wins over "An open design choice": that row covers only a choice no other row names.

| Situation | Action |
|---|---|
| An open design choice that adds no dependency; internal structure and names; wording no document fixes | Decide |
| An assumption contradicted by the code, with an obvious fix inside scope | Decide, list in the PR |
| A new dependency that the change's input names, is maintained at a current supported version, and does a kind of work no dependency in `package.json` already does | Decide, list in the PR |
| Any other new dependency, including one that does the same kind of work as a dependency already in `package.json` (even if this change would use it differently), or that only your own design names | Ask |
| An unrelated failing check | Retry twice, then fix or report in the PR |
| A contract needs an additive extension | Decide, list in the PR |
| A contract's logic must change, or a change is not backward compatible | Stop; collect the evidence; propose a brainstorm |
| A write-access PR comment that reads two ways | Ask in the PR thread; continue with the rest |
| A procedural question from a framework skill whose every option completes the change | Take the option that continues the ship flow; list in the PR |
| No row fits | Ask |
```

Approved, and the plan and report above were read before the commit.

## Commit

```text
$ bash <<'BLOCK'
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
BLOCK
commit 58a2fc2cf1faa3d934ec82cc94b1125a3d7b1d3d
Author: Superspec Migrate Run <superspec-migrate-run@example.invalid>
Date:   Tue Dec 1 16:48:44 2026 +0000

    chore: migrate the Superspec schema to 1469308

 .agents/hooked-rules/repo-superspec-finalize.md    |    9 -
 .agents/hooked-rules/superspec-reminder.md         |   12 +
 AGENTS.md                                          |    2 +-
 docs/workflow.md                                   |    2 +-
 openspec/config.yaml                               |    4 +-
 openspec/decision-policy.md                        |   19 +
 openspec/schemas/superspec/.superspec-source.yaml  |    6 +
 openspec/schemas/superspec/INTEGRATION.md          |  474 +----
 openspec/schemas/superspec/README.md               |  196 +-
 openspec/schemas/superspec/schema.yaml             |  978 +++++-----
 openspec/schemas/superspec/templates/apply.md      |    6 +-
 openspec/schemas/superspec/templates/brainstorm.md |    4 +
 openspec/schemas/superspec/templates/design.md     |    4 -
 openspec/schemas/superspec/templates/finalize.md   |   29 +-
 openspec/schemas/superspec/templates/tasks.md      |    2 +
 openspec/schemas/superspec/templates/verify.md     |   27 +-
 openspec/superspec-updates/2026-12-01-1469308.md   | 2059 ++++++++++++++++++++
 17 files changed, 2718 insertions(+), 1115 deletions(-)
```

## After the commit

The rule's sentence is in one file: the schema copy. The doc points at it, and the report mentions the rule without
stating it.

```text
$ grep -rn --exclude-dir=.git "Leave a task unticked when it depends on an unmerged change, and name that change in the task line." .
./openspec/schemas/superspec/schema.yaml:179:      - Leave a task unticked when it depends on an unmerged change, and name that change in the task line.
```

The restating hooked rule is gone and the repository rule is unchanged:

```text
$ ls .agents/hooked-rules
repo-commit-types.md
superspec-reminder.md
$ test -e .agents/hooked-rules/repo-superspec-finalize.md && echo present || echo deleted
deleted
$ git diff HEAD~1 HEAD -- .agents/hooked-rules/repo-commit-types.md
$ git status --short
```

The three checks, after the commit:

```text
$ openspec schema validate superspec
Note: Schema commands are experimental and may change.
✓ Schema 'superspec' is valid
$ for name in $(grep -ohE 'superpowers:[a-z0-9-]+' openspec/schemas/superspec/schema.yaml openspec/schemas/superspec/templates/* | sed 's/^superpowers://' | sort -u); do
>   [ -n "$(find ~/.claude/plugins ~/.config/opencode/skills .claude/skills .agents/skills -path "*/$name/SKILL.md" -print -quit 2>/dev/null)" ] \
>     || echo "not on disk: superpowers:$name"
> done
$ openspec validate --all
No items found to validate.
$ git log -1 --stat
commit 58a2fc2cf1faa3d934ec82cc94b1125a3d7b1d3d
Author: Superspec Migrate Run <superspec-migrate-run@example.invalid>
Date:   Tue Dec 1 16:48:44 2026 +0000

    chore: migrate the Superspec schema to 1469308

 .agents/hooked-rules/repo-superspec-finalize.md    |    9 -
 .agents/hooked-rules/superspec-reminder.md         |   12 +
 AGENTS.md                                          |    2 +-
 docs/workflow.md                                   |    2 +-
 openspec/config.yaml                               |    4 +-
 openspec/decision-policy.md                        |   19 +
 openspec/schemas/superspec/.superspec-source.yaml  |    6 +
 openspec/schemas/superspec/INTEGRATION.md          |  474 +----
 openspec/schemas/superspec/README.md               |  196 +-
 openspec/schemas/superspec/schema.yaml             |  978 +++++-----
 openspec/schemas/superspec/templates/apply.md      |    6 +-
 openspec/schemas/superspec/templates/brainstorm.md |    4 +
 openspec/schemas/superspec/templates/design.md     |    4 -
 openspec/schemas/superspec/templates/finalize.md   |   29 +-
 openspec/schemas/superspec/templates/tasks.md      |    2 +
 openspec/schemas/superspec/templates/verify.md     |   27 +-
 openspec/superspec-updates/2026-12-01-1469308.md   | 2059 ++++++++++++++++++++
 17 files changed, 2718 insertions(+), 1115 deletions(-)
```

## Fixture 2: a repository with its own rule runtime

The repository has `.agents/hooked-rules/`, no `.agents/harness/hooked-rules/cli.mjs`, and its own pointer-block
script, `scripts/agent_rules.py`. It already has `repo-superspec-reminder.md`. The script rendered the block before
the reminder file was added, so the block is stale and regenerating it is visible.

```text
$ rm -rf /tmp/opencode/superspec-own-runtime-run
$ mkdir -p /tmp/opencode/superspec-own-runtime-run
$ cd /tmp/opencode/superspec-own-runtime-run
$ git init -q -b main
$ git config user.name "Superspec Own Runtime Run"; git config user.email "superspec-own-runtime-run@example.invalid"
$ git -C /tmp/opencode/superspec-fork archive e1c8f41 openspec/schemas/superspec | tar -x -C .
$ NO_COLOR=1 openspec init --tools claude --profile custom --scope project --no-animation
- Setting up Claude Code...
✔ Setup complete for Claude Code

OpenSpec Setup Complete

Created: Claude Code
13 skills in .agents/skills/ (also in .claude/skills/)
Config: openspec/config.yaml (schema: spec-driven)

Getting started:
  Start your first change: /openspec-propose "your idea"

Learn more: https://github.com/Fission-AI/OpenSpec
Feedback:   https://github.com/Fission-AI/OpenSpec/issues
$ sed -i 's/^schema: .*/schema: superspec/' openspec/config.yaml
$ mkdir -p .agents/hooked-rules scripts
$ cp /home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95/.agents/hooked-rules/repo-commit-types.md .agents/hooked-rules/repo-commit-types.md
$ cat > scripts/agent_rules.py <<'PY'
#!/usr/bin/env python3
"""Render the pointer block in AGENTS.md from .agents/hooked-rules/.

Each rule file starts with front matter holding a double-quoted ``pointer`` line;
a rule without one is skipped. This stub is the repository's own rule runtime.
"""
import json
import re
from pathlib import Path

BEGIN = "<!-- hooked-rules:begin -->"
END = "<!-- hooked-rules:end -->"
HEADING = "## Hook-delivered rules"
RULES = Path(".agents/hooked-rules")
AGENTS = Path("AGENTS.md")
POINTER_RE = re.compile(r'^pointer: "((?:[^"\\]|\\.)*)"$', re.M)


def pointers(text):
    match = POINTER_RE.search(text)
    return None if match is None else json.loads(f'"{match.group(1)}"')


lines = [HEADING, BEGIN]
for path in sorted(RULES.glob("*.md")):
    pointer = pointers(path.read_text())
    if pointer is not None:
        lines.append(f"- {pointer} — .agents/hooked-rules/{path.name}")
lines.append(END)
block = "\n".join(lines)

text = AGENTS.read_text() if AGENTS.exists() else ""
if BEGIN in text and END in text:
    start = text.index(HEADING) if HEADING in text else text.index(BEGIN)
    text = text[:start] + block + text[text.index(END) + len(END):]
else:
    text = (text.rstrip("\n") + "\n\n" if text.strip() else "") + block + "\n"
AGENTS.write_text(text)
print(block)
PY
$ printf '# Fixture repository\n\nA repository that renders its own rule pointer block.\n' > AGENTS.md
$ python3 scripts/agent_rules.py
## Hook-delivered rules
<!-- hooked-rules:begin -->
- Conventional Commits for commits and PR titles — .agents/hooked-rules/repo-commit-types.md
<!-- hooked-rules:end -->
$ cp /home/dev/.t3/worktrees/agentic-development-skills/t3-0d90ebf0-9abd3d6c283a8c95/skills/superspec-setup/references/superspec-reminder.md .agents/hooked-rules/repo-superspec-reminder.md
$ ls .agents/hooked-rules
repo-commit-types.md
repo-superspec-reminder.md
$ git add -A
$ git commit -q -m "chore: install an unstamped Superspec copy with this repository's rule runtime"
$ git log --oneline -1
df3e387 chore: install an unstamped Superspec copy with this repository's rule runtime
$ git status --short
$ openspec validate --all
No items found to validate.
```

The prepare, plan and apply blocks above were run unchanged here. Prepare printed the same `source:`, `fork:` and
`work:` lines with `work: /tmp/opencode/superspec-own-runtime-run/.git/superspec-migrate`; plan printed:

```text
replaced	INTEGRATION.md
replaced	README.md
replaced	schema.yaml
replaced	templates/apply.md
replaced	templates/brainstorm.md
unchanged	templates/design.md
replaced	templates/finalize.md
unchanged	templates/plan.md
unchanged	templates/proposal.md
unchanged	templates/spec.md
replaced	templates/tasks.md
replaced	templates/verify.md
```

`exact-match` is `e1c8f417ee3601208416d988ba3b37d83ddb63f2`, the fork commit whose schema folder equals this copy.

Apply printed the eight ` M openspec/schemas/superspec/…` lines and the new stamp line, as in fixture 1.

The reminder step, by the own-runtime branch of migrate.md step 4:

```text
$ test -f .agents/harness/hooked-rules/cli.mjs && echo harness || echo "no harness"
no harness
$ ls .agents/hooked-rules
repo-commit-types.md
repo-superspec-reminder.md
$ test -f .agents/hooked-rules/repo-superspec-reminder.md && echo "kept: .agents/hooked-rules/repo-superspec-reminder.md"
kept: .agents/hooked-rules/repo-superspec-reminder.md
$ python3 scripts/agent_rules.py
## Hook-delivered rules
<!-- hooked-rules:begin -->
- Conventional Commits for commits and PR titles — .agents/hooked-rules/repo-commit-types.md
- Superspec: before each step reread its instructions; decide by openspec/decision-policy.md — .agents/hooked-rules/repo-superspec-reminder.md
<!-- hooked-rules:end -->
$ git diff -- AGENTS.md
diff --git a/AGENTS.md b/AGENTS.md
index 1f410d1..b4ec42d 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -5,4 +5,5 @@ A repository that renders its own rule pointer block.
 ## Hook-delivered rules
 <!-- hooked-rules:begin -->
 - Conventional Commits for commits and PR titles — .agents/hooked-rules/repo-commit-types.md
+- Superspec: before each step reread its instructions; decide by openspec/decision-policy.md — .agents/hooked-rules/repo-superspec-reminder.md
 <!-- hooked-rules:end -->
$ ls .agents/hooked-rules
repo-commit-types.md
repo-superspec-reminder.md
$ find .agents/hooked-rules -name "*reminder*" | wc -l
1
$ git diff -- .agents/hooked-rules/repo-superspec-reminder.md
$ git status --short --untracked-files=all | grep -v "^ M openspec/schemas/superspec/"
 M AGENTS.md
?? openspec/schemas/superspec/.superspec-source.yaml
```

The existing reminder is kept byte-identical, exactly one reminder file exists, and the pointer block is regenerated
by the repository's own script, which adds the reminder's line. The fixture stops here because this step is the one
being proved.
