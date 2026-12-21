## Context

The repository publishes 14 skills and six tools from flat folders: `skills/<name>/`, `src/<tool>/`,
`src/shared/`, `tests/`, and 34 specs in `openspec/specs/`. Nothing groups them, and nothing says
what one part may use of another. The decisions this design builds on are recorded in
`brainstorm.md` (Key Decisions); this document adds what an implementer needs beyond them: the
assignment of every existing piece, the manifest, the check, and the target contracts between
modules.

How the parts reach into each other today:

- `src/hooked-rules/` holds the rule framework and, in the same handler, the conductor phase stop
  with its run-mark reader, the Superspec finalize stop, the writable-child guard, the conductor
  foreground check and the head-review proof. The stop names are a constant in the code.
- `task-run` and the `project-conductor` templates call `rfc-breakdown`, `milestone-breakdown` and
  `task-publishing` by name, and `task-run` checks that each holds an "In a conductor run" section.
  Those three skills carry such sections; `task-publishing` also names `task-run`.
- The decision policy that `superspec-setup` installs has "In a conductor run" rows that cite
  `task-run`.
- The telemetry sending code is in `src/shared/`, next to the install, config and state code, and is
  copied into the five harness tools; the telemetry skill is documentation only.
- Every `agent-harness-*` skill mixes install steps with the day-to-day explanation.

Constraints that shape the design (sources in `brainstorm.md`, Outcome):

- A tool ships as standalone `.mjs` files copied into a target repository, so one tool cannot import
  another at run time. Code shared between modules is copied in by the build.
- OpenSpec reads specs only from `openspec/specs/<capability>/`.
- Skill folder name, frontmatter `name` and marketplace `name` stay identical, and assets are
  generated, never edited.
- Each skill installs as its own plugin, so a link from one skill folder into another does not
  resolve in an installed copy.
- No new dependency.

## Goals / Non-Goals

**Goals:**

- Every skill, tool, test and spec belongs to exactly one module or to the repo group, and the
  assignment is checked.
- Each module states its scope, what it uses and what it offers, in a place an agent reads when it
  works there.
- A crossing that is not declared fails the check; today's crossings are listed and can only go down.
- The target dependencies and contracts are written down, so each later cut has a defined end state.

**Non-Goals:**

- Removing any existing crossing. The framework keeps its conductor and Superspec code in this
  change, and the execution skills keep naming the planning skills. Skill text changes only where
  it names a repository path that moves, such as a command run from this checkout; what it says
  stays. A link from one skill into another keeps its sibling form (D4, rule 6).
- Renaming a skill or a tool, or changing what one does.
- Splitting install steps out of the day-to-day skills, or assembling the onboarding skill.
- Migrating repositories that have the tools installed.
- Adding Semgrep or another architecture tool.

## Decisions

### D1. A module is a folder

```text
modules/<name>/
  module.json        the manifest (D3)
  AGENTS.md          scope, uses and offers in a few lines; generated parts marked
  CLAUDE.md          `@AGENTS.md`, as the instruction-file settings require; each module is
                     also listed in the root AGENTS.md node map
  api/               code other modules may import; absent when the module offers none
  src/               private code with its unit tests next to it
  skills/<skill>/    the module's published skills, assets included
  tests/unit/        unit tests that belong to no source file (today's scripts/skill-tests/)
  tests/integration/ integration tests of this module alone
  tests/support/     test helpers only this module's tests use
```

Stays at the top level, as the **repo group**, which is not a module:

- `openspec/`, `template/`, `.agents/`, `scripts/` (repo machinery).
- `contracts/`: file formats that cross a module boundary. A module claims the ones it owns.
- `tests/support/`: helpers that tests of more than one module use.
- `tests/integrations/`: the `scripts`, `build` and `bench` suites, and every test that exercises
  two modules together.
- `modules/repo.json`: the specs the repo group owns.

The repo group may import any module's code, private code included: it builds, tests and checks
them. No module imports from `scripts/`; any module's tests may import top-level `tests/support/`.

Alternatives, with the reasons, are in `brainstorm.md` (Approach and alternatives).

