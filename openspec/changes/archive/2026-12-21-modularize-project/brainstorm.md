## Design Summary

The repository becomes a set of modules. A module is one folder, `modules/<name>/`, that holds its
code, its skills, its tests, its onboarding guide, a manifest (`module.json`) and a short `AGENTS.md`.
The manifest says what the module uses and what it offers. A check in `pnpm run check` fails when a
file belongs to no module, when code or skill text reaches into a module that is not declared as
used, when code reaches past another module's public entry, or when the declared uses form a cycle.

The modules, by layer (a module uses only modules it declares; the layers are how the declared list
is drawn, not a second rule):

| Layer | Module | What it is |
| --- | --- | --- |
| Foundation | `hook-runtime` | Host adapters, the handler interface, tool install, config and state |
| Foundation | `telemetry` | One API for sending harness events, and the event contract |
| Checks | `verify-gate` | Run the verify command on edit, ticked task and turn end |
| Checks | `hooked-rules` | The rule framework: rule files, delivery, pointer block, plug-in stop checks, a few generic rules |
| Checks | `commits` | Conventional Commits checker |
| Checks | `instruction-files` | Instruction-file checker |
| Workflow | `superspec-guards` | The scripts that enforce Superspec through hooks (finalize stop, writable-child guard) |
| Workflow | `planning` | Feature RFC, RFC breakdown, milestone breakdown, task publishing |
| Workflow | `execution` | The conductor, `task-run`, its hooked rules and stop check, the head-review proof |
| Onboarding | `onboarding` | Harness audit, Superspec setup, and one assembled setup guide per module |

Declared uses: `hook-runtime` → `telemetry`; `verify-gate` → `hook-runtime`, `telemetry`;
`hooked-rules`, `commits`, `instruction-files` → `hook-runtime`; `superspec-guards` →
`hooked-rules`, `hook-runtime`; `execution` → `superspec-guards`, `hooked-rules`, `hook-runtime`,
and Superspec itself (an outside dependency); `planning` → Superspec, optionally; `onboarding` →
every module.
`planning` and `execution` do not use each other: they share one written contract, the task file and
board format.

This change builds the structure and moves everything into it unchanged. The cuts that make the
target true (plug-in stop checks, the planning and execution contract, the telemetry API, the
assembled onboarding skill) are later changes; until then each existing crossing sits on a recorded
list that may only shrink. The repository's own machinery (`scripts/`, shared test helpers, tests
that span modules, `contracts/`, `openspec/`) is the repo group, not a module.

## Outcome

Outcome: ready
Authority: owner decisions of 2026-12-21, recorded under Key Decisions.
Assumptions:
- A marketplace entry may point at a nested folder — `claude plugin validate .` passed on a scratch
  marketplace whose `source` was `./modules/planning/skills/probe-skill` (experiment, 2026-12-21,
  scratch directory removed).
- `npx skills add` finds a skill nested under a module folder when no top-level `skills/` exists —
  `npx skills add <scratch repo> --list` listed `probe-skill` at
  `modules/planning/skills/probe-skill/SKILL.md` (experiment, 2026-12-21, scratch directory removed).
- OpenSpec specs cannot move into module folders — OpenSpec reads `openspec/specs/<capability>/`;
  modules claim specs by name instead.
- The Pages catalogs do not depend on the source layout — `scripts/skills/pages.mts` generates them
  and sets each entry's `path` itself.
- `docs/features.md` (added by pull request 203, 2026-12-21) lists every feature by kind of skill
  with the paths that implement it; it is the existing feature inventory to regroup by module.
- The repo's own tooling fixes the current paths and must change with the move —
  `scripts/skills/validate.mts:171` (`./skills/<name>`), `scripts/skills/new.mts`,
  `scripts/skills/pages.mts`, `scripts/build.mts`, `scripts/affected.mts`, `src/build.json`,
  `biome.json`, `package.json` (`harness:update`), and the specs that name those paths.
