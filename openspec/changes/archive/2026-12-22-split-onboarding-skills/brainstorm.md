## Design Summary

Separate the text that installs, updates and removes a harness tool from the text an agent needs while it
works in a repository that is already set up. A new skill, `harness-setup`, in `modules/onboarding/`
holds one reference per module (Onboard, Update, Remove, in install order) and ships every harness
tool's `assets/`. The `agent-harness-*` skills keep their names and become day-to-day skills: no setup
sections, no setup triggers in their descriptions, and no `assets/`. `harness-audit` ends with a step
that maps its TODOs to modules and hands off to `harness-setup` and `superspec-setup` to install what the
user picks. The three crossings marked `assembled onboarding skill` in `modules/crossings.json` go away,
because no foundation or check module names another module's skill for setup any more.

## Outcome

Outcome: ready
Authority: owner answer in this thread on 2026-12-22, recorded under Key Decisions and Questions to the owner; issue #206 (task file) "Started by the owner on 2026-12-22 … settle them in the design, and ask the owner about any that changes what users install or the name of a skill".
Assumptions:
- Every `agent-harness-*` skill carries its own `## Onboard`, `## Update` and `## Remove` sections run from `<skill>/assets/<tool>/` (telemetry: `## Onboard a repository`, no tool) — observed in the six `modules/*/skills/agent-harness-*/SKILL.md`.
- The build requires a tool's skill to sit in the tool's own module: `toolPlan` in `scripts/build.mts` throws `tool <t> names skill <s>, which modules/<m>/skills/ does not hold`. So moving the assets needs a build change; the manifest schema (`scripts/modules/manifest.mts`) only checks that `skill` is a string.
- `scripts/harness-pin.mts` finds a tool by the `tool.json` inside any `skills/<skill>/assets/<tool>/` of a release, so the pin needs no change and older releases still pin.
- The skill-text rule (`scripts/modules/skill-text.mts`) lets a skill name only skills of its own module or of a module it uses directly. `onboarding` uses every module, so `harness-setup` may name every `agent-harness-*` skill; a day-to-day skill naming `harness-setup` would be a new crossing, so day-to-day skills must not name it. Rule files (`modules/*/rules/`) are not scanned.
- The three `assembled onboarding skill` crossings are hook-runtime → verify-gate (its Onboard, and day-to-day lines 8 and 102 of its `SKILL.md`) and telemetry → hook-runtime and verify-gate (its Onboard and its Reference list) — observed in `modules/crossings.json` and those files. A crossing is per file and target, so the day-to-day mentions must be reworded too. The other two crossings in day-to-day files (hooked-rules → `task-run`, telemetry `references/metrics.md` → verify-gate) belong to other changes and stay.
- `harness-audit-checklist` requires the audit to stay read-only and its items to name no concrete tool — `openspec/specs/harness-audit-checklist/spec.md`. The hand-off is therefore a final step after the report, and the installing is done by the onboarding skills. #25 (open outline) keeps per-finding skill naming, the placement test and the rename.
- Paths are hard-coded to the old skills in `scripts/build.mts` (`RULES_DIR`), `scripts/affected.mts` (`COMMITS_CLI`, `/assets/hooked-rules/`), their tests, `tests/integrations/scripts/{verify,publish-built}.test.mts`, and in two tool messages ("install agent-harness-hook-runtime first" in the hooked-rules and verify-gate CLIs) — found by grep.
- The hooked rules `harness-read-only` (shipped) and `.agents/hooked-rules/repo-harness-tools.md` (repo) fire on reading an `agent-harness-*` skill; the install and update text moves to `harness-setup`, so they must fire on it too.
Constraints: AGENTS.md Conventions (names, "Use when" descriptions, marketplace entry per skill, README Skills table, about 500 lines per SKILL.md) and Node code rules (bump `tool.json` once per PR for a changed tool; never edit `dist/` or `.agents/harness/`; function size limits); module boundaries (`pnpm run check:modules`, `node scripts/modules.mts map` after a manifest change); release bump rule (`.agents/hooked-rules/repo-release-bump.md`: `!` is major, PR title at most 92 characters); memory "Docs: purpose over mechanics".

## Approach and alternatives

**Chosen (owner, option A): one `harness-setup` skill.** It lives in `modules/onboarding/skills/harness-setup/`: a short `SKILL.md` (when to use, install order, the shared update and remove rules, the trust warning) and `references/<module>.md` for `hook-runtime`, `verify-gate`, `hooked-rules`, `commits`, `instruction-files` and `telemetry`. The five tools' `module.json` entries name `skill: "harness-setup"`; the build accepts a tool's skill in the tool's module or in a module that lists the tool's module in `uses`. One extra description in every agent's context; setup text loads only when someone sets up.

Considered and not chosen by the owner:

- **B. One setup skill per tool** (`agent-harness-<tool>-setup`): finer install, about eight more names and descriptions in context.
- **C. Keep names and assets, move setup text into references per skill:** nothing changes for users, but setup does not live in one module and the crossings stay.

