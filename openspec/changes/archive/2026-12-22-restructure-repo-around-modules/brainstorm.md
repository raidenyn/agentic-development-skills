## Design Summary

The repository holds every harness tool three times: TypeScript source under `modules/<module>/src/`, compiled `.mjs` committed inside each skill's `assets/`, and an installed copy under `.agents/harness/` that `pnpm run harness:update` rebuilds on every tool change. An agent searching for a function finds three hits and must know which to edit. A skill template and two documents also sit outside any module, and rules that fit any repository are kept as files of this one.

After the change:

- **`modules/` is source only.** The build writes complete, installable skills to a gitignored `dist/skills/<skill>/`. No compiled file is tracked on `main`.
- **A release publishes the built skills.** The release job commits `dist/` as a commit on no branch and tags it `dist-v<version>` right after the release tag is pushed; the tag is made once and never moved. The Claude Code marketplace points at that tag; the OpenCode catalog is built from the same files.
- **`.agents/harness/` is an installed release.** A repository command installs a named release from its built tag and records it. The copy changes only in a pull request made to update it. The parity test and `harness:update` go.
- **A `skill-authoring` module** owns the skill template, the generator and the convention checks, shipped as a skill with a tool so they work in any repository. `template/` goes; `scripts/skills.mts` keeps only what is about this repository.
- **`docs/` goes**, with the two requirements that demand it.
- **Generic rules ship with the `hooked-rules` tool.** A module writes a rule in its own `rules/` folder, the build collects them into the tool, and a repository turns each on by name. This repository switches to them in the follow-up that pins the first release, because its installed tools must first know them.

Tests need no move. `tests/integrations/hook-runtime/`, `tests/integrations/hooked-rules/` and `tests/unit/harness-contract.test.mts` import private code of more than one module, which `node-test-suites` already defines as cross-module; single-module tests already sit in their modules. `scripts/harness-contract.mts` and `scripts/project-ready.mts` stay too: both are repository checks whose specs `modules/repo.json` gives to the repo group.

## Outcome

