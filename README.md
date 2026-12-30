# Agentic development skills

[Agent Skills](https://agentskills.io) for agentic software development. Every skill is a plain `SKILL.md` folder, kept under the module it belongs to (`modules/<module>/skills/<name>/`), so it works with any agent that reads the open Agent Skills format. The repo is also a [Claude Code plugin marketplace](https://code.claude.com/docs/en/plugins/create-marketplace), where each skill installs as its own plugin and a group installs a set of related skills.

Each release publishes versioned catalogs to [GitHub Pages](https://raidenyn.github.io/agentic-development-skills/): a URL-based Claude Code marketplace and an OpenCode skill catalog. Install from there and both tools pick up new releases on their own.

## Skills

The skills cover three jobs: keeping a coding agent inside a repository's rules (the `agent-harness-*` tools, `harness-audit` and `harness-setup`), planning large work so agents can take it in reviewable pieces (`feature-rfc` to `task-publishing`), and running that work unattended from a project board (`project-conductor`, `task-run`).

### harness-onboarding

Install it to set up, update or review a repository's agent harness; once that is done, the daily work does not need it.

| Skill                                                                   | What it is for                                                                                                                                     |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`harness-audit`](modules/onboarding/skills/harness-audit/SKILL.md)     | Tells a team what to improve first in a repository's agent setup, as a prioritized list with evidence and tool options, without changing anything. |
| [`harness-setup`](modules/onboarding/skills/harness-setup/SKILL.md)     | Sets up, updates and removes the harness tools in a repository, in the right order, so the day-to-day skills carry no setup text.                  |
| [`superspec-setup`](modules/onboarding/skills/superspec-setup/SKILL.md) | Gives a repository spec-driven development with OpenSpec and the Superspec schema, and keeps that setup current with its upstream.                 |

### harness-daily

Install it to work in a repository whose harness is already set up.

| Skill                                                                                                          | What it is for                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`agent-harness-hook-runtime`](modules/hook-runtime/skills/agent-harness-hook-runtime/SKILL.md)                | Lets a repository react to what its agent does, without depending on one agent product: any host that meets the listed environment requirements can run the repo's hook handlers; Claude Code, OpenCode and Codex CLI have adapters. |
| [`agent-harness-verify-gate`](modules/verify-gate/skills/agent-harness-verify-gate/SKILL.md)                   | Keeps an agent from finishing a turn on a broken tree: the repo's own checks run as the agent works, on what changed since each last passed, with a broader level before a pull request.                                             |
| [`agent-harness-rule-engine`](modules/rule-engine/skills/agent-harness-rule-engine/SKILL.md)                   | Puts a repo rule in front of the agent at the moment it matters (a skill, a command, a push or merge), instead of hoping it was read in `AGENTS.md`.                                                                                 |
| [`agent-harness-hooked-rules`](modules/hooked-rules/skills/agent-harness-hooked-rules/SKILL.md)                | Gives a repository ready-made rules for common cases, such as not pushing an unverified tree, without writing them itself.                                                                                                           |
| [`agent-harness-conductor-guards`](modules/execution/skills/agent-harness-conductor-guards/SKILL.md)           | Keeps an unattended task run from stopping without a hand-off, hiding its subagents from the owner or merging a head nobody reviewed.                                                                                                |
| [`agent-harness-superspec-guards`](modules/superspec-guards/skills/agent-harness-superspec-guards/SKILL.md)    | Keeps a Superspec change from being left unfinalized, a test from drifting off its scenario and two agents from writing one checkout at once.                                                                                        |
| [`agent-harness-instruction-files`](modules/instruction-files/skills/agent-harness-instruction-files/SKILL.md) | Keeps agent instruction files short, consistent and correctly linked, using each repository's own limits.                                                                                                                            |
| [`agent-harness-commits`](modules/commits/skills/agent-harness-commits/SKILL.md)                               | Keeps commit messages and PR titles in Conventional Commits form, so releases and changelogs can be derived from them.                                                                                                               |
| [`agent-harness-telemetry`](modules/telemetry/skills/agent-harness-telemetry/SKILL.md)                         | Shows whether the harness is helping: how its events reach a telemetry receiver and what each metric says about the agent's work.                                                                                                    |