### D2. Assignment of what exists

| Module | Layer | Uses | Skills | Source today | Specs |
| --- | --- | --- | --- | --- | --- |
| `telemetry` | foundation | none | `agent-harness-telemetry` | `src/shared/lib/telemetry*.mts`, as `api/`; owns `contracts/harness-events/` | `harness-event-contract`, `telemetry-guidance` |
| `hook-runtime` | foundation | `telemetry` | `agent-harness-hook-runtime` | `src/hook-runtime/`; the rest of `src/shared/lib/`, as `api/` | `agent-hook-runtime`, `harness-tool-install` |
| `verify-gate` | checks | `hook-runtime`, `telemetry` | `agent-harness-verify-gate` | `src/verify-gate/` | `verify-gate-triggers`, `verify-run-events` |
| `hooked-rules` | checks | `hook-runtime` | `agent-harness-hooked-rules` | `src/hooked-rules/` | `hooked-rules-delivery` |
| `commits` | checks | `hook-runtime` | `agent-harness-commits` | `src/commits/` | `commit-validation` |
| `instruction-files` | checks | `hook-runtime` | `agent-harness-instruction-files` | `src/instruction-files/` | `instruction-file-check` |
| `superspec-guards` | workflow | `hooked-rules`, `hook-runtime` | none | none yet; its code is still inside `hooked-rules` | `openspec-stop-reminder`, `writable-child-guard` |
| `planning` | workflow | none | `feature-rfc`, `rfc-breakdown`, `milestone-breakdown`, `task-publishing` | none | `milestone-task-sizing` |
| `execution` | workflow | `superspec-guards`, `hooked-rules`, `hook-runtime` | `project-conductor`, `task-run` | `src/conductor/`, `tests/support/conductor/` | `conductor-workflow`, `conductor-rules`, `conductor-tick`, `conductor-phase-stop`, `board-onboarding`, `task-run-thread`, `head-review-coverage` |
| `onboarding` | onboarding | every module | `harness-audit`, `superspec-setup` | none | `harness-audit-checklist`, `superspec-onboarding`, `superspec-migration` |

`hook-runtime` uses `telemetry` because its install code writes the telemetry settings and its
session start reports the installed versions. `commits` and `instruction-files` use `hook-runtime`
for install, config and state only.

The repo group owns the specs about the repository's own machinery and about this repository itself:
`code-quality-checks`, `harness-source-build`, `node-package-management`, `node-test-suites`,
`repo-script-tooling`, `skill-distribution-catalogs`, `skill-release-pipeline`,
`commit-message-convention`, `board-ready-sync`, `unattended-run-setup`, `superspec-ship-proof`,
`superspec-migration-proof`, and the two new specs of this change.

Tests:

- A unit test next to its source moves with the source.
- `src/shared/lib/harness-contract.test.mts` tests the event contract against code of `verify-gate`
  and `hook-runtime`, so it is a cross-module test: it moves to the top-level tests, and the unit
  test list gains its folder.
- `tests/integrations/<tool>/` moves to that tool's module, `project-conductor` and `task-run` to
  `execution`, `superspec-setup` to `onboarding`. A test belongs to a module when it imports or loads
  only that module's code, offered `api/` files and built assets of modules it uses, and top-level
  `tests/support/`; running a used module's built tool, as the verify-gate contract test does, keeps
  it in the module. A test file in those folders that imports another module's private code, or
  exercises a module its module does not use, stays at the top level as a cross-module test (the final list, confirmed by scanning every test's imports, loads and the tools its helpers install during apply:
  `hook-runtime/opencode-adapter.test.mts`; `hook-runtime/claude-checkout.test.mts` and
  `hook-runtime/claude-signals.test.mts`, which install `verify-gate` through a helper;
  `hooked-rules/worktree.test.mts`; `hooked-rules/delivery.test.mts`, which reads `task-run` and
  onboarding files; `superspec-setup/schema-paths.test.mts`, which scans every skill). The tools a
  helper installs count as loads. By the same rule `hook-runtime/session-timing.test.mts` goes to
  `hooked-rules` and `hooked-rules/ledger-worktree.test.mts` to `verify-gate`.