## Key Decisions

- 2026-12-21, owner (modularize-project brainstorm): "Can we aggregate all onboarding skills in one module so audit can propose onbarding and use the onboarding skills to install necessary modules." Reason: "I would care more about adding a lot of unnecessary context to each agent run."
- 2026-12-22, owner (this thread, answer to "Shape of the onboarding skills"): "A: one harness-setup (Recommended)".

## Work decisions

Design: detailed — two implementers could place the build rule, the reference layout and the hand-off from the audit in incompatible ways.
Planning: detailed — the decision policy has no tasks-only row, and tasks 2.3 to 3.2 depend on their order and shared commits.
Execution: direct — the tasks share the manifests, the marketplace file and the skill texts and build on each other in order, so no split has disjoint write scopes.

## Review mode

Mode: per-artifact
Source: criteria
- Downstream cost: fails — the build rule and the skill layout shape every later file and spec delta.
- Reversible: fails — requirements are removed or renamed (setup sections leave the `agent-harness-*` skills) and users must install a new skill to set up or update: an install migration.
- No staged review required: holds — no Ask or Stop row of the decision policy covers the planned work once the owner has chosen the shape.

## Decided without you

- Reviewer: claudeAgent/claude-opus-5-5#medium for planning reviews (conductor instruction: "Use claudeAgent/claude-opus-5-5#medium for review.")
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (conductor instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Apply reviews: the whole-branch review ran as a T3 delegate on the review model, 2 rounds, clean (0 critical, 0 high); its 3 high findings and their fix are recorded in the executor's ledger, and its low findings are deferred.
- Head review: 1 round, reviewer claudeAgent/claude-opus-5-6#medium, clean (0 critical, 0 high, 8 low). Its low findings are deferred, as the round procedure allows for a clean round, and listed in the pull request: `references/commits.md` points at starting points that are in `commits.md` itself; "keep each body short" left `agent-harness-hooked-rules`; the install order gives two inaccurate reasons; only the hook-runtime and telemetry tests reject setup triggers in descriptions, and no test covers the marketplace copies; `collectRules` defaults `rulesDir` where the design made it required; `affected.test.mts` has no invalid or missing commits-manifest case; the five references repeat the shared update text; and the `opsx:` paragraph sits under `## Config` though it concerns rule-file `skills` entries.
- Review mode: per-artifact, by criteria (Reversible and Downstream cost fail).
- Planning reviews: proposal 3 rounds, clean; design 3 rounds, clean; their low findings are fixed. Specs 3 rounds, clean; its high findings also changed D2, D4, D5, D6 and D7 of the design; low findings fixed. Tasks 2 rounds, clean; low findings fixed. Plan 2 rounds, clean; low findings fixed. From the specs on, the reviews ran as T3 delegates on the review model, since the session's own agent tool cannot name that version.
- Only the six `agent-harness-*` skills are split. `project-conductor` (board onboarding is its day-to-day job) and `skill-authoring` (its tool is the everyday validator) keep their tools and text; `superspec-setup` is already an onboarding skill.
- The build rule: a tool's skill is in the tool's module or in a module that lists it in `uses`; hard-coded asset paths are derived from the manifests instead of renamed.
- Day-to-day skills do not name `harness-setup` (it would cross a boundary); they say "set up by the onboarding module" in words where needed, and `harness-setup` names them.
- The three tool messages that name `agent-harness-hook-runtime` as the thing to install or update (`NO_RUNTIME` in the hooked-rules and verify-gate CLIs, `RUNTIME_OLD` in hooked-rules) now name `harness-setup`; the hooked-rules and verify-gate tools get a version bump.
- `harness-setup` and `harness-setup:harness-setup` join the `skills` triggers of `harness-read-only` (hooked-rules tool bump) and of `.agents/hooked-rules/repo-harness-tools.md`.
- The pull request is breaking for users who ran `install` or `update` from an `agent-harness-*` skill folder: its title carries `!` (major release), and the README says to install `harness-setup` for setup and updates.

## Open Questions

None.

## Questions to the owner

### 2026-12-22: Shape of the onboarding skills

Issue #206 leaves open three points that change what users install. Which shape should the split take?

- **A (recommended): one new `harness-setup` skill** in `modules/onboarding/`, with a reference per module (Onboard, Update, Remove) and every tool's `assets/`. The existing `agent-harness-*` names stay as day-to-day skills, with no setup text and no assets. Least context per run (one extra description); a repo that sets up or updates a tool must install `harness-setup`.
- **B: one setup skill per tool** (`agent-harness-<tool>-setup`) in `modules/onboarding/`, each with its tool's assets; day-to-day names stay. Install only what you need, but about eight more skill names and descriptions.
- **C: keep every skill and its assets**, moving setup text into references inside each skill. Nothing changes for users, but setup does not live in one module and the cross-module links stay.

Answer (2026-12-22, attempt 2, in the thread): "A: one harness-setup (Recommended)".
