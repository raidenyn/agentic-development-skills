# Rows check

Each item of #113's lists V, F and W, with its row in `openspec/superspec-updates/2026-12-02-1469308.md`. A "-" answer
means no question was asked (migrate asks none for a plan row or a `kept` rule left alone).

| List item | Report row (source file) | Kind | Destination | Owner's answer |
|---|---|---|---|---|
| V-schema | schema.yaml | taken from the fork | openspec/schemas/superspec/schema.yaml | - |
| V-integration | INTEGRATION.md | taken from the fork | openspec/schemas/superspec/INTEGRATION.md | - |
| V-readme | README.md | taken from the fork | openspec/schemas/superspec/README.md | - |
| V-template-apply | templates/apply.md | taken from the fork | openspec/schemas/superspec/templates/apply.md | - |
| V-template-brainstorm | templates/brainstorm.md | taken from the fork | openspec/schemas/superspec/templates/brainstorm.md | - |
| V-template-finalize | templates/finalize.md | taken from the fork | openspec/schemas/superspec/templates/finalize.md | - |
| V-template-tasks | templates/tasks.md | taken from the fork | openspec/schemas/superspec/templates/tasks.md | - |
| V-template-verify | templates/verify.md | taken from the fork | openspec/schemas/superspec/templates/verify.md | - |
| V-stamp | .superspec-source.yaml | taken from the fork | openspec/schemas/superspec/.superspec-source.yaml | - |
| (plan, not in V) | templates/design.md, plan.md, proposal.md, spec.md | `unchanged`, no row by migrate's rule | unchanged | - |
| F `.agents/hooked-rules/repo-superspec-finalize.md` | same | duplicate | openspec/schemas/superspec/schema.yaml (rule kept as pointer) | Keep as a pointer |
| F `AGENTS.md` pointer line | AGENTS.md | duplicate | .agents/hooked-rules/repo-superspec-finalize.md | - (follows Q1) |
| F `.agents/harness.json` stop | .agents/harness.json | kept | .agents/harness.json | - |
| F `openspec/config.yaml` | openspec/config.yaml | kept | openspec/config.yaml | - |
| F `repo-commit-types.md` | same | kept | same | - |
| F `repo-function-size.md` | same | kept | same | - |
| F `repo-search-first.md` | same | kept | same | - |
| F `repo-push-verified.md` | same | kept | same | - |
| F `openspec/specs/hooked-rules-delivery/spec.md` | same | placement | this change's delta `specs/hooked-rules-delivery/spec.md` | - (follows Q1) |
| F `openspec/specs/openspec-stop-reminder/spec.md` | same | kept | same | Stays: tool text (Recommended) |
| F `superspec-onboarding` spec | same | kept | same | - |
| F `superspec-migration` spec | same | kept | same | - |
| F `superspec-ship-proof` spec | same | kept | same | - |
| W-main-checkout | schema.yaml (W-main-checkout) | taken from the fork | openspec/schemas/superspec/schema.yaml | - |
| W-pull | schema.yaml (W-pull) | taken from the fork | openspec/schemas/superspec/schema.yaml | - |
| W-worktree-cleanup | schema.yaml (W-worktree-cleanup) | taken from the fork | openspec/schemas/superspec/schema.yaml | - |
| W-merge-locally | schema.yaml (W-merge-locally) | taken from the fork | openspec/schemas/superspec/schema.yaml | - |
| (B, asked) B-archive-in-pr | (owner preference, no file) B-archive-in-pr | placement | openspec/schemas/superspec/schema.yaml | Schema already holds it (Recommended) |
| (found in the run) reminder template line | skills/superspec-setup/references/superspec-reminder.md | duplicate | openspec/schemas/superspec/schema.yaml | Drop the line (Recommended) |

No item of V, F or W is missing, and none is marked "later".
