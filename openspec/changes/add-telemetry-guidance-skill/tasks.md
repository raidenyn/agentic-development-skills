## 1. Contract comparison and test selection

- [x] 1.1 Add `scripts/skill-tests/telemetry-events.mts` (`parseEvents`, `contractView`, `compareEvents`) and `scripts/skill-tests/agent-harness-telemetry.test.mts`, test first, with cases for equal input, a removed `trigger` row, an extra attribute row and an extra phase name (design D3)
- [x] 1.2 Add the naming rule to `scripts/affected.mts` with cases in `scripts/affected.test.mts`: a changed `skills/<name>/` path other than `assets/` also runs `scripts/skill-tests/<name>.test.mts` when it exists; `skills/feature-rfc/SKILL.md` still runs no test (design D4, spec `code-quality-checks`)

## 2. The skill

- [x] 2.1 Scaffold with `node scripts/skills.mts new agent-harness-telemetry "<description>"` (description starts "Use when" and names the triggers), and add the README Skills row
- [x] 2.2 Write `skills/agent-harness-telemetry/references/events.md` in the table shape of design D2 from `contracts/harness-events/contract.json`, including never-sent values and the phase report, until the test of 1.1 passes on the real files
- [x] 2.3 Write `skills/agent-harness-telemetry/references/metrics.md`: the seven metrics with the #102 definitions and the `agent-stats` command and section for each (design D5)
- [x] 2.4 Write `skills/agent-harness-telemetry/SKILL.md`: when to use, host wiring, why a file, proxy note, onboarding order by skill name, check it works, when nothing is sent, links to the references (design D1)
- [x] 2.5 Add the one pointer line to the Telemetry sections of `skills/agent-harness-hook-runtime/SKILL.md` and `skills/agent-harness-verify-gate/SKILL.md` (design D6)

## 3. Checks and evidence

- [x] 3.1 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`; prove the removed-field criterion on a copy of `references/events.md` (a comparison run that exits 1); record for the PR body the metric-to-section table with `agent-stats report --section versions`/`--section verify` and `agent-stats check` output on the dev server, and the comparison of each host wiring key with server-config `dev/.claude/settings.json` and `dev/.config/opencode/opencode.jsonc` (`gh api repos/raidenyn/server-config/contents/...`)

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
