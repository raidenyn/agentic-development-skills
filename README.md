# Agentic development skills

[Agent Skills](https://agentskills.io) for agentic software development. Every skill is a plain `skills/<name>/SKILL.md` folder, so it works with any agent that reads the open Agent Skills format. The repo is also a [Claude Code plugin marketplace](https://code.claude.com/docs/en/plugins/create-marketplace), where each skill installs as its own plugin.

Each release publishes versioned catalogs to [GitHub Pages](https://raidenyn.github.io/agentic-development-skills/): a URL-based Claude Code marketplace and an OpenCode skill catalog. Install from there and both tools pick up new releases on their own.

## Skills

| Skill | What it does |
| --- | --- |
| [`agent-harness-hook-runtime`](skills/agent-harness-hook-runtime/SKILL.md) | Copy a small Node hook runtime into a repo and wire it to Claude Code and OpenCode hooks. |
| [`agent-harness-hooked-rules`](skills/agent-harness-hooked-rules/SKILL.md) | Deliver repo rules to an agent at a skill, after a matching command and before a gated command, with a generated pointer block in `AGENTS.md`. |
| [`agent-harness-instruction-files`](skills/agent-harness-instruction-files/SKILL.md) | Check AGENTS.md caps and required lines, the node map, CLAUDE.md, scoped rules and .claude links from each repo's own settings. |
| [`agent-harness-commits`](skills/agent-harness-commits/SKILL.md) | Validate commit messages, PR titles and commit ranges with one copied Conventional Commits checker and per-repo settings. |
| [`agent-harness-telemetry`](skills/agent-harness-telemetry/SKILL.md) | Explain how harness telemetry is sent: host wiring, the settings file, the harness events and their fields, the verify phase report, and what each metric means and where `agent-stats` shows it. |
| [`agent-harness-verify-gate`](skills/agent-harness-verify-gate/SKILL.md) | Run the repo's verify command on edit, ticked task and turn end, and block the agent while it fails. |
| [`feature-rfc`](skills/feature-rfc/SKILL.md) | Write and review a feature RFC: a system-level design with milestones and shared contracts, approved before the work is split into tasks, OpenSpec changes and PRs. An accepted RFC is frozen and archived, and a later change is a new RFC. |
| [`harness-audit`](skills/harness-audit/SKILL.md) | Read-only audit of a repo's agentic-coding harness (AGENTS.md, specs, verify command, hooks, permissions, sandbox, evals). Walks a 58-item checklist, researches tool options for that repo, and returns a prioritized TODO table in phases. |
| [`milestone-breakdown`](skills/milestone-breakdown/SKILL.md) | Split one milestone of an accepted feature RFC into PR-sized tasks for coding agents: slice vertically, size for review, handle gaps in the RFC, check dependencies and coverage, then reconcile every task with the merged code before it starts, keep the remaining tasks current and close the milestone. |
| [`project-conductor`](skills/project-conductor/SKILL.md) | Make the thread that onboards a GitHub Project board its conductor, and keep that board running unattended: create the run fields, write the conductor settings into the board readme, key the open issues, check each repository and create the webhook and timer triggers (with a dry run and owner steps). Each wake, from a webhook, the timer or a phase report, repairs half-made claims, restarts dead and stuck threads in their phase, settles the threads of merged work, answers phase reports, switches a planned thread to the implement model, tells a planning run when the review model changed, starts Ready tasks on the plan model and tells the owner once when tasks are parked and none is Ready, until the board ends. |
| [`rfc-breakdown`](skills/rfc-breakdown/SKILL.md) | Turn an accepted feature RFC into a backlog that covers all its milestones: sort the milestones into ready and later, run `milestone-breakdown` only for the ready ones (usually the first), write outline tasks and a planning item for the rest, and check contracts and blockers across milestones. |
| [`superspec-setup`](skills/superspec-setup/SKILL.md) | Onboard a repository to OpenSpec with the Superspec schema from the `raidenyn/superspec` fork (install stamp, decision policy file and reminder), and update a stamped copy by a three-way merge or migrate an unstamped, older or hand-edited one onto the fork. |
| [`task-publishing`](skills/task-publishing/SKILL.md) | Publish the task files of a breakdown to a tracker and keep it in step. First target: a GitHub Project with issues, milestones, blocked-by links, sub-issues and Status, Phase and Area fields. |
| [`task-run`](skills/task-run/SKILL.md) | The conductor protocol around the OpenSpec skill a task thread starts with: run mark, hand-offs, phase report, a review model changed during planning, asking the owner, parking a task that needs a device, one pull request per task, follow-up tasks, the item run of a planning item, and closing a milestone with the owner's yes. |

## Install

### Claude Code (updates automatically)

Add this to `~/.claude/settings.json`, merging it into what is already there (for the whole team, use `.claude/settings.json` in the project):

```json
{
  "extraKnownMarketplaces": {
    "agentic-development-skills": {
      "source": {
        "source": "url",
        "url": "https://raidenyn.github.io/agentic-development-skills/claude/marketplace.json"
      },
      "autoUpdate": true
    }
  },
  "enabledPlugins": {
    "harness-audit@agentic-development-skills": true
  }
}
```

`autoUpdate` makes Claude Code check the marketplace for a new release on its own. The check runs after the first message of a session, and the new version loads on `/reload-plugins` or the next launch.

From a shell, without the file:

```bash
claude plugin marketplace add https://raidenyn.github.io/agentic-development-skills/claude/marketplace.json
claude plugin install harness-audit@agentic-development-skills
```

**The CLI does not turn on auto-update.** `marketplace add` writes the entry without `autoUpdate` and has no flag for it, so turn it on in `/plugin` under Marketplaces, or add `"autoUpdate": true` to the entry in `settings.json`.

**Switching from the old install.** Earlier instructions added `agentic-development-skills` as a git marketplace from GitHub, which tracks unreleased `main` and has the same name. Remove it first:

```bash
claude plugin marketplace remove agentic-development-skills
```

### OpenCode (updates automatically)

Add this to `opencode.jsonc`:

```json
{
  "skills": ["https://raidenyn.github.io/agentic-development-skills/opencode/"]
}
```

Every skill in the catalog loads, and a new release is picked up at the next start or config reload.

### Any agent (Codex, OpenCode, Cursor, Claude Code, ...) (no auto-update)

With the [`skills`](https://github.com/vercel-labs/skills) CLI:

```bash
npx skills add raidenyn/agentic-development-skills --skill harness-audit
npx skills add raidenyn/agentic-development-skills --skill harness-audit -a codex -g   # one agent, global
```

This copies the skill from `main`; it does not follow releases and never updates itself. Run it again to pick up changes.

### Manually (no auto-update)

Copy `skills/<name>/` into the folder your agent reads:

| Agent | Project | User |
| --- | --- | --- |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| Codex | `.agents/skills/` | `~/.agents/skills/` |
| OpenCode | `.agents/skills/` | `~/.config/opencode/skills/` |

Copies do not update themselves. For claude.ai, zip the skill folder and upload it under Settings, Capabilities, Skills.

## Repository layout

```text
.claude-plugin/marketplace.json    # Claude Code marketplace: one plugin entry per skill
skills/<name>/SKILL.md             # one folder per skill (name == folder name)
skills/<name>/references/          # optional: long reference docs, loaded on demand
skills/<name>/scripts/             # optional: helper scripts the skill runs
skills/<name>/assets/<tool>/       # harness tools: .mjs generated from src/, never edited by hand
src/<tool>/, src/shared/           # TypeScript source of the harness tools; src/build.json maps them to skills
template/SKILL.md                  # starting point for new skills
scripts/skills.mts                 # CLI: `new` scaffolds; `validate`, `build-pages`, `check-commit-msg`, `install-hooks`
scripts/skills/                    # its modules and their unit tests
scripts/pages-release.mts          # picks the published release the Pages job deploys
scripts/pages-release.test.mts     # tests for the release picker
scripts/release-rules.test.mts     # Node tests: bump rules and release notes
tests/integrations/scripts/release-lifecycle.test.mts # Node tests: semantic-release runs against a scratch bare remote
scripts/build.mts                  # builds src/ into the skill assets; `--check` reports drift
scripts/verify.mts                 # the verify command the agent hooks run
src/**/*.test.mts, scripts/*.test.mts, tests/support/, tests/integrations/ # unit and integration tests
biome.json, tsconfig*.json         # lint and format, strict type check
.githooks/commit-msg               # local commit-msg hook (`install-hooks` enables it)
.releaserc.json                    # semantic-release: bump rules, notes sections, catalog check
.nvmrc                             # Node version for the release toolchain
package.json                       # pinned dev tools and the pnpm version; `pnpm run check`
pnpm-lock.yaml                     # pnpm lockfile
.github/workflows/validate.yml     # CI: validators and Node tests on every push and PR
.github/workflows/pr-title.yml     # CI: PR titles must follow Conventional Commits
.github/workflows/release.yml      # manual release: tag, GitHub release, Pages deploy
_release-check/                    # generated by the release's catalog check; ignored
```

## Adding a skill

The Node tooling uses [pnpm](https://pnpm.io), at the version pinned in `package.json` (`packageManager`). Install it with `npm install -g pnpm@12.18.0` or the installer from pnpm.io, then run `pnpm install --frozen-lockfile` once per clone or worktree. `pnpm run check` runs the build check, the type check, lint and the Node tests; `pnpm run test:unit` is the fast loop, `pnpm run test:integration` runs the real-tool tests, and `pnpm run format` fixes formatting. Changing a harness tool is covered in [AGENTS.md](AGENTS.md#node-code).

```bash
node scripts/skills.mts new my-skill "Use when ... (what triggers it, what it produces)."
# edit skills/my-skill/SKILL.md, add a row to the Skills table above
node scripts/skills.mts validate
claude plugin validate .
```

`new` creates the folder from the template and adds the marketplace entry. See [AGENTS.md](AGENTS.md) for the conventions that CI enforces.

## Timing tests

Some integration tests wait for real time, so a slow or loaded machine can fail them. Run the commands from the repository root. Run one test file alone:

```bash
dir=tests/integrations/verify-gate
node --import \
  ./tests/support/isolate-home.mts \
  --test "$dir/telemetry.test.mts"
```

Repeat one test of that file 10 times with every core busy. It stops at the first failure and takes about 40 seconds when it passes. Each run prints `ℹ pass 1` and `ℹ fail 0` in 3 to 4 seconds under the load; a failure stops the loop at once and prints the test's output.

```bash
(
  pids=
  trap 'echo "$pids" | xargs kill' EXIT
  dir=tests/integrations/verify-gate
  n=$(node -p \
    'os.availableParallelism()')
  for i in $(seq "$n"); do
    node -e 'for(;;);' &
    pids="$pids $!"
  done
  for i in $(seq 10); do
    node --import \
      ./tests/support/isolate-home.mts \
      --test --test-name-pattern \
      'three-file patch' \
      "$dir/telemetry.test.mts" \
      || exit 1
  done
)
```

Change `dir`, the file name and the pattern for another test. Without `--test-name-pattern` and its value, the whole file repeats.

| Failing check | Do |
| --- | --- |
| Your change broke it | Fix it, no retry |
| Unrelated | Retry, at most twice |
| Still fails after that | Fix it or report it in the PR |
| Fails in the loop above | Fix the test |

Fix a timing test by removing its dependence on the clock. Never skip it or add a blanket retry. The rule for an unrelated failing check is in the [decision policy](openspec/decision-policy.md).

## Releasing

Releases are made by hand from `main`. A release run works out the version from the commits since the last release, tags it, publishes a GitHub release with generated notes, and deploys the versioned catalogs to GitHub Pages. Installed users see a new version only when that GitHub release is published; merges to `main` and stray tags change nothing for them.

### Commit and PR titles

Every commit and PR title follows [Conventional Commits](https://www.conventionalcommits.org/): `type(optional scope): summary`, at most 92 characters in a PR title.

| Change | Bump |
| --- | --- |
| a `BREAKING CHANGE:` line in the description, or `!` after the type | major |
| `feat` | minor |
| anything else | patch |

Allowed types: `feat`, `fix`, `perf`, `docs`, `chore`, `ci`, `build`, `refactor`, `test`, `style`, `revert`.

GitHub squashes with the PR title as the commit subject and the PR body as the commit body, so the title picks the bump, and a `BREAKING CHANGE:` line in the description makes it major. Keep GitHub's default squash message (`<PR title> (#<number>)`) rather than writing your own. The parser matches `BREAKING CHANGE:` or `BREAKING-CHANGE:` at the start of a line, case-insensitively, including inside code fences, so a PR body that merely discusses the convention can still trigger a major bump.

A commit whose header does not parse still gets a patch bump, but it appears in no notes section, so a release made only of such commits has empty notes.

A local hook rejects a bad commit header before the commit exists, and the "PR title" check does the same for PR titles in CI. Set the hook up once per clone:

```bash
node scripts/skills.mts install-hooks
```

### Running a release

1. Merge your PRs to `main` and wait for the Validate workflow to pass.
2. In GitHub, go to Actions → Release → Run workflow, on `main`.
3. The release job works out the version and the notes, validates the skills, builds the catalog, then pushes the tag and creates the GitHub release.
4. The Pages job then checks out the newest published release, builds the catalogs for its version and deploys them.

The Release workflow runs one at a time. A newer dispatch replaces a pending one, and a dispatch never interrupts a run already in progress. The run that goes ahead releases every unreleased commit on `main` as of the start of its release job, including ones merged while it waited. A merge after that checkout still makes semantic-release skip the release with "the local branch main is behind the remote one" and exit successfully; start a new run in that case.

### Previewing locally

```bash
GITHUB_TOKEN=<token with push access> pnpm exec semantic-release --dry-run --no-ci
node scripts/skills.mts build-pages --version 0.0.0-dev --out "$(mktemp -d)/site"
```

The dry run prints the next version and the notes. It still needs a `GITHUB_TOKEN` with push access, because semantic-release checks that it can push the tag, and it skips the `prepare` step, so it does not test the catalog build; the `build-pages` command does that. It also needs a local `main` that is up to date with `origin/main`, because semantic-release publishes nothing from a branch that is behind the remote.

### Recovery

- **Pages builds from the release tag's scripts.** The Pages job checks out the newest published release and builds with that tag's `scripts/`, so a tag from before the Node port cannot build. Release once after this change — and once after a revert — before the next Release run's Pages job.
- **The Pages deploy failed.** Start a new release run (Actions → Release → Run workflow on `main`); do not re-run the old run's job, which can reuse an old artifact. No new commits means no new release, and the Pages job redeploys the latest published release.
- **The tag exists but the GitHub release does not.** The run failed between pushing the tag and creating the release. Its Pages job never started, because it needs the release job, so the previous deployment stays in place; the next run's Pages job fails the orphan check and prints `See README → Releasing → Recovery`. Delete the orphan tag and start a new run:

  ```bash
  git push origin :refs/tags/vX.Y.Z
  ```

  semantic-release then makes the same version again, with properly generated notes. Never fill the gap with `gh release create --notes-from-tag`: semantic-release pushes lightweight tags, so `gh` would use the squash commit message as the notes.

### Settings for forks

- The repository is public.
- Settings → Pages → Source is **GitHub Actions**.
- Settings → General → Pull Requests allows **squash merging only**, with the PR title as the squash commit title and the PR body as the squash commit message.
- Branch protection requires the **PR title** check.
- The **`v0.0.0` seed tag** exists on `main`, so the first release has a starting point; the catalogs and the Pages job ignore it.

## License

[AGPL-3.0](LICENSE)