- A helper or fixture in `tests/support/` that the tests of one module alone use, unit or
  integration, moves to that module's `tests/support/` (expected: `commit-cases.mts`, `instruction-snapshot.mts`, `lock-seen.mts`,
  `doc-fence.mts`, `conductor/` and the fixtures of one module; `regex-shape.mts`,
  `head-review-gate.mts` and `reject-after-arm.mts` stay, because top-level tests use them); the others stay. The tasks step fixes the list from the helpers' importers.
- `scripts/skill-tests/*.test.mts` go to `tests/unit/` of the module whose skill they test; the helper
  `telemetry-events.mts`, which only the telemetry content test imports, goes to
  `modules/telemetry/tests/support/`.

### D3. The manifest

`module.json` holds, at least:

- `name` and `layer` (`foundation`, `checks`, `workflow`, `onboarding`).
- `uses`: the modules this one may use, as in D2. An outside dependency such as Superspec is named
  in a separate list and is not checked.
- `offers`: what others may rely on: the `api/` entry, contract files under `contracts/`, and named
  extension points. This is the module's contract in one place.
- `specs`: the spec names it owns.
- `tools`: each tool it builds, the skill that ships it and the `api/` files copied into it, as
  `src/build.json` lists them today. This replaces `src/build.json`.
- `misplaced`: what sits in this module but belongs to another. An entry names a file, the target
  module and, when only part of the file is meant, a marker: a text that file contains today.

`misplaced` entries expected:

| In | Entry | Target |
| --- | --- | --- |
| `hooked-rules` | The files that implement `conductor-phase-stop` and `head-review-coverage`: `run-mark*.mts`, `foreground.mts`, `head-review*.mts` and their tests | `execution` |
| `hooked-rules` | The files that implement `writable-child-guard`: `children*.mts` and their tests | `superspec-guards` |
| `hooked-rules` | The stop code inside shared files, each by a marker of its own: the two predicate literals in `lib/stops-config.mts`, the predicate identifiers in `handler.mts`, the stop-line constants in `lib/deliver.mts` | `execution`, `superspec-guards` |
| `planning` | The three skills' "In a conductor run" sections, by that heading | `execution` |
| `onboarding` | `superspec-setup/references/decision-policy.md`, by "In a conductor run" | `execution` |

The tasks step fixes the file list from the four specs' requirements, and each marker from the
file as it is on the day of the move. The exact field names and
value shapes are the specs step's to fix. Skills are not listed in the manifest: a skill belongs to
the module whose `skills/` folder holds it.

`AGENTS.md` in a module holds a short hand-written scope and a generated block with uses and offers
from the manifest, the same way the hooked-rules pointer block is generated.

### D4. The boundary check

One repo script, run by `pnpm run check` and selected by `scripts/verify.mts` when a module file, a
manifest or a spec folder changes. It fails on:

1. A file under `modules/` outside a module folder (other than `repo.json`), or a module folder
   without a valid manifest.
2. A spec in `openspec/specs/` claimed by no module and not by the repo group, or claimed twice.
3. An import from one module into another that is not in `uses`.
4. An import into another module that does not target its `api/`.
5. A file in a skill folder, generated `assets/` excepted, that contains the name of a skill owned
   by another module not in `uses`. The name is matched as a whole word, hyphens counted as word
   characters.
