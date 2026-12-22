## Why

Every harness tool exists three times on `main`: TypeScript source, compiled `.mjs` inside each skill folder, and an installed copy under `.agents/harness/` that is rebuilt on every tool change. An agent that searches for a function finds three hits, and a tool change carries its diff three times. The skill template and two documents sit outside any module, and rules that fit any repository are kept as files of this one. The module split (#204) gave every skill and tool an owner; this change gives the files around the modules the same clarity: `main` holds source, a release holds the built skills, and this repository runs a named release of its own tools.

## What Changes

**Build output**
- From: compiled tools are committed under `modules/<module>/skills/<skill>/assets/<tool>/`, and `build:check` fails on drift.
- To: the build writes complete skills to a gitignored `dist/skills/<skill>/`; no compiled file is tracked.
- Reason: source and executable files must be impossible to confuse.
- Impact: non-breaking for users; the integration test command and `pnpm run check` build first.

**Release**
- From: the published marketplace points each plugin at a source folder in the release tag.
- To: the release job commits the built skills on no branch, tags that commit `dist-v<version>` right after the release tag is pushed, and the marketplace points at it. The built tag is made once and never moved, and Pages does not deploy a release whose built tag is missing. **BREAKING** for the release pipeline's rule that the release tag is its only new tag.
- Reason: the built files must be in a commit, and not on `main`.
- Impact: users install and update as before; the generated marketplace names a different ref and path.

**Installed harness**
- From: `.agents/harness/` is refreshed by `pnpm run harness:update` after each tool change, and a test requires it to match the assets byte for byte.
- To: it is an installed release. A command installs a named release and records it; CI fails when the copy differs from the recorded release. No hook blocks an edit of the copy; an edit is detected afterwards. The copy itself is not changed here: the first pin needs the first release with a built tag and is a follow-up pull request.
- Reason: the tools that guard this repository must not change with the branch they guard.
- Impact: a tool change that this repository's own hooks need takes two steps: release, then update the pin.

**Skill authoring**
- New module `skill-authoring` with a skill and a tool that create a skill and check skills against the conventions in any repository.
- `template/` is removed; `scripts/skills.mts new` and `validate` keep the parts about this repository and import the convention checks, the template and the frontmatter reader from the module, so each exists once. **BREAKING** for this repository's own skills: `validate` refuses frontmatter outside the reader's forms, such as a multi-line description.

**Documents**
- `docs/modules.md` and `docs/features.md` are removed, with the requirements that demand them. Each module's generated `AGENTS.md` block and the root `AGENTS.md` list remain the map.

**Rules**
- New: the `hooked-rules` tool ships generic rules; a repository enables each by name in its `hooked-rules` settings, and its own file with the same name wins.
- New: a module writes a shipped rule in its own `rules/` folder, and the build collects it into the tool.
- This repository's own rule files are not changed here. It switches to the shipped rules in the follow-up that pins the first release, because its installed tools must first know them.

**Formatting**
- From: Biome checks code; skill and rule Markdown is skipped.
- To: Biome also formats Markdown, with frontmatter and fenced code left as written, except files whose exact layout a program reads.
- Reason: the owner wants one format for every Markdown file and no further tool.
- Impact: a one-time change of layout in many files; an edit of a Markdown file is now checked.

**Not changed:** where tests live (the tests under `tests/` are cross-module by the existing rule), `scripts/harness-contract.mts`, `scripts/project-ready.mts`, tool behavior other than the new rule source, and the harness event contract.

## Capabilities

### New Capabilities
- `skill-authoring`: the skill and tool that create a skill from the template and check skill folders against the conventions.
- `harness-release-pin`: installing a named release of the tools into a repository, the record of that release, and the check that the copy equals it.

### Modified Capabilities
- `harness-source-build`: the output goes to `dist/skills/<skill>/` as complete skills, is not committed, and the drift check is removed; rule files are collected into the `hooked-rules` tool.
- `harness-tool-install`: published assets come from the built skills; the parity requirement is removed; this repository is onboarded from a release.
- `skill-distribution-catalogs`: both catalogs are built from the built skills, and the marketplace points at the built tag.
- `skill-release-pipeline`: the release pushes the built tag after the release tag.
- `openspec-stop-reminder`: the `hooked-rules` settings accept the key `rules` next to `stops`.
- `repo-script-tooling`: `validate` and `new` take the convention checks, the template and the frontmatter reader from the `skill-authoring` module; the missing-copy hint no longer names `harness:update`.
- `node-test-suites`: integration tests read the built form from `dist/` and their command builds it first; unit tests never read it.
- `module-structure`: an eleventh module, the `rules/` folder, no `template/` in the repo group, no generated `docs/modules.md`, no feature inventory.
- `node-package-management`: `yaml` is needed by `build-pages`, not by `validate`.
- `code-quality-checks`: lint and format cover Markdown; the full check builds instead of checking drift, and the verify command's path rules follow the new layout.
- `hooked-rules-delivery`: shipped rules and the `rules` settings key.

## Impact

- **Build and release:** `scripts/build.mts`, `scripts/skills/pages.mts`, `.releaserc.json`, `.github/workflows/release.yml`, `scripts/pages-release.mts`.
- **Tools:** `hooked-rules` (rule source, settings key), new `skill-authoring`; both get a version in `tool.json`.
- **Repository setup:** `.agents/hooked-rules/repo-harness-tools.md`, `.gitignore`, `.sembleignore`, `package.json`, `biome.json`, `tsconfig.json`, `.github/workflows/validate.yml`.
- **Modules:** new `modules/skill-authoring/`; `rules/` folders in `hooked-rules`, `commits`, `superspec-guards` and `execution`; every `module.json` that gains a `uses` entry.
- **Removed:** `template/`, `docs/`, every tracked file under `modules/*/skills/*/assets/`, `tests/integrations/build/vendored.test.mts`, the `harness:update` and `build:check` scripts.
- **Docs:** `README.md`, root and module `AGENTS.md`.
- **Users:** none until the next release; then the marketplace entry of each plugin names the built tag.