### feature-planning

Install it to plan a feature that is too big for one change.

| Skill                                                                         | What it is for                                                                                                                                                                         |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`feature-rfc`](modules/planning/skills/feature-rfc/SKILL.md)                 | Gets the direction and design of a large feature agreed before it is split into tasks, so the pieces fit together. Detail is left to the work; a new RFC is for a change of direction. |
| [`rfc-breakdown`](modules/planning/skills/rfc-breakdown/SKILL.md)             | Turns an accepted RFC into a backlog of its milestones, each with one item that plans its tasks when the milestone is due.                                                             |
| [`milestone-breakdown`](modules/planning/skills/milestone-breakdown/SKILL.md) | Splits one milestone into tasks that are each complete and testable on their own, and keeps them true to the merged code as work lands.                                                |
| [`task-publishing`](modules/planning/skills/task-publishing/SKILL.md)         | Puts the planned work on a tracker (a GitHub Project), released in the order its dependencies give, and keeps the tracker in step with the plan.                                       |

### board-runs

Install it to run planned work unattended from a project board.

| Skill                                                                      | What it is for                                                                                                                                                                            |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`project-conductor`](modules/execution/skills/project-conductor/SKILL.md) | Lets a GitHub Project board run itself: each Ready task gets its own visible thread, which is watched and settled when merged, while the owner steers the task by talking to that thread. |
| [`task-run`](modules/execution/skills/task-run/SKILL.md)                   | What a task thread must do inside a conductor run: plan and implement one task, ask the owner in the thread instead of guessing, and carry one pull request to its merge.                 |

### Single skills

These belong to no group.

| Skill                                                                        | What it is for                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`skill-authoring`](modules/skill-authoring/skills/skill-authoring/SKILL.md) | Lets an agent create a skill that loads in every agent, on claude.ai and through the Skills API, check a skills folder against those conventions, scan it for security risks, and measure whether a skill helps before a release, in any repository. |

What each skill does step by step is in its `SKILL.md`.

## Install

Setting up, updating or removing a harness tool needs the `harness-setup` skill; the `agent-harness-*`
skills explain the tools once they are installed.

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

**Installing a group.** The skills above are listed under their groups. A group is a plugin that installs its whole set:

```bash
claude plugin install feature-planning@agentic-development-skills
```

A skill in an enabled group cannot be disabled on its own, so install the skills singly if you want to pick among them. Uninstalling a group keeps its skills until you run `claude plugin prune`. A skill that a later release adds to a group arrives with the group's update from Claude Code 2.1.319 on; with an older version, install the group again. Groups work from the first release that has them.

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

Every skill in the catalog loads, and a new release is picked up at the next start or config reload. For one group only, use its catalog URL, such as `https://raidenyn.github.io/agentic-development-skills/opencode/groups/feature-planning/`, in place of the full one; you can list several. These URLs work from the first release that has the groups.

### Any agent (Codex, OpenCode, Cursor, Claude Code, ...) (no auto-update)