Constraints:
- `AGENTS.md`: skill folder, frontmatter and marketplace names stay identical; `skills/*/assets/` is
  generated and never edited by hand; a tool change bumps `tool.json` and runs `harness:update`;
  functions stay under the Biome complexity and length limits; tests never assert on wall-clock time.
- `AGENTS.md`: `src/conductor/` is not a harness tool (no `tool.json`, no version bump).
- `.agents/hooked-rules/repo-harness-event-contract.md`: the owner hears what a change to the
  harness event contract may break before it is acknowledged. This change moves three test files the
  guard fingerprints by path, so one acknowledgement is needed; no event, attribute or example
  changes, and nothing on the wire can break.
- `openspec/decision-policy.md`: a new dependency that only this design names is an Ask; this change
  adds none.
- Owner memory: a feature RFC's contracts stay directional; the contracts named here say what must
  cross a boundary and leave the form to the change that builds each one.

## Approach and alternatives

Chosen: one folder per module with a manifest, a nested `AGENTS.md` and generated boundary checks.
An agent working on a module opens one folder; path-based architecture tools need one pattern per
module; a new file has an obvious home.

Considered:

- **A manifest over the current flat tree.** Cheaper, and nothing moves. Rejected by the owner's
  question about agent convenience and architecture tools: each module would be four or five path
  patterns, and the structure would live only in the manifest.
- **Separate repositories or packages per layer.** The hardest boundaries, but release, catalog and
  verify machinery multiplies and a cross-module change needs coordinated releases.

## Key Decisions

- 2026-12-21, owner, on the reason: "It's hard to maintain the current structure as one big mess. I'm
  looking for a way how to make it more structured with clearly visible functionality I can analyze
  and verify."
- 2026-12-21, owner, on onboarding and day-to-day: "Onboarding skills - the skills what could be run
  to audit, setup and update repo harness or skills. Day-to-day skills - skills what work in the repo
  every day". And: "Can we aggregate all onboarding skills in one module so audit can propose
  onbarding and use the onboarding skills to install necessary modules." The reason given: "I would
  care more about adding a lot of unnecessary context to each agent run."
- 2026-12-21, owner, on telemetry: "Could be a standalone module what expose clear API for other
  modules to provide necessary stats."
- 2026-12-21, owner, on hooked rules: two layers, a "Hooked rules framework" that "could contains a
  few generic rules", and "Project execution hooked rules - set of rules what use the hooked rule
  framework but serve the porject execution logic. Should be activated when Project Execution module
  is actually activated on the target repo."
- 2026-12-21, owner, on planning and execution: "RFC skills should be able to work independently from
  the Project executions and vice versa." The shared task file and board format, the generic
  unattended mode and "execution runs whichever skill the board item names" were answered with
  "Sounds like exactly as a contract between the modules".
