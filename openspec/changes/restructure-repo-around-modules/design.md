## Context

Design: detailed. The decisions in `brainstorm.md` say what changes; this file fixes the shapes two implementers would otherwise choose differently.

Today:

- `scripts/build.mts` strips types from `modules/<module>/src/<tool>/` and writes `.mjs` into `modules/<module>/skills/<skill>/assets/<tool>/`. The output is committed, and `build --check` fails on drift.
- A tool's `install` and `update` copy the tool's own folder to `.agents/harness/<tool>/` and record a hash per file in `.agents/harness/lock.json` (`modules/hook-runtime/api/lib/install.mts`). `pnpm run harness:update` runs every tool's `update` from the assets, and `tests/integrations/build/vendored.test.mts` requires the copy to equal the assets.
- `.agents/harness/` is run by the agent hooks (`.claude/settings.json`, `opencode.json`), by `validate.yml`, `pr-title.yml` and `head-review.yml`, and by `.githooks/commit-msg`.
- `release.yml` runs semantic-release, whose `prepareCmd` builds the Pages catalogs before the tag is pushed. The Pages job checks out the release tag and `scripts/skills/pages.mts` writes a Claude Code marketplace whose plugins are `git-subdir` sources at that tag, and an OpenCode catalog that copies each skill's files.
- The `hooked-rules` tool reads rules only from `.agents/hooked-rules/` (`modules/hooked-rules/src/hooked-rules/lib/rules.mts`), and its settings accept only the key `stops`.
- `scripts/skills/validate.mts`, `new.mts` and `frontmatter.mts` hold the skill conventions and the generator, reading frontmatter with the `yaml` package; `template/SKILL.md` is the template.

Constraints are listed in `brainstorm.md` under Outcome.

## Goals / Non-Goals

**Goals:**

- `main` tracks no compiled tool file except the installed release under `.agents/harness/`, and the built form has one place, `dist/`.
- A release publishes complete built skills, and both catalogs install from them as before.
- This repository can install a named release of its tools, and CI proves the copy equals it.
- The skill conventions and the generator work in any repository, with one implementation.
- Generic rules ship with the tools and are enabled by name.
- `docs/` and `template/` are gone.

**Non-Goals:**

- Changing `.agents/harness/`, `.agents/harness.json` or this repository's rule files, other than the text of `repo-harness-tools.md`. They change in the follow-up after the release (Migration Plan).
- Moving tests, `scripts/harness-contract.mts` or `scripts/project-ready.mts`.
- The onboarding and day-to-day skill split, marketplace grouping, the Superspec guards' code, the known crossings.
- A machine-wide install of the tools.
- Blocking edits under `.agents/harness/` with a hook. The owner was told agents "cannot edit" the copy; what this change gives is weaker and is stated as such: rules gate commands, not file edits, so an edit is caught afterwards, by the tool's `check` against the lock on the next verify run and by `harness-pin --check` in CI, and the `harness-read-only` rule tells the agent. A hook that denies the edit is left for a later change.

## Decisions

### D1. One built folder, complete skills

`node scripts/build.mts` writes `dist/skills/<skill>/` for every skill: a copy of the skill's source folder plus `assets/<tool>/` for each tool the manifests give it. The folder name carries no module, which is the published layout the boundary check already assumes for links between skills (`../<skill>/...`).

The build owns `dist/skills/` completely: it removes what the sources no longer produce. `--check` is removed, since nothing committed can drift. `dist/` joins `.gitignore`, and `.sembleignore` names it in place of the two old paths.

A skill folder written into `dist/` is what the release, both catalogs, the integration tests and the pin read. Nothing reads `modules/*/skills/*/assets/` any more.

The build also exports the mapping it works from, built file to source file, as a pure function of the manifests and the source tree (`outputSources`). It formats nothing and writes nothing, so a caller can ask which source gives which built file in a tree that was never built. The build is strict about it (a `copy` entry whose file is gone fails the build); the planner asks for the same mapping in a tolerant mode that skips what it cannot map, because it must still plan for a tree in which a file was just deleted.

Alternative considered: keep writing into the skill folders and only stop tracking the files. It needs no path change, but the executable files would then appear inside `modules/` after a build, which is the confusion this change removes.

