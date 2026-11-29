## Verification Report: add-function-complexity-limit

### Summary

| Dimension    | Status |
|--------------|--------|
| Completeness | 21/21 tasks, 8 requirements |
| Correctness  | 8/8 requirements covered, 29/29 scenarios checked |
| Coherence    | Followed |

### Checks run

- `openspec status --change add-function-complexity-limit --json`: schema `superspec`, 21/21 tasks, `apply.md` present, `verify` reachable.
- `pnpm run check` (Task 6): exit 0 — build:check, typecheck, Biome on 106 files, unit 222/222, integration 649/649.
- `python3 -m unittest discover -s scripts -p 'test_*.py'`: 65 tests OK.
- `node .agents/harness/verify-gate/cli.mjs run` and `node scripts/verify.mts`: exit 0, all seven full checks.
- `openspec validate add-function-complexity-limit`: valid, exit 0; seven expected ">500 characters" warnings.
- `pnpm run lint`: 106 files, exit 0.
- Controller bite tests, each in a temporary `scripts/` file deleted afterwards:
  - complexity 21 failed `noExcessiveCognitiveComplexity` (max 15), exit 1;
  - a 92-line function failed `noExcessiveLinesPerFunction` (max 80), exit 1.
- `node .agents/harness/hooked-rules/cli.mjs check` and `pointers --check`: `ok` / `ok`.
- No digit in `repo-function-size.md` body; no match for the former concrete tool names in the `harness-audit` items.
- The three behaviour bullets are identical in `repo-function-size.md` and in the "Generic part", "Hooked-rule form" and "Path-scoped form" sections (same sha256 `a0dbc52c…`).

### Requirement mapping

| Requirement | Delta | Evidence |
|---|---|---|
| Function complexity and length limits | ADDED | `biome.json:30-33` (rules), `biome.json:50-295` (24 per-file overrides at measured worst scores); `pnpm run lint` exit 0; bite tests above; no `biome-ignore`. |
| The verify gate runs the checks | MODIFIED | `scripts/verify.mts:66-82` (pure matcher and printer), `:100-117` (capture and call before `verify: failed`); `tests/integrations/scripts/verify.test.mts:94-118`; `scripts/verify.test.mts:82-86`. |
| Tool research for the audited repository | ADDED | `skills/harness-audit/SKILL.md:24` (Procedure step 5) and the two-sentence definition at `:24`; the audit stays read-only. |
| Items name no concrete tool | ADDED | `skills/harness-audit/SKILL.md` items; grep for the former product names finds nothing inside items; 58 headings, IDs/titles/priorities unchanged. |
| Path-scoped rules on every host | ADDED | A3 at `skills/harness-audit/SKILL.md:65-69`: Detect per host, Add points to the research step, no "other hosts ignore" note. |
| Function complexity and length item | ADDED | C15 at `skills/harness-audit/SKILL.md:269-277`: three-step Add with only missing steps, template named, file-length cap excluded; after C14. |
| Function-size rule in this repository | ADDED | `.agents/hooked-rules/repo-function-size.md`; pointer in `AGENTS.md:37`; limits line at `AGENTS.md:30`; `pointers --check` passes; no digit in the body. |
| Function-size rule template | ADDED | `skills/agent-harness-hooked-rules/references/function-size-rule.md`; linked at `SKILL.md:78`; both forms; four-way bullet identity; no number or concrete linter. |

### Scenario coverage

All 29 scenarios were checked against code, tests or the skill text:

- **code-quality-checks, 12/12:** the two bite tests; legacy tree passes with no source change; the 24 overrides each name one file; the rules are `error` so an edit fails; the edit, generated-file, passing-edit, failing-edit and turn-end scenarios map to `editChecks`, `FULL_CHECKS` and the integration tests; the hint and no-hint scenarios are the four new integration tests.
- **harness-audit-checklist, 11/11:** the research, no-tool, A3 and C15 scenarios are document-text checks, confirmed by reading the Procedure, the items, the heading diff and the legend clause.
- **hooked-rules-delivery, 6/6:** delivery and pointer by the rule's `skills` field and `pointers --check`; no-number by grep; valid hooked form by the temporary-rule check; identical generic part by the four-way diff; link by grep.

### Issues by priority

#### CRITICAL (Must fix before archive)

None.

#### WARNING (Should fix)

None.

#### SUGGESTION (Nice to fix)

1. `skills/harness-audit/SKILL.md:24`: "For a `Med`/`Low` candidate" could read "For a candidate under a `Med`/`Low` item". The meaning is clear in context; recorded during the final review and not fixed to avoid a second fix wave.

### Accepted deviations and deferred minors

- A3's `Applies when` changed from "Claude Code is a host and ≥2 languages" to "≥2 languages" as a consequence of the host-neutral requirement; P1 is unchanged.
- The one-line `AGENTS.md` limits statement was placed by Task 3 rather than Task 6.1 (pre-flight ruling); Task 6 verified it appears once.
- Deferred and accepted: per-file overrides are a file-wide ceiling (design trade-off); the unit test of `functionLimitHint` covers one rule name while the integration tests cover both; the `AGENTS.md` line hard-codes 15 and 80 beside `biome.json`; C15 leaves the "limit present, notice missing" example to its "only the missing steps" sentence.

### Final assessment

No critical issues or warnings. 1 suggestion to consider. Ready for archive (with noted improvements).