- 2026-12-21, owner, on the glue rule ("when module A uses module B, the glue lives in A, and B offers
  a named extension point. B never names A."): "Agree".
- 2026-12-21, owner, on Superspec and execution: "It's declared dependency. Project Executor should
  extend and specify Superspec behavior."
- 2026-12-21, owner, on the head-review proof: "It requires deterministic scripts, so it blongs to
  executions. Superspec are script free skills."
- 2026-12-21, owner, on installed repositories: "Don't care too much about them now. We can migrate
  them after the restructure."
- 2026-12-21, owner, on the folder layout and on an added module for the Superspec guards (ten
  modules with it): "yes to both."
- Touch points between modules are kept to the necessary ones (owner: "Can we minimize the touch
  points between the modules and keep only necessary ones").
- 2026-12-21, owner, on acknowledging the harness event contract after the three contract tests
  move (asked: "may I acknowledge the harness event contract once the files have moved?"): "Fine, go
  ahead."

## Work decisions

Design: detailed — two implementers could choose incompatible manifest fields, public-entry rules and check behavior from the summary alone.

Planning: detailed — `openspec/decision-policy.md` has no tasks-only opt-in row.

Execution: direct — the move from 2.2 to 4.4 is one sequential stretch with shared edits to `package.json`, the manifests and the repo scripts, so the write scopes are not disjoint, and this repository allows only one writing child at a time.

## Review mode

Mode: per-artifact
Source: criteria
- Downstream cost: fails — the manifest fields and the module assignment decide every later move and every later cut.
- Reversible: unsure — the move changes the marketplace `source` paths that git-marketplace installs read.
- No staged review required: holds — the planned work reaches no Ask or Stop row: no new dependency and no contract change.

## Decided without you

- Review mode: per-artifact, by the criteria.
- Scope: this change builds the structure, the manifests, the checks and the move, with no behavior
  change in any shipped tool or skill. The cuts are later changes, in the order the owner saw
  (hooked rules, planning and execution, telemetry, onboarding, then migration of installed repos).
- The boundary check is a repo script with no new dependency. The layout is path-based so that
  Semgrep or a similar tool can be added later; adding one is an Ask under the decision policy.
- Three specs describe this repository's own setup, not a shipped module (`superspec-ship-proof`,
  `superspec-migration-proof`, `unattended-run-setup`); with the build, release and test specs they
  belong to a `repo` group that is not a module.
- `src/shared/` goes to `hook-runtime` as its public entry, except the telemetry files, which go to
  `telemetry`; `hook-runtime` uses `telemetry`, as its install and session-start code does today.
- The move is not a breaking change (`refactor:`): the marketplace file moves in the same commit,
  and the catalogs and `npx skills add` work with nested paths.
- Proposal review, round 1: 0 critical, 3 high, 6 low; all accepted and fixed. Design review,
  round 1: 0 critical, 5 high, 6 low; all accepted and fixed.
- Reviewer: openai/gpt-6.3-astra for planning reviews (owner instruction: "Run only 1 reviewer for
  both files. Use Astra for that"). From round 2 on, one reviewer reads the proposal and the design
  together.
- Planning review, round 2 (proposal and design): 0 critical, 3 high, 2 low; all accepted and fixed.
- Planning review, round 3: 0 critical, 1 high, 3 low; all accepted and fixed.
- Planning review, round 4: 0 critical, 0 high, 2 low, both fixed; the review of the proposal and
  the design ended clean after 4 rounds.
- Links between skills keep their published sibling form and are checked against that layout; the
  layer of a module is shown on the map and not checked, as agreed with the owner.
- The per-tool list of copied files stays explicit, as in `src/build.json` today, and moves into the
  manifests; the build adds only the rule that a listed file comes from a used module.
- Specs step layout: tool source at `modules/<module>/src/<tool>/`, shared code at
  `modules/<module>/api/lib/`, the copy list as `tools.<tool>.copy` in the manifest, the check and map
  as `node scripts/modules.mts check|map`, the crossings list at `modules/crossings.json`, the map at
  `docs/modules.md`. The scaffolder takes a required `--module` flag rather than a new positional
  argument, so an old call fails clearly. `offers.api` is the complete list of importable files.
- A capability that an open change adds counts as existing for the spec-owner rule, so this change's
  two new specs can be claimed before archive.
- A complexity override in `biome.json` moves with its file and counts as the same entry.
- Specs review, round 1: 2 critical, 7 high, 3 low; all accepted and fixed. The catalog delta went
  back to path changes only. The purpose paragraphs of `harness-source-build` and `node-test-suites`
  sit outside requirement blocks, so the tasks update them at archive.
- Specs review, round 2: 2 critical, 3 high, 2 low; all accepted and fixed. A test belongs to a module
  when it uses only that module's code, offered `api/` files and built assets of used modules, so the
  verify-gate tests that run the built hook runtime stay in `verify-gate`. The import rule covers
  literal static imports, re-exports and literal dynamic imports; computed loads are covered by test
  placement. A one-module helper goes to the module's `tests/support/`, unit or integration.
- Specs review, round 3: 1 critical, 2 high, 1 low; all accepted and fixed. The verify gate now
  selects the boundary check for any path under a spec folder (live or an active change's), not only
  for added or removed folders: the check is cheap, and path-based selection lets the pass record
  catch every change against its snapshot.
- Specs review, round 4: 0 critical, 0 high, 0 low; the specs review ended clean after 4 rounds.
- Tasks: the check is tested on fixture trees, and every module moves in one step with the repo
  tooling, instead of one module per commit: the tooling reads one layout, and supporting both
  would be throwaway code. Design D9 updated.
- Planning: detailed, because the decision policy has no tasks-only opt-in row.
- Harness event contract: the owner was told on 2026-12-21, in the report of the proposal and design,
  that three contract tests move and nothing on the wire changes; task 3.7 still asks for the
  owner's agreement before acknowledging, as the rule requires.
- Tasks review, round 1: 0 critical, 10 high, 3 low; all accepted and fixed. Test placement now
  follows the tests' real dependencies (`session-timing` and `claude-checkout` to `hooked-rules`,
  `ledger-worktree` to `verify-gate`, `delivery` cross-module with its two helpers); design D2
  updated.
- Tasks review, round 2: 0 critical, 3 high, 3 low; all accepted and fixed. Tools a helper installs
  count as loads, so `claude-checkout`, `claude-signals` and `schema-paths` stay cross-module.
- Tasks review, round 3: 0 critical, 1 high, 1 low; all accepted and fixed.
- Tasks review, round 4: 0 critical, 0 high, 0 low; the tasks review ended clean after 4 rounds.
- Plan review, round 1: 4 critical, 8 high, 4 low; all accepted and fixed. The owner's agreement to
  the contract acknowledgement is asked before the move starts, because the verify gate blocks turn
  end during the move and no question can wait inside it.
- Plan review, round 2: 1 critical, 3 high, 2 low; all accepted and fixed. Each module also gets a
  `CLAUDE.md` importing its `AGENTS.md` and a line in the root node map, which the installed
  instruction-file check requires; `module-structure` says so. The crossings list must exist in
  every normal check, so deleting it cannot reset the baseline.
- Plan review, round 3: 0 critical, 1 high, 1 low; all accepted and fixed.
- Plan review, round 4: 0 critical, 0 high, 0 low; the plan review ended clean after 4 rounds.
- Execution: direct, by the delegation test.
- Reviewer: claude-opus-5-5 at medium effort for apply reviews (owner instruction: "use Opus medium
  for review.").

- Apply, whole-branch review: round 1, head 3359e71, 0 critical, 0 high, 3 low; the loop ended
  at round 1. Deferred lows: the verify selection does not rerun the boundary check when the
  checker's own files change (CI runs it); a nested template literal can hide a later import from
  the import scanner; a percent-encoded link target is not decoded before its existence check.
- Apply: the harness event contract was acknowledged twice for path changes of the move (the
  contract test paths, and the test path named in the `harness.tools` rule text). No event,
  attribute, type or value changed, so stored events and the agent-stats parser are unaffected;
  the owner agreed to acknowledging the move's path changes on 2026-12-21.
- Apply: tests that the move and the version bumps had left stale were fixed (version literals in
  the commits and instruction-files CLI tests, the run-mark reference path, the task-run link
  test now resolving the published layout, the seeded instruction-file test copying the module
  node files).

- Head review, round 1: 0 critical, 0 high, 3 low; the review ended clean. Two lows fixed: the
  Workflow step in `AGENTS.md` now says to run `node scripts/modules.mts map` after adding a skill,
  and a test comment names the moved install-cli test. One low not taken: the crossing from
  `task-run/references/item-run.md` to the conductor's trust section keeps "planning and execution
  contract" as its remover, because that change redefines the planning-item run this file
  describes.

## Open Questions

- None for the owner. The exact manifest fields and the form of each cross-module contract are left
  to the specs step and to the later changes.
