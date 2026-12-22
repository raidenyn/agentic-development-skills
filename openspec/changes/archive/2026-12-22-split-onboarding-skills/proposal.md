## Why

Every `agent-harness-*` skill mixes install, update and remove steps with the explanation an agent needs
while it works, so every run that loads one of them also loads setup text it does not use. The owner
asked for setup to live in one module, so the audit can propose what to set up and hand it to the
onboarding skill, and to keep unneeded context out of each agent run. The split also removes the three
`assembled onboarding skill` boundary crossings left from the module restructure.

## What Changes

**New `harness-setup` skill**
- From: each `agent-harness-*` skill has its own Onboard, Update and Remove sections and ships its tool under `assets/<tool>/`.
- To: `modules/onboarding/skills/harness-setup/` holds a reference per module (hook-runtime, verify-gate, hooked-rules, commits, instruction-files, telemetry), in install order, with Onboard, Update and Remove where they apply (telemetry has no tool, so Onboard only), and ships the five harness tools under `assets/<tool>/`.
- Reason: setup text loads only when someone sets up; one description in context instead of setup triggers in six.
- Impact: **breaking** for users who ran `install` or `update` from an `agent-harness-*` skill folder; they install `harness-setup` for that.

**Day-to-day `agent-harness-*` skills**
- From: setup sections, setup triggers in the description, and the tool's `assets/`.
- To: the same names, holding only what an agent needs in a repository already set up; no `assets/` and no setup triggers. No setup step stays in them, and the day-to-day lines that named a skill of a module the skill does not use (hook-runtime naming `agent-harness-verify-gate`, telemetry naming the hook-runtime and verify-gate skills) are reworded.
- Boundary: what moves to `harness-setup` is the install, update and remove commands, the steps that choose the first settings, and the steps that wire CI and git hooks. What stays in the day-to-day skill is every settings reference (the commits settings table becomes a `## Config` section), the `check` and `lint` commands, notice and output explanations, telemetry's machine Host wiring, the untrusted-checkout warning (kept in each skill, and also in `harness-setup`), and the wiring that comes with enabling a shipped rule (the hooked-rules `references/head-review.md` CLI call and workflow, the function-size template). Day-to-day skills do not name `harness-setup`, which would cross a boundary; where a reader needs it they say in words that setup and updates come from the onboarding module. Tool messages and rule files may name it, since they are not skill text.
- Impact: smaller skills; exactly the three `assembled onboarding skill` crossings leave `modules/crossings.json`. The crossings owned by other changes stay: `agent-harness-hooked-rules` → `task-run` (hooked-rules plug-in stops) and telemetry `references/metrics.md` → `agent-harness-verify-gate` (telemetry API).

**Build of a tool into another module's skill**
- From: a tool's `module.json` entry must name a skill of the tool's own module.
- To: it may name a skill of a module that lists the tool's module in `uses`; paths hard-coded to the old skills are derived from the manifests.
- Impact: internal; `dist/skills/harness-setup/assets/<tool>/` replaces `dist/skills/agent-harness-<tool>/assets/<tool>/` in built releases. Pinning older releases keeps working.

