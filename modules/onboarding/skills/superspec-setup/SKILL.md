---
name: superspec-setup
description: "Use when setting up or updating spec-driven development in a repository with OpenSpec and the Superspec schema: onboarding a repository that has no openspec/ directory or no Superspec schema, installing v6 from the raidenyn/superspec fork with its decision policy and reminder, updating a stamped Superspec copy from the fork, migrating an unstamped, older or hand-edited Superspec copy onto the fork, or when asked how to install, enable, update or migrate superspec or openspec in a repo."
license: MIT
---

# Superspec setup

Superspec is the OpenSpec schema maintained in `raidenyn/superspec`, at version 6. This skill onboards a repository
to it: initialize OpenSpec, install the schema with an install stamp, write the decision policy and reminder, check
the result, then commit. It also updates a stamped copy from the fork and migrates an unstamped one onto the fork. It
replaces the read-only `superspec-init` and the old setup skill in `~/.config/`.

## When to use

- A repository has OpenSpec, or needs it, and no `openspec/schemas/superspec/`.
- A repository has the schema but is missing the decision policy or the reminder; onboard can run again and keeps
  every file that already exists.
- A repository has a stamped schema copy and wants the fork's later changes; see [update](references/update.md).
- A repository has an unstamped, older or hand-edited schema copy and wants the fork's; see
  [migrate](references/migrate.md).
- Someone asks how to install, enable, update or migrate Superspec or OpenSpec in a repository.

## Modes

**Onboard.** The steps below. It installs a schema that is absent and fills in what is missing.

**Update.** For a stamped copy: follow [references/update.md](references/update.md).

**Migrate.** For a copy without a stamp: follow [references/migrate.md](references/migrate.md). It shows the plan and
what the replace drops, then replaces the copy with the fork's; never copy over an existing schema except through
migrate's plan and the owner's approval.

## Before you start

The schema is instruction: once installed, every OpenSpec step skill reads it and the agent follows it, more than this
file steers. Treat the schema and the policy as code you are about to run — read their diff before you commit — and
install only what you would trust a teammate to follow. Onboard writes files in the repository; it changes no
machine-wide config and runs no upstream setup script. The one exception: when the user asks for the machine-wide
scope, `openspec init --scope global` writes its skills into machine-wide folders.

## Onboard

Run every command from the repository root; a `cd` in one shell call does not reach the next. `<skill>` is the skill's
base directory, the path the host shows when it loads. If a **Stop if** holds, stop with its message and leave the work uncommitted.

### Step 1: Preflight

```bash
for c in openspec git; do command -v "$c" >/dev/null || exit 1; done
root="$(git rev-parse --show-toplevel)" && cd "$root" || exit 1
openspec --version
config="$(openspec config list)"
for wf in new continue ff apply verify sync archive; do
  printf '%s\n' "$config" | grep -qE "^[[:space:]]*- ${wf}$" || echo "missing: ${wf}"
done
baseline="$(git rev-parse --git-dir)/superspec-setup-baseline"
git -c core.quotePath=false status --short --untracked-files=all | tee "$baseline"
git status --porcelain=v1 -z --untracked-files=all --no-renames > "$baseline.z"
```