6. A relative link from a skill folder to a file outside that folder, also when the target is in the
   same module. Such a link is written for the published layout, where every skill folder is a
   sibling (`../<skill>/...` from the skill's root), because the catalogs copy skill files
   unchanged. The check resolves it that way, to the named skill's folder wherever its module is,
   and a link whose target does not exist there fails outright and cannot be listed. The existing
   links are left as written.
7. A cycle in `uses`. The layer is not checked: it is how the map is drawn, as agreed.
8. A `misplaced` entry whose file, or whose text in that file, no longer exists.

Rules 3 and 4 cover every file of a module, tests included. They do not cover the repo group (D1).

Why a script and not a tool: the rules need the manifests, markdown and spec folders, which import
checkers do not read, and the decision policy makes a new dependency an Ask. The layout keeps every
boundary a single path pattern, so Semgrep rules can be generated from the manifests later.

### D5. Known crossings only shrink

One checked-in file lists every hit of rules 3 to 6 on the day of the move, each with the file, the
target and the later change that removes it. The check passes a listed crossing, fails on an
unlisted one, and fails on a listed one it no longer finds, so an entry is deleted in the change
that removes the crossing. The list is produced by running the check, after the paths in skill text
are updated, not by hand.

Shrink-only is checked against the base: the check reads the list and every manifest's `misplaced`
as they are at the verify base (`origin/main`, the merge base in CI) and fails when the working tree
has an entry the base lacks. A base without the list is the baseline, which is this change; from
then on an added or substituted entry fails, with no override: a new crossing is removed, or the
dependency is declared in `uses`, provided the declared uses stay free of cycles. This is the
pattern `biome.json` already uses for its complexity overrides.

What cannot be found by rules 3 to 6 is recorded as `misplaced` (D3) and guarded by rule 8.

The survey expects at least these on the list; the run decides:

| From | To | Rule | What |
| --- | --- | --- | --- |
| `hooked-rules` | `execution` | 5 | The skill names `task-run` |
| `execution` | `planning` | 5, 6 | `task-run` and the `project-conductor` templates name the three planning skills; `task-run` links into their folders |
| `planning` | `execution` | 5 | `task-publishing` names `task-run` |
| `execution` | `execution` | 6 | `task-run` links into the `project-conductor` folder |
| `hook-runtime` | `verify-gate` | 5 | The runtime skill names `agent-harness-verify-gate` |
| `telemetry` | `hook-runtime`, `verify-gate` | 5 | The telemetry skill names both skills |

`onboarding` naming any module's skill is a declared use, not a crossing.

### D6. The build follows the manifests

`scripts/build.mts` reads each module's `tools` and writes the assets under
`modules/<module>/skills/<skill>/assets/<tool>/`. It copies the `api/` files the tool's entry
lists and, as today, fails on an import of an `api/` file the entry does not list. New: it also
fails on a listed file from a module the tool's module does not reach through `uses`, directly or
through a used module (`commits` reaches the telemetry file its install code needs through
`hook-runtime`). A file from the tool's own module is always allowed. A copied file lands where a shared file lands today, `lib/<name>.mjs`, and an
import between two `api/` files of different modules is rewritten to the same-folder form, so the
built files keep their layout.

The generated header of every built file names its source path, and a few source comments name
moved paths, so every built `.mjs` changes once in header and comment lines only. The five tools
with a `tool.json` each get one version bump, which changes the version in the copied `tool.json`
and nothing else there, and `harness:update` refreshes this repository's installed copy. The
conductor has no version.

The skill validator, the scaffolder (`new` gains the module as an argument), the Pages builder and
the marketplace entries read `modules/*/skills/*`. The two published catalogs differ: the OpenCode
catalog copies each skill into a flat `opencode/<name>/` folder and keeps that layout, while the
Claude marketplace points each plugin at a path inside the release checkout, and that path becomes
`modules/<module>/skills/<name>`.

The harness event contract guard fingerprints its test files by path. Three of them move, so the
guard's file list and `contracts/harness-events/acknowledged.json` change, with one acknowledgement
whose note says the paths moved and no event changed. The repository's rule asks that the owner
hears what such a change may break before it is acknowledged: nothing on the wire changes.

### D7. Target dependencies and contracts

This is the direction for the later changes. Each contract says what must cross the boundary; its
form is decided by the change that builds it.

| User | Uses | Through |
| --- | --- | --- |
| Every module with a tool | `hook-runtime` | Install, config and state; for a handler, the handler interface and the config section per tool |
| `hook-runtime`, `verify-gate`, any module that reports | `telemetry` | One send API and the event contract in `contracts/harness-events/`; the telemetry skill stops naming its users |
| `superspec-guards`, `execution` | `hooked-rules` | Rule files, and a stop check registered by name: "is it open, and under which key". The framework keeps rule delivery, once-per-key records and locking |
| A rule or gate that needs a pass | `verify-gate` | The `verify-pass` proof, a file contract; no code import |
| `execution` | `superspec-guards` | Declared use; execution extends and specifies Superspec behavior |
| `execution` | Superspec | Outside dependency; execution adds its own decision-policy rows |
| `planning` | Superspec | Optional outside dependency: the review and decision policy when present |
| `planning` and `execution` | each other: none | One shared contract under `contracts/`: the task file and board format (issue keys, Status, Phase, Area). Planning skills get a generic unattended mode (who answers, who reviews, where to publish); execution runs the skill a board item names |
| `onboarding` | every module | Each module's onboarding guide, assembled by the build into one skill beside the audit |

The glue rule holds throughout: when A uses B, the glue lives in A, B offers a named extension point,
and B never names A.

### D8. The feature inventory follows the modules

`docs/features.md` lists what the repository implements, grouped today by kind of skill. This change
regroups it: one section per module in the order of D2, then the repo group, with every existing
feature row under the module that owns it and its paths updated. A row that describes a `misplaced`
part stays under the module that holds the code today and names the module it belongs to. The file
stays hand-written; the generated module map links to it and does not repeat it.

### D9. Order

Within this change: the check and its tests first, tested on fixture trees; then the move of every
module in one step, with the repo tooling switched in the same step, because the build, the
validator, the marketplace and the test runners read one layout and code that reads both would be
thrown away; then the list of known crossings from a run of the check, the generated map, the
regrouped feature inventory and the rest of the documentation. The move uses `git mv` and changes
only what the new paths require, so the history shows renames.

After this change, one change each: plug-in stop checks and the code moves out of `hooked-rules`;
the task and board contract and the unattended mode; the telemetry API; the assembled onboarding
skill; migration of installed repositories.

## Risks / Trade-offs

- [The move touches most files and conflicts with open work] → Land it when no other change is open
  against `skills/` or `src/`. The move changes only paths and specifiers, so git shows renames and
  a conflict is resolved by applying the other change at the new path.
- [A manual copy from `skills/<name>` reads the old path] → The README's install section names the
  new path. A git-based marketplace reads `.claude-plugin/marketplace.json`, which moves in the same
  commit; the Pages marketplace, the OpenCode catalog and `npx skills add` were checked to work with
  nested paths. Nothing installed breaks, so the commit type is `refactor:`.
- [Sixteen specs name moved paths] → Their deltas change the path and nothing else, with three
  exceptions that change a requirement: `harness-source-build` (the copy list moves into the
  manifests and gains the reachability rule), `repo-script-tooling` (`new` gains the module
  argument) and `code-quality-checks` (the new check joins the list, and the verify selection runs
  it when a spec file changes, where today an OpenSpec path selects nothing). Where a requirement only needs the skill, the delta names the skill and not its path,
  so the next move costs less.
- [The skill-name rule gives false hits, such as "task-run" inside "task-runner"] → Whole-word
  matching that counts a hyphen as a word character. A false hit that remains after the baseline is
  reworded, since the list takes no new entry.
- [The list of known crossings becomes permanent] → Each entry names the change that removes it, and
  the module map shows the count per module.
- [`superspec-guards` is a module with no code yet] → It owns two specs and `misplaced` entries point
  at it, so the target is visible and checked from the first day.
- [A link between skills resolves in the published catalog but not in the checkout] → Rule 6 checks
  its target against the published layout, and the catalog build's tests run on the moved tree
  before the list of known crossings is recorded.
- [Scripts that hard-code paths are missed] → `pnpm run check` runs the build check, the validator,
  the catalogs' tests and every test suite; the last task greps for the old path roots.

## Migration Plan

One pull request. Rollback is a revert: no installed repository reads the moved paths, and the
published catalogs are generated at release. The five tool version bumps reach installed
repositories only through their own `update`, and the built `.mjs` files differ only in header and
comment lines.

## Open Questions

None for the owner. Left to the specs step: the manifest's field names and shapes, the file name and
format of the list of known crossings, and the form of the generated module map. Left to the tasks
step: the file lists of the `misplaced` entries and of the module-only test helpers.