### D2. Who builds, and who does not need to

Only integration tests, the catalogs, the release and the pin read `dist/`. Unit tests import source and never read it, and a test enforces that. So:

| Command | Builds |
|---|---|
| `pnpm run check` | once at the start, in place of the build check |
| `pnpm run test:integration`, and so `pnpm test` | before the first integration test |
| `pnpm run test:unit` | no |
| `scripts/verify.mts` | only as a check, when a build input changed; it runs no test that reads `dist/` |
| `node scripts/skills.mts build-pages` | inside the command, before `buildPages` reads `dist/` |
| `node --run test:tools` (Node 24.0.0, no `node_modules`) | no; CI gives it the `build` job's artifact |

In the verify command the build replaces the build check one for one: an edit of a build input runs it, an edit of a file under `dist/` runs it and nothing else (the build writes the file again), a full run includes it, and the pass record skips it when no build input changed since it passed. It proves the sources still build; it is not a preparation step for anything else the command runs.

`scripts/affected.mts` selects integration tests by the built files they load. Today it reads the `// Generated from` header of committed files. It now takes the same edges from `outputSources` (D1), so the plan does not depend on whether `dist/` exists or is current. A deleted source file has no entry in that mapping, and its manifest entry may be gone with it, so a changed path that no longer exists selects by module alone: under `src/`, the tests of every tool of that module; under `api/`, the tests of every tool of that module and of every module that reaches it through `uses`, directly or not, since the build lets a tool copy from any module it reaches. The explicit run-time edges to a built file (the commit validator's `cli.mjs`) are resolved against the mapping too, not against the disk.

`tests/support/assets.mts` stays the only way a test finds a built tool; it points at `dist/skills/<skill>/assets/<tool>/` and its paths go through a function that throws an error naming `pnpm run build` when the folder is missing.

`buildPages` itself does not build, because its unit tests call it and may start no program: the `build-pages` command builds and then calls it, and the unit tests give it a fixture `dist/`.

CI: a `build` job installs, builds and uploads `dist/skills/` as an artifact. The `harness-node24` job needs it, downloads the artifact and runs `test:tools` on Node 24.0.0 with no pnpm and no install, as `node-package-management` requires.

### D3. Rules are collected at build time

A module ships a rule by adding `modules/<module>/rules/<name>.md`. The build copies each one into the built `hooked-rules` tool as `rules/<name>.md`. It fails on a module that does not reach `hooked-rules` through `uses`, on two rules with one name, and on anything in `rules/` that is not a regular `.md` file. `hooked-rules` declares the extension point `rules` in `offers.extensionPoints`.

A shipped rule is a preset: off until a repository names it, and useful only where what it relies on is installed. The set, its owners and what each needs:

| Rule | Module | Needs | Text |
|---|---|---|---|
| `commit-types` | `commits` (gains `hooked-rules` in `uses`) | the `commits` tool | frontmatter of `repo-commit-types.md`; body rewritten |
| `push-verified` | `hooked-rules` | the verify gate | bytes of `repo-push-verified.md` |
| `search-first` | `hooked-rules` | a `repo-search` command | bytes of `repo-search-first.md` |
| `harness-read-only` | `hooked-rules` | nothing | new |
| `superspec-finalize` | `superspec-guards` | Superspec; stop `superspec-finalize-pending` | bytes of `repo-superspec-finalize.md` |
| `conductor-run` | `execution` | the project conductor; stop `conductor-phase-open` | bytes of `repo-conductor-run.md` |
| `head-review-ready` | `execution` | the `head-review` proof | bytes of `repo-head-review-ready.md` |

Five of this repository's rules already say only what holds wherever their prerequisite is installed, so they ship unchanged and the requirements that describe those files hold for the shipped rules without being restated. `repo-commit-types.md` does not: its body gives this repository's release bumps and its 92-character title cap. The shipped `commit-types` keeps the frontmatter (the same moments and gates) and gets a body with the Conventional Commits form and the types the `commits` tool allows by default. This repository keeps its release text in a file of its own when it switches (Migration Plan).

`push-verified` stays in `hooked-rules` although it names the verify gate: `verify-gate` comes before `hooked-rules` in the dependency order and cannot use it, and the `verify-pass` proof the rule requires is built into the `hooked-rules` tool. `superspec-reminder.md` is not shipped: `superspec-setup` installs it into a repository from its own template, and that skill is not in scope.

A top-level unit test (`tests/unit/shipped-rules.test.mts`, cross-module because it reads several modules' folders) parses every shipped rule with the tool's own reader, with both stop predicates switched on, and checks the five byte copies and the `commit-types` frontmatter. The follow-up that deletes this repository's copies removes those comparisons.

### D4. Shipped rules at run time

The tool reads its shipped rules from `rules/` next to its own files, so the path works both in `dist/` and in `.agents/harness/hooked-rules/`. When the handler runs from source in a test, the test passes the rule folder explicitly.

The `hooked-rules` settings gain the key `rules`, an array of shipped rule names without `.md`. `openspec-stop-reminder` owns the requirement that the section accepts only `stops`, so it gets a delta too.

A rule's name stays its file name with `.md`, as today; the settings name is turned into a file name only to look the rule up. The effective set is the repository's files plus the enabled shipped rules, a repository file winning over a shipped rule with the same file name, sorted by file name. Delivery, gates, stops and the once-per-context ledger work on that list unchanged, and the ledger's key (file name and hash) is the same for a rule that existed before. A repository that replaces its own `repo-x.md` by the shipped `x.md` has a rule with a new name, which is delivered once more per context; that is the only effect.

The settings are read in three places, and all three read the merged set: the CLI (`install`, `update`, `check`, `pointers`), the handler at every event, and the handler's session-start report. A shipped rule is parsed like a repository rule, so one that names a stop predicate the settings do not switch on is an error with the existing hint, shown with the rule's installed path. A name the installed tool does not ship is an error in the same three places. With no `rules` key nothing changes, so a repository onboarded today behaves as before. The key is additive to the settings, and the harness event contract is untouched.

`pointers` lists a shipped rule with its installed path. `hooked-rules` gets one version bump in `tool.json` for this pull request.

### D5. The built tag and the release order

The built skills must be in a commit for the `git-subdir` marketplace source. The release makes one commit with no parent whose tree is `skills/<name>/...` and tags it `dist-v<version>`. No branch points at it.

The built tag is pushed **after** the release tag, by a workflow step that follows semantic-release, and it is made once and never moved:

1. semantic-release runs as today: validate, build the catalogs as a check, push `v<version>`, publish the GitHub release.
2. `node scripts/publish-built.mts`: when the checked-out commit carries a release tag **and GitHub has a published release for it**, build, make the commit, and push `dist-v<version>` if the remote lacks it. If the remote has it, compare trees: equal passes, different fails. A commit without a release tag is nothing to publish. A release tag without a published release fails the step and pushes nothing.
3. The Pages job, which needs the release job, checks every `ref` in the generated marketplace on the remote before it deploys.

Pushing the built tag first, inside semantic-release's prepare step, was the earlier design. It leaves a built tag without a release after a failed run, which a retry must replace with a forced push, and semantic-release pushes every local tag after prepare, so a stale local built tag would be pushed back over the new one. Pushing it afterwards removes the replace case: the tag exists only for a released version, and is immutable. The cost is a window in which `v<version>` exists without its built tag. Nothing a user installs from reads that state: the catalogs are deployed by the Pages job, which does not run when the release job fails and refuses a missing ref. A run on the same commit repeats step 2; when `main` has moved, the next run releases a new version with its own built tag, and Pages serves the newest release.

The published-release condition covers the failure the README's recovery section already names: semantic-release pushed `v<version>` and failed before the GitHub release. The recovery there is to delete that tag and run again, which makes the same version from whatever `main` then holds. Had the retry given the orphan tag a built tag, that immutable tag would conflict with the remade version. So the step asks GitHub (`gh release view`, as `scripts/pages-release.mts` asks for the published list) and fails with the same pointer to the recovery section; a built tag exists only for a published release.

`publish-built` makes the commit in a temporary repository outside the working tree (`git init`, copy `dist/skills/` to `skills/`, commit with a fixed identity), fetches that commit into the repository's object store by path, and pushes the fetched commit to the tag. It needs no environment variable, no local tag and no change to the index, the working tree or a branch, and the push uses the credentials of the checkout. The release job already has `contents: write`.

The Pages job keeps building from the release tag's source: it checks out `v<version>`, installs, and runs `build-pages`, which builds first. The build is deterministic, so those files equal the built tag's. The ref check is a single file with no local import, `scripts/check-refs.mts`. The job copies it from the `main` checkout to the runner's temporary folder before it checks out the release tag, so the check also runs for a release made before this change, whose tag does not hold the file and whose generated marketplace names `v<version>`.

Alternative considered: a release commit on `main` that adds the built folder. It needs no second tag, but it puts generated files on `main` and breaks the pipeline's rule against commit-back.

### D6. The marketplace entry and the catalogs

`build-pages` writes, for every plugin, `{"source":"git-subdir","url":"https://github.com/<slug>.git","path":"skills/<name>","ref":"dist-v<version>"}`. The OpenCode catalog lists and copies the files of `dist/skills/<name>/`, built tools included, with the release stamp in `SKILL.md` as today.

`.claude-plugin/marketplace.json` on `main` stays the source catalog with relative `./modules/<module>/skills/<name>` sources: the validator and `build-pages` read it, and `claude plugin validate .` keeps working. A tool skill installed straight from `main` would have no tools; `README.md` already tells users to install released versions, and says so for tools after this change.

### D7. The pin

`scripts/harness-pin.mts` is repository tooling, not a shipped tool: other repositories update through their agent host's plugin and the tool's own `update`.

- `harness-pin <version>` accepts only a published release: both `v<version>` and `dist-v<version>` must exist locally. It requires a clean working tree, notes the commit it is on, and then works in a temporary checkout of that commit (`git worktree add --detach <sha>`): it writes the built tag to a temporary folder (`git archive --output` to a file, then `tar`), checks every installed tool there, runs each built tool's `update` with the temporary checkout as the working directory, `hook-runtime` first and the rest in the order the lock lists them, and writes `.agents/harness/release.json` there with the version and the built tag's commit. When all of that passed, it copies the paths `git status` reports in the temporary checkout into the working tree.
- `harness-pin --check` compares each installed tool folder with the recorded release's built tool, and fails when the built tag no longer points at the recorded commit. With no record it fails, unless `--allow-unpinned` is given.
- `harness-pin --status` prints the record and the newest release that has both tags.

**Failure and recovery.** An `update` writes host configuration, then files one by one, then the lock (`modules/hook-runtime/api/lib/install.mts`), so a failure in the middle leaves a state no later command should have to understand. The pin therefore never lets an update touch the working tree. The updates run in a temporary checkout; a failure there, in any tool or in writing the record, ends the run with the working tree unwritten. Only a finished result is copied over, path by path, after checking that the working tree is still on the commit the pin started from and that each path is still what that commit holds, so neither a file another editor or agent wrote meanwhile nor a commit made meanwhile is overwritten. The pin runs no command that restores, resets or cleans the working tree. Files an `update` writes that git ignores (run-time state) stay in the temporary checkout and are not copied; the integration test proves every tool's `check` passes in the working tree after a pin.

A copy that is already missing or damaged cannot be repaired by the pin: a tool's `update` refuses a copy that does not match its lock. The copy is tracked, so it is restored from a commit where its `check` passes, for example `git checkout origin/main -- .agents/harness`; an uncommitted edit needs only `git checkout -- .agents/harness`. The preflight refusal says so, and so does the missing-copy message of `scripts/skills.mts check-commit-msg`. The git hook itself (`.githooks/commit-msg`) runs the copy directly and fails with Node's own error when it is missing, as it does today; this change does not alter the hook.

**Before the first pin.** This change adds the command but does not pin (Migration Plan), so the repository has no record yet. `validate.yml` runs `--check --allow-unpinned`. The follow-up that makes the first pin removes the option, after which a missing record fails CI.

The record sits next to the lock and outside every tool folder, so no tool's `check` sees it. It is written by the repository's command and not by the tools, because a released tool cannot write a field it does not know.

`validate.yml` (already `fetch-depth: 0`, so it has the tags) runs `--check` and `--status`. The verify command does not: the lock check it already runs catches a hand edit, and the release check needs the tags.

Repository scripts get their command runner as a parameter (`Run` in `scripts/skills/git.types.mts`). Its result gains an optional `stderr`, so a failing git or tool command can be shown and the existing fake runners in tests stay valid; every command here takes its input and output as files and arguments, so no runner needs an environment or binary streams.

### D8. The skill-authoring module

`modules/skill-authoring/` is a module in the `checks` layer that uses no other module. Its tool is run from the skill's folder and is not installed into `.agents/harness/`, so it needs no install code.

The conventions exist once, as code that takes parsed values and reads nothing:

- `api/lib/conventions.mts`: `checkName`, the frontmatter check (name, description, `Use when`, metadata, unknown keys, size), with the constants. The messages are today's, character for character. A caller passes the function that shows a non-string value in a message.
- `api/lib/template.mts`: the template as a string constant and the function that fills it. A constant keeps one copy that works from source and from the built folder without a path lookup.

- `api/lib/frontmatter.mts`: the one frontmatter reader, `readFrontmatter(text)`, and `FRONTMATTER_PROBLEMS`, the message for each result that is not a reading.

Two callers use all three files:

- **The repository validator** (`scripts/skills/validate.mts`, `new.mts`) imports them, which the repo group may do. Nothing is spawned, so its unit tests stay unit tests. `scripts/skills.mts` loads `validate`, `new` and `build-pages` only when one of them runs, so `check-commit-msg` and `install-hooks` still work in a copy that holds `scripts/` and the installed commits tool alone. Test fixtures that copy `scripts/` to run the other three commands also copy `modules/skill-authoring/api/`.
- **The tool** (`src/skill-authoring/cli.mts`, `new` and `check`) copies them. It is installed in other repositories, so it can use only Node built-ins; that is why the reader is not the `yaml` package.

The first version kept the `yaml` package for the validator, so its output would not change, and proved with a test that the two readers agree. The owner asked for one reader (2026-12-22). The shared one is stricter: this repository now refuses a multi-line description, a YAML list and an unquoted `yes` or `1e3` in a skill's frontmatter, which its own tool already refused elsewhere. Every skill here passes. The agreement test and the reader in `scripts/skills/frontmatter.mts` go; its tests go with it, because the reader's own tests cover the supported and the refused forms.

`yaml` stays a dependency for one job: `build-pages` finds the position in a `SKILL.md` where the release stamp goes. Its loader, its tags and `MissingYamlError` move to `scripts/skills/yaml.mts`. The command loads `yaml` before it builds, because the build itself needs Biome from `node_modules` and would fail first with a less helpful message. `build-pages` validates first, so a skill with frontmatter the reader refuses never reaches the stamp code; its own layout refusals stay as they are. The check that a stamp reads back uses the shared reader.

The reader's subset: a plain value must start with a letter and not be a YAML 1.1 boolean or null word; quoted values and one level under `metadata` are read; everything else is refused, a byte order mark included. So that the generator never writes a skill the check refuses, the shared template function writes a name in double quotes when it does not start with a letter or is such a word (`3d-tools`, `yes`). The function also inserts the description as literal text, so `$$`, `$&` and `$'` survive.

`tool.json` has `"handler": false`, as the `commits` tool does.

### D9. Removing `docs/`

`scripts/modules/map.mts` stops writing `docs/modules.md`; `map` and `map --check` keep the generated block in each module's `AGENTS.md`. The count of known crossings that only the map showed is dropped; `modules/crossings.json` is the list. Every reference to `docs/modules.md` and `docs/features.md` is removed from `README.md`, `AGENTS.md`, `scripts/verify.mts`, `scripts/affected.mts` and the tests. Specifications keep the names only where they state that the files do not exist.

### D10. Biome formats Markdown

The owner asked for all Markdown to be formatted, without another tool (2026-12-22). With its default settings Biome treats frontmatter as text and changes `*` to `_` inside a rule's `gates` patterns, and it reformats fenced examples. Two settings in `biome.json` stop both: `markdown.parser.frontmatter: true` and `markdown.formatter.formatEmbeds: false`. With them, a run over every file left all frontmatter and the text of all fenced blocks unchanged to the byte, and a second run changed nothing. Biome still normalizes Markdown itself: a `~~~` fence becomes a backtick fence, a fence longer than it needs to be is shortened, CRLF becomes LF, and the content of an indented fence can lose indentation or trailing spaces. So the lasting promise is only that no code formatter touches frontmatter or fenced code; that the first run changes no fenced text is checked once, in task 8.3.

The exclusions `!modules/*/skills/**/*.md` and `!modules/*/rules` go. `lint` and `format` also name `contracts`, `.agents/hooked-rules`, `README.md` and `CLAUDE.md`. The verify planner's `linted` test selects the same files, because Biome fails when every path it is given is ignored. The list of lint paths exists once in the scripts, as `LINT_PATHS` in `scripts/affected.mts`; `fullUnits` in `scripts/verify.mts` uses it, and a test compares it with the `lint` script of `package.json`. A README-only turn end therefore lints now, where it ran nothing before. The repository's rules and their shipped copies are formatted alike, so the byte comparison still holds.

Left out, each because something reads its exact layout or owns its text:

- the root `AGENTS.md`: the installed `hooked-rules` tool needs the heading on the line directly above its pointer block, and Biome puts a blank line there; the file is also at its line cap;
- `modules/*/skills/*/templates/`: the conductor inserts these files into messages as they are, trailing blank line included;
- `contracts/harness-events/contract.json`: a change of its bytes needs an acknowledgement by the owner, and formatting is no reason for one;
- `openspec/`: the OpenSpec CLI and the schema's upstream write it, and most of it is history.

One test compares the onboarding policy template with this repository's policy row by row; it compares trimmed cells instead of whole lines, since one side is formatted and the other is not.

## Risks / Trade-offs

- [A release publishes built skills that do not install] → A test builds a fixture repository, runs `publish-built` against a local bare remote, clones `dist-v<version>` and checks the tree, a skill's files and that a built tool's `check` passes after `install`. The Pages job refuses to deploy when a marketplace ref is missing. A published release cannot be recalled; the fix is a new release.
- [Claude Code cannot fetch a tag on a commit outside every branch] → Not proved here. The current marketplace already fetches by tag ref, and the fixture test proves a plain `git clone --branch dist-v<version>`. The first real release is checked by installing one plugin from the deployed marketplace before the follow-up pin (Migration Plan); if it fails, the fix is a release whose marketplace points at a branch that holds the built commits.
- [A release tag exists without its built tag] → Pages does not deploy it; a run on the same commit publishes the tag, and a later release supersedes it.
- [An integration test runs against a stale `dist/`] → `test:integration` and `check` build first; `test:tools` runs only on the `build` job's artifact.
- [A unit test starts to read `dist/`] → A test fails on a unit test that imports the built-paths helper.
- [The reader gives a value YAML would not] → It reads only forms whose meaning no YAML reader disputes and refuses everything else; its tests hold a table of both.
- [Biome's Markdown support changes meaning in an update] → The version is pinned exactly; a test formats a file with a `gates` pattern and a fenced `---` example and compares them.
- [Rule text exists twice until the follow-up] → Accepted and bounded: a test compares the copies, and the follow-up deletes the repository's.
- [A pin fails part way] → The updates run in a temporary checkout; the working tree is written only by the final copy of a finished result.
- [A release tag without a GitHub release gets a built tag] → `publish-built` pushes only for a published release.

## Migration Plan

1. Merge this change. `.agents/harness/` is still the copy made before it, with no release record; CI runs `harness-pin --check --allow-unpinned`.
2. The owner runs the Release workflow. It pushes the release tag, then the first `dist-v<version>`, and deploys catalogs that point at it.
3. The owner installs or updates one plugin from the deployed marketplace and confirms a tool skill has its `assets/`.
4. A follow-up pull request, outside this change: `git fetch --tags`, `node scripts/harness-pin.mts <version>`, remove `--allow-unpinned` from `validate.yml`, enable the shipped rules and their stop predicates in `.agents/harness.json`, delete this repository's copies under `.agents/hooked-rules/` (keeping its release-bump text in a file of its own), run `pointers`, and update the requirements and the test that name those files.

Rollback: revert the pull request before step 2. After a release, users have the new marketplace entry; reverting `main` and releasing again restores the old layout for the next version, and old built tags stay valid for the versions that name them.

## Open Questions

None.
