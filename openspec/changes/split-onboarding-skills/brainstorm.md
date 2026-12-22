## Design Summary

Separate the text that audits, installs, updates and removes a module from the text an agent needs while
it works in a repository that is already set up. Setup text moves to the `onboarding` module; each
module's day-to-day skill keeps only its working explanation. The audit proposes what to set up and hands
off to the onboarding skill(s) to install it. The three crossings marked `assembled onboarding skill` in
`modules/crossings.json` go away, and `harness-audit` drops under 500 lines.

The shape of the onboarding skills (how many, their names, which ships each tool's `assets/`) is open: it
changes what users install, so the owner decides it (issue #206, "ask the owner about any that changes what
users install or the name of a skill").

## Outcome

Outcome: awaiting-owner
Authority: issue #206 "Started by the owner on 2026-12-22 … ask the owner about any that changes what users install or the name of a skill"; owner's Key Decisions of `openspec/changes/archive/2026-12-21-modularize-project/brainstorm.md` (2026-12-21).
Assumptions:
- Every `agent-harness-*` skill carries its own `## Onboard`, `## Update` and `## Remove` sections, run from `<skill>/assets/<tool>/` — observed in `modules/verify-gate/skills/agent-harness-verify-gate/SKILL.md` and `modules/hook-runtime/skills/agent-harness-hook-runtime/SKILL.md`.
- The build places a tool's assets under the skill named by `tools.<tool>.skill` in `module.json` (`scripts/build.mts`), and `scripts/harness-pin.mts` finds a tool by the `tool.json` inside any `skills/<skill>/assets/<tool>/`, so moving the assets to another skill needs a manifest change but no pin change.
- The three `assembled onboarding skill` crossings are the Onboard steps naming another module's skill (hook-runtime → verify-gate, telemetry → hook-runtime, telemetry → verify-gate) — observed in `modules/crossings.json`.
Constraints: AGENTS.md Conventions (names, 500-line guide, marketplace entry per skill); module boundaries (`pnpm run check:modules`); onboarding uses every module (`modules/onboarding/module.json`).
awaiting-owner: the number and names of the onboarding skills, whether the existing `agent-harness-*` names stay, and which skill ships each tool's `assets/`. See Open Questions.

## Approach and alternatives

Pending the owner's answer. Candidates:

- **A. One onboarding skill (recommended).** A new `harness-setup` skill in `modules/onboarding/` with one reference per module (`references/<module>.md`: Onboard, Update, Remove, in install order) and every tool's `assets/`. Existing `agent-harness-*` names stay as the day-to-day skills, without setup sections and without assets. `harness-audit` proposes modules and links to `harness-setup`. One description in every agent's context instead of one per tool; users who installed `agent-harness-verify-gate` for setup must also install `harness-setup`.
- **B. One onboarding skill per tool.** `agent-harness-<tool>-setup` skills in `modules/onboarding/`, each shipping its tool's assets; day-to-day names stay. Finer install, but eight more skill descriptions and names.
- **C. Keep the names, move only text.** Setup sections become references inside each day-to-day skill; assets stay. No install change, but the cross-module Onboard links stay unless rewritten, and the issue's "onboarding skills live in one module" is not met.

## Key Decisions

- 2026-12-21, owner (modularize-project brainstorm): "Can we aggregate all onboarding skills in one module so audit can propose onbarding and use the onboarding skills to install necessary modules." Reason: "I would care more about adding a lot of unnecessary context to each agent run."

## Work decisions

Pending the owner's answer.

## Review mode

Pending the owner's answer.

## Decided without you

- Reviewer: claudeAgent/claude-opus-5-5#medium for planning reviews (conductor instruction: "Use claudeAgent/claude-opus-5-5#medium for review.")

## Open Questions

See Questions to the owner.

## Questions to the owner

### 2026-12-22: Shape of the onboarding skills

Issue #206 leaves open three points that change what users install. Which shape should the split take?

- **A (recommended): one new `harness-setup` skill** in `modules/onboarding/`, with a reference per module (Onboard, Update, Remove) and every tool's `assets/`. The existing `agent-harness-*` names stay as day-to-day skills, with no setup text and no assets. Least context per run (one extra description); a repo that sets up or updates a tool must install `harness-setup`.
- **B: one setup skill per tool** (`agent-harness-<tool>-setup`) in `modules/onboarding/`, each with its tool's assets; day-to-day names stay. Install only what you need, but about eight more skill names and descriptions.
- **C: keep every skill and its assets**, moving setup text into references inside each skill. Nothing changes for users, but setup does not live in one module and the cross-module links stay.