With the [`skills`](https://github.com/vercel-labs/skills) CLI:

```bash
npx skills add raidenyn/agentic-development-skills --skill harness-audit
npx skills add raidenyn/agentic-development-skills --skill harness-audit -a codex -g   # one agent, global
```

This copies the skill from `main`, where a skill that ships a tool has its source but no built tool, so that skill does not work from there. It does not follow releases and never updates itself. For a skill with a tool, install from the release instead (the marketplace above, or the built tag described under Releasing).

### Manually (no auto-update)

Copy the skill folder into the folder your agent reads. Skills without a tool can be copied from `modules/<module>/skills/<name>/` (the Skills table links each folder); a skill with a tool must be copied from a release's built tag, `skills/<name>/` in `dist-v<version>`, because `main` holds no built files:

| Agent       | Project           | User                         |
| ----------- | ----------------- | ---------------------------- |
| Claude Code | `.claude/skills/` | `~/.claude/skills/`          |
| Codex       | `.agents/skills/` | `~/.agents/skills/`          |
| OpenCode    | `.agents/skills/` | `~/.config/opencode/skills/` |

Copies do not update themselves. For claude.ai, zip the skill folder and upload it under Settings, Capabilities, Skills.

## Repository layout

| Path                                    | Why it is there                                                                                                                                                                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `modules/<module>/`                     | One folder per module: a feature area with a declared contract (`module.json`) of what it uses and offers, so each part can be read and checked on its own. Each module's `AGENTS.md` maps its contract.                               |
| `modules/<module>/skills/<name>/`       | One folder per skill, in the open Agent Skills format, so any agent can load it and each one installs as its own plugin.                                                                                                               |
| `groups/<group>/`                       | A plugin that holds no skill and depends on those of its group, so that one install brings the set.                                                                                                                                    |
| `.claude-plugin/marketplace.json`       | Makes this repository a Claude Code marketplace with one plugin per skill and one per group.                                                                                                                                           |
| `modules/<module>/src/`, `api/`         | TypeScript source of the tools some skills ship, and the code a module offers others, built into `dist/skills/<skill>/assets/` and published in the release's built tag, so the published skill carries plain Node with no build step. |
| `modules/<module>/rules/`               | Repository rules a module ships, so a repository can enable them by name and have them delivered at the moment they apply instead of copying them.                                                                                     |
| `dist/`                                 | Build output (git-ignored): the built skills with their tools, which the release publishes as the built tag.                                                                                                                           |
| `scripts/`                              | Repository tooling: scaffolding and validating skills, building the tools and the release catalogs, and the verify command the agent hooks run.                                                                                        |
| `agent-evals/`                          | What each measured skill did on tasks it was not written for, so the next release can be compared with the last; never published.                                                                                                      |
| `tests/`                                | Tests that span modules, and those of the scripts; each module keeps its own tests under `modules/<module>/`.                                                                                                                          |
| `contracts/`                            | The harness telemetry event contract, which receivers rely on, guarded against unannounced breaking changes.                                                                                                                           |
| `openspec/`                             | Specs and change history for this repository's own behaviour, with its decision policy.                                                                                                                                                |
| `.agents/`, `.claude/`, `opencode.json` | This repository runs its own harness: the installed tools, their settings and its hook-delivered rules.                                                                                                                                |
| `.github/workflows/`                    | CI checks, the PR title and head review checks, the board's Ready sync and the release.                                                                                                                                                |

## Adding a skill

The Node tooling uses [pnpm](https://pnpm.io) at the version pinned in `package.json`. Run `pnpm install --frozen-lockfile` once per clone or worktree.

```bash
node scripts/skills.mts new --module planning my-skill "Use when ... (what triggers it, what it produces)."
# write modules/planning/skills/my-skill/SKILL.md and add a row to its group's table above
node scripts/skills.mts validate
node scripts/skills.mts scan       # security risks in the built skills
claude plugin validate .
pnpm run format
pnpm run check
```

`new` creates the folder in the named module and its marketplace entry, and puts the skill into its module's group. `validate` holds every skill to the conventions in [AGENTS.md](AGENTS.md), so that the skill loads in every agent and on claude.ai, and so that an agent can tell from the description when to use it. `pnpm run format` lays out code and Markdown, tables included, as the lint expects. `pnpm run check` runs everything CI runs; `pnpm run test:unit` is the fast loop. Changing a shipped tool is covered in [AGENTS.md](AGENTS.md#node-code).

## Timing tests

A test that waits for real time can fail on a slow or loaded machine. Fix such a test by removing its dependence on the clock; never skip it or add a blanket retry.

| Failing check                  | Do                            |
| ------------------------------ | ----------------------------- |
| Your change broke it           | Fix it, no retry              |
| Unrelated                      | Retry, at most twice          |
| Still fails after that         | Fix it or report it in the PR |
| Fails when repeated under load | Fix the test                  |

To repeat one test under load, run it in a loop while every core is busy:

```bash
(
  pids=
  trap 'echo "$pids" | xargs kill' EXIT
  for i in $(seq "$(node -p 'os.availableParallelism()')"); do node -e 'for(;;);' & pids="$pids $!"; done
  for i in $(seq 10); do
    node --import ./tests/support/isolate-home.mts --test --test-name-pattern 'three-file patch' \
      modules/verify-gate/tests/integration/telemetry.test.mts || exit 1
  done
)
```

The rule for an unrelated failing check is in the [decision policy](openspec/decision-policy.md).

## Releasing

Installed users only ever get a published release: merging to `main` changes nothing for them. A release is made by hand, so the owner decides when users get new behaviour.

### Commit and PR titles

The version and the release notes come from the commit history, so every commit and PR title follows [Conventional Commits](https://www.conventionalcommits.org/): `type(optional scope): summary`.

| Change                                                              | Bump  |
| ------------------------------------------------------------------- | ----- |
| a `BREAKING CHANGE:` line in the description, or `!` after the type | major |
| `feat`                                                              | minor |
| anything else                                                       | patch |

GitHub squashes each PR with its title as the subject and its body as the message, so the title picks the bump. Keep GitHub's default squash message. A PR body that only discusses `BREAKING CHANGE:` at the start of a line still triggers a major bump, so reword it.

Set up the local check once per clone, so a bad header is refused before the commit exists (CI checks PR titles the same way):

```bash
node scripts/skills.mts install-hooks
```

### Running a release

1. Merge your PRs to `main` and wait for the Validate workflow to pass.
2. Read the newest entry in `agent-evals/skills/<skill>/results.md` of each skill that changed. One whose decision is "blocks the release" stops the release until it is settled. No check does this for you, and whether to measure a changed skill is your call, since it costs agent runs.
3. In GitHub, go to Actions → Release → Run workflow, on `main`.

The run works out the version and notes, refuses to tag unless the skills validate, the built skills pass the security scan and the catalogs build, then publishes the GitHub release. It then pushes `dist-v<version>`, a commit on no branch that holds the complete built skills under `skills/<name>/` and the groups under `groups/<name>/`, and deploys that release's catalogs to GitHub Pages. The built skills are never committed to `main`: the built tag is how a release carries them. The generated Claude Code marketplace installs each plugin from that tag, and Pages checks that every tag it names exists before it uploads, so tool skills are installed from a release and never from `main`. The built tag is made only when the release tag's commit has a published GitHub release, and an existing tag is never moved. Runs never overlap; if `main` moved while a run was starting, it skips the release, so start a new run.

### Previewing locally

```bash
GITHUB_TOKEN=<token with push access> pnpm exec semantic-release --dry-run --no-ci
node scripts/skills.mts build-pages --version 0.0.0-dev --out "$(mktemp -d)/site"
```

The dry run shows the next version and notes; it needs a token with push access and a local `main` that is up to date with `origin/main`. `build-pages` checks that the catalogs build.

### Recovery

- **The run failed after the release tag and before the built tag.** Run the Release workflow again. On the same commit it publishes the built tag; after new merges it releases a new version instead. The built tag step fails with `See README → Releasing → Recovery` when the release is missing or an existing built tag holds a different tree: in the first case use the orphan-tag recovery below, in the second do not move the tag: merge any change and run Release again, which releases a new version; the failed version then gets no built tag.
- **The Pages deploy failed.** Start a new release run. Do not re-run the old job, which can reuse an old artifact; with no new commits the run redeploys the latest published release.
- **The tag exists but the GitHub release does not.** The next run fails and prints `See README → Releasing → Recovery`. Delete the orphan tag and start a new run, which makes the same version again with proper notes:

  ```bash
  git push origin :refs/tags/vX.Y.Z
  ```

  Never fill the gap with `gh release create --notes-from-tag`: the tag is lightweight, so the notes would be the squash commit message.

- **One commit has two release tags.** Someone added a tag by hand, because a release makes only one. The run fails, names both and prints `See README → Releasing → Recovery`. Delete the tag that has no GitHub release, as above, and run Release again.

### Settings for forks

- The repository is public, and Settings → Pages → Source is **GitHub Actions**.
- Pull requests allow **squash merging only**, with the PR title and body as the squash commit.
- Branch protection requires the **PR title** and **Head review** checks.
- The **`v0.0.0` seed tag** exists on `main`, so the first release has a starting point.
- To use the board's Ready sync, create the `project-actions` environment with the secret `PROJECT_TOKEN` and the variable `PROJECT_NUMBERS`. The sync supports boards owned by a user account only; organization boards are not supported yet.

## License

[AGPL-3.0](LICENSE)