Outcome: ready
Authority: owner decisions of 2026-12-21 in this session, quoted under Key Decisions.
Assumptions:
- A tool's `update` installs from any folder that holds the built tool — `planTool` in `modules/hook-runtime/api/lib/install.mts` takes `sourceDir` and `repoRoot` separately, and the integration tests install from the assets folder into fixture repositories (`tests/integrations/hook-runtime/claude-checkout.test.mts`).
- A file next to the lock in `.agents/harness/` does not fail `check` — `checkTool` compares only the files under the tool's own folder with the tool's lock entry (same file).
- Shipped rule files inside the tool folder are covered by the lock — `listToolFiles` walks every file under the tool folder, whatever its extension.
- The Claude Code marketplace accepts a tag as `ref` for a `git-subdir` source — the published marketplace already uses `ref: v<version>` (`scripts/skills/pages.mts`); a tag on a commit outside every branch is fetched the same way. A test in a temporary repository proves the clone of one folder at such a tag (task 3.4).
- semantic-release pushes every local tag after its prepare step (`@semantic-release/core` in `pnpm-lock.yaml`, review round 1), so a built tag pushed inside prepare could not be replaced safely; the built tag is pushed by a workflow step after semantic-release and is never replaced (design D5).
- The installed `hooked-rules` rejects a settings key it does not know (`modules/hooked-rules/src/hooked-rules/lib/stops-config.mts`), so this repository can enable shipped rules only once its installed tools are a release that knows the key (Key Decisions, follow-up).
- The tool's own frontmatter reader reads every skill of this repository — each `modules/*/skills/*/SKILL.md` has a plain `name` and a plain or double-quoted one-line `description` and no other key (counted over all of them on 2026-12-21). The repository validator uses the same reader (Key Decisions, 2026-12-22).
- Biome can format Markdown without touching frontmatter or fenced code — tried on every tracked Markdown file outside `openspec/changes/archive/` on 2026-12-22 with `markdown.parser.frontmatter: true` and `markdown.formatter.formatEmbeds: false`: all frontmatter unchanged, a second run changed nothing, and with the exclusions of design D10 every check passed except the policy template test, which compares padded table rows.
- The repo group may import a module's code — `module-boundary-checks`: "Files of the repo group are not checked by this rule."
- No unit test reads the built tools — the files that import `tests/support/assets.mts` are all integration tests, except one test in `scripts/skills/pages.test.mts` that task 1.2 moves.
Constraints:
- Shipped tools are strict erasable TypeScript, built to dependency-free `.mjs`; never edit built or installed files by hand (`AGENTS.md`, Node code).
- A tool change bumps `version` in its `tool.json` once per pull request (`AGENTS.md`).
- Functions stay under Biome's complexity and length limits; no new override (`.agents/hooked-rules/repo-function-size.md`).
- Tests never assert on wall-clock time; unit tests start no outside program (`AGENTS.md`, `node-test-suites`).
- A new module needs `module.json`, `AGENTS.md`, `CLAUDE.md`, a root `AGENTS.md` entry and a marketplace entry per skill; crossings and misplaced entries may only shrink (`module-structure`, `module-boundary-checks`).
- `README.md` and `AGENTS.md` say what and why, without counts or versions (owner feedback, PR #203).
- The harness event contract is not touched; a non-additive change would raise `event.version` (`.agents/hooked-rules/repo-harness-event-contract.md`).
- Commits and the PR title follow Conventional Commits; the change is synced and archived in the same pull request.

## Approach and alternatives

**Chosen: pinned release.** `main` keeps source plus one installed copy that is a published release. It was weighed against running hooks and CI from the working tree (build on every use), which leaves one copy only. The owner chose the pinned copy because it "cannot be broken by local changes or builds"; building on every use also fails in a fresh worktree, where agent hooks fire before anyone has built, and in the two CI workflows that check out the base commit and run the copy with plain Node.

**Chosen: built tag, not a commit on `main`.** The published marketplace points each plugin at a folder in a git ref, so the built skills must be in some commit. A commit on `main` would put generated files back where agents edit. A tag on a commit outside every branch keeps `main` clean and needs no branch.

**Chosen: rules collected by the build.** Putting every shipped rule in the `hooked-rules` module would make it describe the conductor and Superspec workflows, which other modules own. Each module writes its own rule, and `hooked-rules` offers the extension point.

## Key Decisions

- **Structure (owner, 2026-12-21):** "modules/ - contains all scripts in TS and skill files. scripts/ - contains only build logic highly specific to the repo (e.g. build the modules, generate final skills, run verifications). templates - it's a dedicated module like "skill-creator" (suggest better name if any). The skill should be able to create a new skill and monitor convention of existing one (their size and structure). tests/ - single module related tests should be moved to the module folder. Cross modules tests we can keep in the folder. docs/ - remove as redundant."
- **Pinned copy (owner, 2026-12-21):** "Stable version duplicated in .agents folder. Pros: cannot be broken by local changes or builds. Cons: model can be confused by the duplications. I'm OK with second approach, but I need to understand how can we avoid confusion in the future?" The answer given and confirmed with "yes": two forms in the tree instead of three, the copy changes only in an update pull request, agents cannot edit it, searches do not return it, one line in `AGENTS.md`.
- **Generic rules (owner, 2026-12-21):** "The skills also should be generalized to any repos. Concider to move it to hooked-rules module." Confirmed with "yes" together with the adjustment that the conductor-run and head-review rules ship from `execution`.
- **One change (owner, 2026-12-21):** "I believe all the change scould be done in one task. No RFC needed for them. Proceed with /openspec-ff-change. Review with Astra after creating all openspec artifacts."
- **Module name:** `skill-authoring`. `skill-creator` is an Anthropic skill name and would collide for users who have both.
- **Follow-up after the release:** the pin command needs a release with a built tag, and none exists until this change is released. This change leaves `.agents/harness/` and `.agents/hooked-rules/` as they are. One follow-up pull request after the release pins it, enables the shipped rules by name and deletes this repository's copies of them (design, Migration Plan). Until then the shipped rule texts exist twice: in the modules' `rules/` folders and in `.agents/hooked-rules/`.
- **Edit protection is weaker than the answer given.** The confirmed answer said agents cannot edit the installed copy. No hook can deny a file edit today, so this change detects an edit afterwards (the lock check on the next verify run, the release check in CI) and tells the agent through a rule. A denying hook is left for a later change.
- **Shipped rules are presets.** Five of this repository's rules ship unchanged; `commit-types` ships with a body that leaves out this repository's release bumps and title length, which stay in a file of this repository.
- **Shipped rule names** drop the `repo-` prefix. A shipped rule is off until a repository names it, so a repository that already has a file with the same name behaves as before, and its file wins.

- **One frontmatter reader (owner, 2026-12-22):** "Why we have 2 readers? Can we unify them?", then "Go ahead" to the validator using the tool's stricter reader, with `yaml` kept for the Pages build. The other two tools' readers handle other file formats and stay.
- **Format all Markdown with Biome (owner, 2026-12-22):** "Can you enable formatting for all md files?" and, when Prettier was proposed, "I don't want to use one more tool", naming the two Biome options that make it safe. `openspec/` stays out, as proposed to the owner with the question.

## Work decisions

Design: detailed — the built layout, the release order, the pin record and the rule collection are contracts two implementers would otherwise shape differently.
Planning: detailed — `openspec/decision-policy.md` has no "Planning depth of a change" row, and the work has ordering constraints and intermediate states.
Execution: delegated — seven task groups with an order between them; a fresh implementer per task keeps each one's context small, and the plan names the files and interfaces a child needs.

The Files list of each task in `plan.md` is the binding write scope; the table names only the main places. Tasks run one after another; the session is the integrator and owns every shared edit (`tasks.md`, `brainstorm.md`).

| Deliverable | Inputs | Write scope | Check |
|---|---|---|---|
| 1.1–1.3 built layout, readers, CI | `plan.md` tasks 1.x, design D1–D2 | `scripts/build.mts`, `scripts/affected.mts`, `scripts/verify*.mts`, `scripts/skills/pages.mts`, test helpers, `package.json`, `validate.yml` | the task's tests; `rm -rf dist && pnpm run check` |
| 2.1–2.4 shipped rules | `outputSources`, design D3 | `scripts/build.mts` (rules), `modules/hooked-rules/`, `modules/*/rules/` | unit and integration tests of `hooked-rules`; `check:modules` |
| 3.1–3.5 built tag release | `writeBuild`, design D4–D6 | `scripts/skills/pages.mts`, `scripts/publish-built.mts`, `scripts/check-refs.mts`, `release.yml`, `README.md` | unit tests; `tests/integrations/scripts/publish-built.test.mts` |
| 4.1–4.3 pin command | `builtTag`, `Run`, design D7 | `scripts/harness-pin.mts`, its tests, `validate.yml` | unit and integration tests; `--check --allow-unpinned` |
| 5.1–5.2 skill-authoring | `scripts/skills/validate.mts`, `new.mts`, design D8 | `modules/skill-authoring/`, `scripts/skills/`, `template/` | module tests; `skills validate`; `plugin validate` |
| 8.1–8.4 one reader, Markdown | design D8, D10 | `modules/skill-authoring/`, `scripts/skills/`, `scripts/skills.mts`, `scripts/affected.mts`, `scripts/verify.mts`, their tests, `biome.json`, `package.json`, the reminder test of `onboarding`, every `.md` file in lint scope | unit and integration tests; final checks |
| 6.1–7.2 docs and instructions | earlier tasks | `scripts/modules/map.mts`, `docs/`, `AGENTS.md` files, `README.md` | `map --check`; instruction-file lint; final `pnpm run check` |

## Review mode

Mode: per-artifact
Source: owner (input)
Catch-up review: 2 rounds, owner cleared
Batched review: 5 rounds, owner cleared

## Decided without you

- Review mode: batch, from the owner's input ("Review with Astra after creating all openspec artifacts").
- Revision: proposal.md, design.md, specs, tasks.md, plan.md after Batched review (owner request of 2026-12-22: format all Markdown with Biome; one frontmatter reader), receipt iteration 1
- Review mode after the revision: per-artifact
- Catch-up review: 2 rounds, owner cleared (owner, 2026-12-22, while round 3 checked the round 2 fixes: "Go to code"). Round 3 was cancelled, so the round 2 fixes had no planning review.
- Reviewer: claude-opus-5-6 (effort medium) for all reviews (owner instruction: "Use Opus 5.6 Medium for review")
- Apply, task 8.1: the PyYAML number and boolean tags were dropped instead of moved to `scripts/skills/yaml.mts` (review finding: nothing reads their result). A `SKILL.md` with lone CR line endings is now refused.
- Apply, tasks 8.1 to 8.3: every review by claude-opus-5-6 at medium effort, all without a critical or high finding; the whole-branch review after them: 0 critical, 0 high, 2 low, both fixed (`pnpm run format` named in `README.md` and `AGENTS.md`).
- Finalize (owner, 2026-12-22): "yes, push and open the PR once it's verified".
- Catch-up review, round 2 (openai/gpt-6.3-astra): 0 critical, 2 high, 2 low, all accepted and fixed: `build-pages` loads `yaml` before it builds (`specs/repo-script-tooling`, `design.md`, `plan.md`); the fenced-code promise covers no indentation of an indented fence (`specs/code-quality-checks`, `design.md`, `plan.md`); the write scope (`brainstorm.md`); the escaped `—` (`specs/repo-script-tooling`).
- Catch-up review, round 1 (openai/gpt-6.3-astra): 1 critical, 3 high, 2 low, all accepted and fixed: the verify command's own list of lint paths (`plan.md`, `design.md`, `tasks.md`); `validate` without `node_modules` and the README turn end stated two ways (`specs/repo-script-tooling`, `specs/code-quality-checks`); the promise about fenced code limited to what Biome keeps (`specs/code-quality-checks`, `design.md`); the Pages tests and the help text (`plan.md`).
- Reviewer: openai/gpt-6.3-astra for all reviews (owner instruction: "Review with Astra after creating all openspec artifacts.")
- Reviewer: opus (claude-opus-5-5, effort medium) for apply reviews (owner instruction: "use Opus medium for review")
- Apply workspace: the session's own T3 worktree on `refactor/split-onboarding-skills`; no second worktree.
- Apply, task 2.2: `install` and `update` read the merged rule set as the spec requires; an error in an enabled shipped rule fails them, while errors in repository rule files keep today's non-failing treatment, so existing repositories see no change.
- Markdown left out of formatting, because a program reads its layout or another tool writes it: the root `AGENTS.md`, the conductor's `templates/`, `contracts/harness-events/contract.json` and `openspec/` (design D10). This replaces the earlier exclusion of all skill and rule Markdown.
- Apply, low review findings fixed rather than deferred where they protect a stated guarantee: the built tag holds every built file and writes no local tag (task 3.2); `--check` skips dotfiles as the tools' own file list does (task 4.2); the tool's frontmatter reader treats an empty block as the repository reader does (task 5.1); a failed copy in the pin reports the path and the recovery command (whole-branch review).
- Apply, whole-branch review: 2 rounds, reviewer opus at medium effort, clean at round 2 (round 1: 0 critical, 0 high, 5 low, all fixed).
- Apply, deferred low findings, none blocking: the tolerant build still throws on an output collision (the planner catches it); two release tags on one commit print "nothing to publish"; the pin leaves empty folders after a deleted path.
- Head review of the open pull request, first round: reviewer claude-opus-5-6 at medium effort, 0 critical, 0 high, 2 low, both fixed: the ref check did nothing when it was started through a symlinked folder, and three spec purposes described the state before this change.
- Head review of the open pull request, second round: same reviewer, 0 critical, 0 high, 2 low, both fixed: the build had the same symlink fault as the ref check, and the release purpose claimed that nothing else is published although semantic-release writes its notes ref.
- Tests are not moved: the tests left under `tests/` are cross-module by the existing rule in `node-test-suites`.
- `scripts/harness-contract.mts` and `scripts/project-ready.mts` stay in `scripts/`: both are repository checks owned by the repo group.
- The onboarding and day-to-day skill split, marketplace grouping, the Superspec guards' code and the known crossings are left to a later change.
- The module is named `skill-authoring`.
- The built tag is pushed after the release tag and never replaced, instead of before it (review round 1).
- The verify command does not build before it plans or tests; unit tests never read `dist/` (review round 1).
- The convention checks are shared code that both the repository validator and the tool call; the tool's reader refuses what it does not read (review round 1).
- `commit-types` ships without this repository's release rules; the other five copied rules ship unchanged.
- No hook denies an edit under `.agents/harness/`; an edit is detected afterwards.
- The pin does its updates in a temporary checkout and copies a finished result, and the built tag is pushed only for a published GitHub release (review round 2).
- This repository's installed tools and rule files are not changed here; the pin, the switch to shipped rules and the removal of the copies are one follow-up pull request after the release, because they need a release with a built tag.
- Stop list of the batched review (reviewer in use: openai/gpt-6.3-astra, the chosen reviewer; cap in use: 5 rounds). Owner's call on every entry, 2026-12-21: "fix both".
  - Round 5, high, "Generated-file edits still select unit tests": fixed by you: `plan.md`, `design.md`, `specs/code-quality-checks/spec.md`. The check round found the fix resolves it.
  - Round 5, low, fixed after the cap as context: the generator's two output exceptions named in `plan.md`, `design.md` and `tasks.md`; the tool's `new` refuses a name ending with a line break (`plan.md`, `specs/skill-authoring/spec.md`).
  - Check round, high, "Generated JSON edits bypass the build": fixed at the owner's call in `plan.md` (task 1.2) and `specs/code-quality-checks/spec.md` (the JSON precheck is skipped under `dist/`, with a test).
  - Check round, high, "Published conductor instructions invoke a deleted CLI": fixed at the owner's call in `plan.md` (task 1.2, step 5a), `tasks.md` and `specs/harness-source-build/spec.md` (the references name `<skill>/assets/conductor/cli.mjs`, with a content test).
- Stop cleared by the owner: open after check Generated JSON edits bypass the build; Published conductor instructions invoke a deleted CLI in batched review of plan.md. Both findings fixed by the author at the owner's call ("fix both").
- Batched review: 5 rounds, owner cleared
- Confirmation round after the owner's call (outside the counted rounds, same reviewer): 0 critical, 0 high, 2 low. Both lows fixed in `plan.md` task 1.2: the generated-JSON test runs in a temporary built copy, and the conductor content test also rejects the old `<skill>` example.

## Open Questions

None that block. After the first release that carries a built tag, a follow-up pull request runs the pin command and switches this repository to the shipped rules; it is listed in the design's Migration Plan.