The `tee` saves the baseline inside `.git` and the `.z` copy is its NUL path list; steps 5 and 8 read them later, and
neither is committed. If the version is 2.x below 2.3.0, say that 2.3.0 or newer is recommended (2.3.0 tested; the
[lifecycle action](#lifecycle-action) needs it) and go on. If a workflow is missing,
stop before `openspec init` (it would leave that workflow's skill out) and show, without running, the commands it
prints: the current list plus missing names, since `set workflows` replaces the whole list and the fork README's
eight are the minimum. `set profile custom` appears only when the profile is not `custom`; onboard never changes it:

```bash
list="$(openspec config list | sed -n 's/^[[:space:]]*- //p')"
list="$(printf '%s\n' "$list" explore new continue apply ff verify sync archive | awk 'NF && !seen[$0]++')"
openspec config list | grep -qE '^profile: custom$' || echo "openspec config set profile custom"
echo "openspec config set workflows '[$(printf '%s\n' "$list" | sed 's/^/"/;s/$/"/' | paste -sd, -)]'"
```

**Stop if** `openspec` or `git` is missing, you are not inside a git repository, the OpenSpec major version is not 2, or a listed workflow is missing; write nothing before this step passes.

### Step 2: OpenSpec init

```bash
openspec init --tools claude,opencode --profile custom --scope project --no-animation
```

`claude,opencode` is the default; use the user's list instead (`openspec init --help`). `--scope project`, the default
and recommendation, writes the skills into the repository; a rerun is clean. When the user asks for machine-wide skills,
run the command with `--scope global` instead. Report where the skills landed; skills in a machine-wide folder such as
`~/.agents/skills/` or `~/.claude/skills/` are not a stop.

**Stop if** the command exits non-zero or asks something `--no-animation` cannot answer. Show the output.

### Step 3: Schema

```bash
if [ -d openspec/schemas/superspec ]; then
  stamp=openspec/schemas/superspec/.superspec-source.yaml
  [ -f "$stamp" ] && sed -n 's/^commit: //p' "$stamp" || echo "no stamp"
else
  tmp="$(mktemp -d)" || exit 1
  git clone --depth 1 https://github.com/raidenyn/superspec.git "$tmp/src" || { rm -rf "$tmp"; exit 1; }
  commit="$(git -C "$tmp/src" rev-parse HEAD)"
  printf '%s' "$commit" | grep -qE '^[0-9a-f]{40}$' || { rm -rf "$tmp"; exit 1; }
  mkdir -p openspec/schemas || { rm -rf "$tmp"; exit 1; }
  cp -R "$tmp/src/openspec/schemas/superspec" openspec/schemas/ || { rm -rf "$tmp"; exit 1; }
  cat > openspec/schemas/superspec/.superspec-source.yaml <<EOF || { rm -rf "$tmp"; exit 1; }
# Written by superspec-setup: the fork commit this schema copy came from.
# superspec-setup reads it as the base of a three-way update. Do not edit.
source: https://github.com/raidenyn/superspec
ref: main
commit: $commit
installed: $(date +%F)
EOF
  rm -rf "$tmp"
fi
```

Run the fresh-install branch as one shell call: `commit`, `tmp` and the stamp must not cross calls. An existing schema is kept byte-identical and reported (`commit:` or `no stamp`): a stamped copy is brought up to date by [update](references/update.md); an unstamped one goes to [migrate](references/migrate.md).
`mkdir -p openspec/schemas` is required (`openspec init` does not create it), or `cp -R` spills into that folder.

**Stop if** the clone fails, `$commit` is not a 40-character hex SHA, `$tmp/src/openspec/schemas/superspec` is
missing, or the copy fails.

### Step 4: Config

```bash
if test -f openspec/config.yaml; then
  if grep -q '^schema:' openspec/config.yaml; then
    sed 's/^schema:.*/schema: superspec/' openspec/config.yaml > openspec/config.yaml.new || exit 1
  else
    { printf 'schema: superspec\n'; cat openspec/config.yaml; } > openspec/config.yaml.new || exit 1
  fi
  mv openspec/config.yaml.new openspec/config.yaml
else
  echo "error: openspec/config.yaml is missing" >&2; exit 1
fi
```

This replaces an existing `schema:` line or adds one at the top; a failed `sed` never falls through to a second prepend. Keep every other key and comment.

Then run [Lifecycle action](#lifecycle-action), ignoring its `dirty:` line.

**Stop if** `openspec/config.yaml` is missing after step 2, the edit fails, or the lifecycle section says to stop.
Show the file.

### Step 5: Checks

```bash
openspec schema validate superspec
for name in $(grep -rohE 'superpowers:[a-z0-9-]+' openspec/schemas/superspec | sed 's/^superpowers://' | sort -u); do
  [ -n "$(find ~/.claude/plugins ~/.claude/skills ~/.agents/skills ~/.config/opencode/skills .claude/skills .agents/skills -path "*/$name/SKILL.md" -print -quit 2>/dev/null)" ] \
    || echo "not on disk: superpowers:$name"
done
```

At the time of writing, the fork names seven Superpowers skills. A name passes if it is in your available skill list, or the loop finds its `SKILL.md` in the Claude Code plugin cache, the OpenCode skill folder, or a project or machine-wide skill folder.
The checks cover the schema the repository ends up with, kept or newly installed.

**Stop if** the validator exits non-zero (show its output), or a name is in neither proof. Stop before step 6 and the
reminder, name each failure, and list the files onboard wrote: current `git status` entries not in
`$(git rev-parse --git-dir)/superspec-setup-baseline`, marking a file that was already modified and changed again as
"changed, was already modified". Leave it all uncommitted.

### Step 6: Decision policy

```bash
test -f openspec/decision-policy.md && echo "kept: openspec/decision-policy.md" \
  || { cp "<skill>/references/decision-policy.md" openspec/decision-policy.md && echo "wrote: openspec/decision-policy.md"; }
```

An existing policy file is kept and reported (the block prints `kept:` or `wrote:`).

**Stop if** the template is missing or unreadable, or the copy fails.

### Step 7: Reminder

Follow [Reminder](#reminder).

**Stop if** a harness command exits non-zero or `AGENTS.md` cannot be written; see the conditions there.

### Step 8: Finish

```bash
openspec schemas
openspec validate --all
git status --short --untracked-files=all
git diff --stat
```

`openspec schemas` must list `superspec`; on a fresh repository, `validate --all` with no changes yet is fine. Show
the status and the diff stat, then read the schema and the policy diff yourself (new files: open them). The entries
new since the step 1 baseline are what onboard wrote (`openspec/`, the skill folders step 2 wrote, the reminder
files, and, when step 7 installed `superspec-guards`, `.agents/harness/superspec-guards/` and
`.agents/harness/lock.json`). The script stages those and commits only them with the pathspec form `git commit -- <paths>`, so work the
user had already staged stays out; an entry in both lists is printed under `left out`, as "changed, was already
modified" when it is still modified. Pre-existing changes are not a stop, and no new paths means "nothing to commit":

```bash
baseline="$(git rev-parse --git-dir)/superspec-setup-baseline"
node -e '
const { execFileSync: run } = require("node:child_process"), { readFileSync } = require("node:fs");
const entries = (text) => text.split("\0").filter(Boolean).map((entry) => [entry.slice(3), entry.slice(0, 2)]);
const before = new Set(entries(readFileSync(process.argv[1], "utf8")).map(([path]) => path));
const now = entries(run("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"], { encoding: "utf8" }));
const added = now.map(([path]) => path).filter((path) => !before.has(path));
const left = now.filter(([path]) => before.has(path));
if (left.length > 0) console.log(`left out (already changed before onboard):\n${left.map(([path, state]) => `  ${path}${state.includes("M") ? " (changed, was already modified)" : ""}`).join("\n")}`);
if (added.length === 0) { console.log("nothing new; nothing to commit"); process.exit(0); }
run("git", ["add", "--", ...added], { stdio: "inherit" });
run("git", ["commit", "-m", "feat: add the Superspec schema", "--", ...added], { stdio: "inherit" });
' "$baseline.z"
```

**Stop if** `openspec schemas` does not list `superspec`, `openspec validate --all` fails, the commit fails, or you have not shown the status and read the schema and policy diff.

## Lifecycle action

The action tells the OpenSpec skills what to do after the last task: follow the schema copy's
`entrypoints/apply-completed.md`. It lives in `openspec/config.yaml`. Onboard runs this section in step 4 and ignores
`dirty:`, because step 8 and its baseline already decide what is committed.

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
bom="$(printf '\357\273\277')"
if grep -Eq "^($bom)?[\"']?lifecycle[\"']?[[:blank:]]*:" "$config"; then
  grep -q '^ *superspec-apply-completed:' "$config" \
    && grep -q '^ *- on: change\.apply\.completed[[:space:]]*$' "$config" \
    && grep -q '^ *action: superspec-apply-completed[[:space:]]*$' "$config" \
    && { echo "kept: $config"; exit 0; }
  echo "merge: $config"; exit 0
fi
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

The block prints what it did:

- `skipped:` the schema copy is older and has no entry point. Nothing is written; say why.
- `dirty:` the config had uncommitted changes before this run. It does not stop.
- `kept:` the action is registered already. `wrote:` the block was appended.
- `merge:` the file has its own `lifecycle` key and nothing was written. Edit it by hand: keep every existing key,
  action and trigger; reuse an action whose id is `superspec-apply-completed` or whose instructions name
  `entrypoints/apply-completed.md`, else add the action above; and make sure one `change.apply.completed` trigger names
  it (keep an existing one with its mode; a new one gets `mode: auto`). If nothing needed an edit, report it as kept.

After `kept:`, `merge:` or `wrote:`, verify. On OpenSpec 2.3.0 or newer, run
`openspec lifecycle actions --at change.apply.completed --json`; it must list an action that is
`superspec-apply-completed` or names the entry point. Below 2.3.0 the command does not exist: report the action as
unverified and continue; the closing line of `tasks.md` carries the step. Skills generated by an older `openspec init`
need `openspec update` before they call lifecycle hooks; say so.

A failed check after `kept:` means the file has the action's lines but no working registration: edit it by hand as
after `merge:` and check again before stopping.

**Stop if** the block prints `stop:`, or on 2.3.0 or newer the command exits non-zero or lists no such action (after
`kept:`, still so after that edit). Show the output.

## Install stamp

A fresh copy carries one extra file, `openspec/schemas/superspec/.superspec-source.yaml`, written in step 3's block
with the `commit` it just read:

```yaml
# Written by superspec-setup: the fork commit this schema copy came from.
# superspec-setup reads it as the base of a three-way update. Do not edit.
source: https://github.com/raidenyn/superspec
ref: main
commit: <40-hex SHA>
installed: <YYYY-MM-DD>
```

The copy equals the fork's `main` plus this one file, and a dotfile is ignored by `openspec schemas` and
`openspec schema validate`. Onboard never writes a stamp on an existing schema; update rewrites the stamp's `commit`
and `installed` and keeps `source` and `ref`.

**Stop if** the clone's commit is empty or not a 40-character hex SHA.

## Reminder

The reminder only points: to `openspec instructions <step> --change <name>`, to
`entrypoints/ship-resume.md` in the schema copy after archive when present, else to `finalize` in it, and to
`openspec/decision-policy.md`. Copy the template unchanged; never add a rule to it.

The block below picks the tool that delivers rules and keeps its name in `tool`, for the section of
`.agents/harness.json` and for the CLI: `rule-engine` when it is installed, else a `hooked-rules` of 0.18 or older
(its `tool.json` has `"handler": true`), else none. With a tool it copies the rule unless it exists, switches
`superspec-finalize-pending` on in that tool's `stops` (once, keeping every other entry), creates an empty
`AGENTS.md` if it is missing, because `pointers` cannot run without it, regenerates the pointer block and checks.
Fill in `<skill>` with this skill's folder:

```bash
# onboard:reminder
stop() { echo "stop: $*" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)" && cd "$root" || stop "not inside a git repository"
tool=
if [ -f .agents/harness/rule-engine/cli.mjs ]; then
  tool=rule-engine
elif [ -f .agents/harness/hooked-rules/cli.mjs ] \
  && grep -Eq '"handler"[[:space:]]*:[[:space:]]*true' .agents/harness/hooked-rules/tool.json 2>/dev/null; then
  tool=hooked-rules
fi
echo "tool: ${tool:-none}"
[ -n "$tool" ] || exit 0
if [ "$tool" = rule-engine ] && [ ! -f .agents/harness/superspec-guards/cli.mjs ]; then
  echo "install: superspec-guards"
  exit 0
fi
rule=.agents/hooked-rules/superspec-reminder.md
mkdir -p .agents/hooked-rules || stop "cannot create .agents/hooked-rules"
if [ -f "$rule" ]; then
  echo "kept: $rule"
else
  cp "<skill>/references/superspec-reminder.md" "$rule" || stop "cannot write $rule"
  echo "wrote: $rule"
fi
node -e '
const fs = require("node:fs"), file = ".agents/harness.json", tool = process.argv[1];
const config = JSON.parse(fs.readFileSync(file, "utf8"));
const section = (config[tool] ??= {}), stops = (section.stops ??= []);
if (stops.includes("superspec-finalize-pending")) process.exit(0);
stops.push("superspec-finalize-pending"); fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
' "$tool" || stop "cannot switch the stop on in .agents/harness.json"
[ -f AGENTS.md ] || : > AGENTS.md || stop "cannot write AGENTS.md"
for args in pointers check "pointers --check"; do
  node ".agents/harness/$tool/cli.mjs" $args || stop "$tool $args failed"
done
```

- `install: superspec-guards`: the engine is there and the guards that hold the stop are not, and nothing was
  written. Install them by the `harness-setup` skill's `references/superspec-guards.md`, then run the block again.
- `tool: none`: follow the branch without a tool, below.

**Stop if** the block prints `stop:`, showing its output, or if `superspec-guards` is missing and the
`harness-setup` skill cannot be loaded or its install fails: name `harness-setup` and switch nothing on.

**Without a tool that delivers rules**, append one bullet with the same content to `AGENTS.md` (create the file if missing), unless
a line there already mentions both `openspec instructions` and `openspec/decision-policy.md`:

```bash
if grep -Eq 'openspec instructions.*openspec/decision-policy\.md|openspec/decision-policy\.md.*openspec instructions' AGENTS.md 2>/dev/null; then
  echo "kept: AGENTS.md reminder"
else
  printf '\n- Superspec: before each step run `openspec instructions <step> --change <name>` and follow it; after archive follow `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else reread `finalize` in `openspec/schemas/superspec/schema.yaml`; decide, ask or stop by `openspec/decision-policy.md`.\n' >> AGENTS.md && echo "wrote: AGENTS.md reminder"
fi
```

**Stop if** `AGENTS.md` cannot be written. Do not create `.agents/harness.json`, `.agents/harness/` or
`.agents/hooked-rules/`.

## Do not

- Run the upstream Superspec README's global setup script; it deletes `~/.config/openspec`. Onboard never needs it.
- Overwrite an existing `openspec/schemas/superspec/` while onboarding (update changes a stamped copy only as
  [update](references/update.md) says), or an existing `openspec/decision-policy.md` or
  `.agents/hooked-rules/superspec-reminder.md`. Keep it and say so.
- Change the machine-wide OpenSpec config. Print the `openspec config set ...` commands for the user and stop; step 1
  is the only place they appear.
- Pick the machine-wide scope (`--scope global`) unless the user asked for it.
- Commit before showing the status and reading the schema and policy diff, or commit a file onboard did not write.
- Restate a schema or policy rule in `AGENTS.md`, in the reminder or here. Install pointers; the schema copy and the
  policy file are the single homes.
- Copy a schema over an existing one, or claim a copy was migrated, except through migrate's plan and the owner's
  approval. A stamped copy changes only through update; an unstamped copy only through migrate.

## Workflow cheat sheet

Ask the agent harness to run these OpenSpec 2 skills; they are not shell commands, and the schema's steps are the rule. If a run stops, resume it with the matching skill.

| To                                                           | Skill                                         |
| ------------------------------------------------------------ | --------------------------------------------- |
| Start a change; it begins with brainstorm                    | `openspec-ff-change` or `openspec-new-change` |
| Produce the next artifact, including `verify` and `finalize` | `openspec-continue-change`                    |
| Implement                                                    | `openspec-apply-change`                       |
| Verify the implementation against the specs                  | `openspec-verify-change`                      |

Finalize does the ship flow: merge back, sync, archive, draft pull request, then monitoring to merge. There is no
separate archive step. Once `finalize.md` exists, tell the agent to follow
`openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else reread `finalize` in
`openspec/schemas/superspec/schema.yaml`.

After brainstorm the decision policy file decides; before it, questions belong in brainstorm. Required: Superpowers 7.0.2 and `gh`, signed in for the pull request; other versions are unchecked.
