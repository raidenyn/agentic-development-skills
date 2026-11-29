## 1. Function limits in Biome

- [ ] 1.1 Measure the current worst cognitive complexity and function length per file under `src/`, `scripts/` and `tests/`, and compare with the table in `design.md`
- [ ] 1.2 Enable `noExcessiveCognitiveComplexity` (15) and `noExcessiveLinesPerFunction` (80) as errors in `biome.json`
- [ ] 1.3 Add one `overrides` entry per file that is over a limit, at that file's measured worst score
- [ ] 1.4 Confirm `pnpm run lint` passes with no source change, and that a function at complexity 16 in a file without an override fails

## 2. Verify fix hint

- [ ] 2.1 Add failing tests: in `tests/integrations/scripts/verify.test.mts`, a hint line for output that names either rule and no hint line for other failures; in `scripts/verify.test.mts`, the matching helper
- [ ] 2.2 Add the hint to `scripts/verify.mts` in a new helper, without raising the complexity of `run`
- [ ] 2.3 Run `pnpm run test:unit`, the verify integration tests and `pnpm run lint`

## 3. Function-size rule in this repository

- [ ] 3.1 Create `.agents/hooked-rules/repo-function-size.md` with the text in `design.md`
- [ ] 3.2 Regenerate the pointer block in `AGENTS.md` with `node .agents/harness/hooked-rules/cli.mjs pointers`
- [ ] 3.3 Run `node .agents/harness/hooked-rules/cli.mjs check` and `pointers --check`

## 4. Rule template in `agent-harness-hooked-rules`

- [ ] 4.1 Write `skills/agent-harness-hooked-rules/references/function-size-rule.md`: generic part, hooked-rule form, path-scoped form, how to choose and fill in, the precondition and the skill-name note
- [ ] 4.2 Link it from `skills/agent-harness-hooked-rules/SKILL.md`
- [ ] 4.3 Check that the three bullets are identical in both forms and in `repo-function-size.md`, and that the file states no number and names no linter

## 5. `harness-audit` changes

- [ ] 5.1 Add the tool research step to the Procedure
- [ ] 5.2 Rewrite every item that names a concrete tool so that `What`, `Detect`, `Add` and `Confidence` describe the capability by kind; keep IDs, titles and priorities
- [ ] 5.3 Rewrite item A3 as host-neutral
- [ ] 5.4 Add item `C15. Function complexity and length limits` after C14, with the three-step task in `Add`
- [ ] 5.5 Read the whole file once against the definition of a concrete tool in `design.md`, and confirm the headings are unchanged with `git diff`

## 6. Documentation and full checks

- [ ] 6.1 Add the limits to the "Node code" section of `AGENTS.md` in one line, and update `README.md` if it describes either skill's contents
- [ ] 6.2 Run `python3 scripts/skills.py validate`, `claude plugin validate .`, `python3 -m unittest discover -s scripts -p 'test_*.py'` and `pnpm run check`
- [ ] 6.3 Run `node .agents/harness/verify-gate/cli.mjs run`