**Audit hand-off**
- From: `harness-audit` ends with a report.
- To: the checklist and the report stay as they are, and the audit stays read-only. After the report, one final step lists the harness modules this skill set publishes (set up through `harness-setup` and `superspec-setup`) that would cover the report's TODOs and, when the user picks some, hands off to `harness-setup` and `superspec-setup`, which do the installing. The step maps each offered module to the TODO IDs it covers; picking a module is a separate choice that neither changes nor replaces a TODO's variants. The checklist items still name no concrete tool, and the tool-research step's two or three variants are unchanged; a module is offered in that final step, not as a variant.
- Out of scope: #25 (outline of a later milestone) keeps naming the fixing skill per finding, the placement test, the outdated-copy report and the rename of `harness-audit`.
- `harness-audit` stays under about 500 lines; the module map goes to a reference if needed.
- `harness-setup` and the audit name other skills and their sections in words and never link into another skill folder, since the link rule counts any such link as a crossing (telemetry's moved Onboard names `references/events.md` of `agent-harness-telemetry` in words).

**Tool messages and rules**
- The hooked-rules and verify-gate tools name `harness-setup` where they tell the user to install or update the hook runtime first (`NO_RUNTIME` in both CLIs, `RUNTIME_OLD` in hooked-rules); `RUNTIME_OLD` keeps naming `hook-runtime 0.8.0` and adds that it is updated with the `harness-setup` skill. Both tools get a version bump.
- The shipped rule `harness-read-only` and the repo rule `repo-harness-tools` also fire on the `harness-setup` skill.

## Capabilities

### New Capabilities

- `harness-setup-skill`: the `harness-setup` skill — its place, its per-module references, the assets it ships, the install order and the split of setup text out of the day-to-day skills.

### Modified Capabilities

- `harness-source-build`: a tool may build into a skill of a module that uses the tool's module; built asset paths move to `harness-setup`.
- `harness-tool-install`: the tools are published under `harness-setup`; install and update run from that skill; the tool messages name it.
- `commit-validation`: the commits tool ships in `harness-setup`, not in `agent-harness-commits`; the hook line, PR-title workflow and CI wiring move to its setup reference; the settings stay in the day-to-day skill.
- `instruction-file-check`: Onboard, Update and Remove move from `agent-harness-instruction-files` to `harness-setup`; the settings and `lint` stay.
- `telemetry-guidance`: the onboarding steps move to `harness-setup`; the day-to-day skill names neither the hook-runtime nor the verify-gate skill; the Telemetry sections of `agent-harness-hook-runtime` and `agent-harness-verify-gate` name `agent-harness-telemetry` for host wiring and metric definitions, no longer for onboarding.
- `hooked-rules-delivery`: built rules path moves; `harness-read-only` fires on `harness-setup` too.
- `harness-audit-checklist`: a final step after the read-only report offers modules and hands off to the onboarding skills.
- `module-structure`: tools of the check and foundation modules name `harness-setup` as their skill; onboarding owns the new skill.
- `node-test-suites`, `code-quality-checks`, `skill-release-pipeline`, `skill-distribution-catalogs`: scenarios that name `dist/skills/agent-harness-<tool>/assets/` now name `dist/skills/harness-setup/assets/`.

## Impact

- New: `modules/onboarding/skills/harness-setup/` (SKILL.md, references), its marketplace entry and README row.
- Changed: the six `agent-harness-*` `SKILL.md` files, `harness-audit`, `modules/*/module.json` of the five tool modules, `modules/onboarding/module.json` (owns the new spec; its description names harness tool setup, repeated by hand in the root `AGENTS.md` module line), `modules/crossings.json`, module `AGENTS.md` blocks, `scripts/build.mts`, `scripts/affected.mts`, the hooked-rules and verify-gate CLIs and `tool.json` versions, `modules/hooked-rules/rules/harness-read-only.md`, `.agents/hooked-rules/repo-harness-tools.md`, README.
- Tests: every test that names an `agent-harness-*` assets path, a setup section or an install hint, among them `tests/support/assets.mts`, `scripts/{build,affected,verify,harness-pin}.test.mts`, `tests/integrations/scripts/{verify,publish-built,harness-pin,skills}.test.mts`, `modules/commits/tests/unit/agent-harness-commits.test.mts`, `modules/instruction-files/tests/unit/agent-harness-instruction-files.test.mts` and `modules/hooked-rules/tests/integration/cli.test.mts`.
- Not changed: `.agents/harness/` (pinned release), `scripts/harness-pin.mts`, `project-conductor`, `skill-authoring`, `superspec-setup`.
- Release: major (`!` in the PR title).
