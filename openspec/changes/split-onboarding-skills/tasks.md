## 1. The build and the scripts stop assuming the old homes

- [ ] 1.1 Build rule (design D1): `scripts/build.mts` accepts a tool's skill in the tool's own module or in a module whose `uses` lists that module directly, and names the tool and the skill otherwise. Verify: `node scripts/unit-tests.mts scripts/build.test.mts` passes with a new accepted case (skill in a module that uses the tool's module) and the existing rejected case.
- [ ] 1.2 Rules folder (design D2): `collectRules` takes `rulesDir` from the `hooked-rules` tool plan, and a rule file without such a tool is a `BuildError`. Verify: `node scripts/unit-tests.mts scripts/build.test.mts` passes with the new "no hooked-rules tool" test, and `git diff --no-index` of `dist/skills/` built before and after is empty.
- [ ] 1.3 Derived paths (design D2): the commits runtime edge in `scripts/affected.mts` and every path in `tests/support/assets.mts` come from the manifests. Verify: `node scripts/unit-tests.mts scripts/affected.test.mts` passes, a test covers a set without a `commits` tool, and `grep -n agent-harness- scripts/affected.mts scripts/build.mts tests/support/assets.mts` prints nothing.

## 2. The `harness-setup` skill and the slimmer day-to-day skills

- [ ] 2.1 Write failing unit tests: `modules/onboarding/tests/unit/harness-setup.test.mts` for the skill's description, six linked references, their sections, install order and trust warning; and in each day-to-day skill's `modules/<module>/tests/unit/agent-harness-*.test.mts` (new for hook-runtime, verify-gate and hooked-rules) that it has no setup heading, does not contain `harness-setup`, and, for the five with a tool, has a `## Check` section with its `check` command. Verify: they fail for the missing skill and the present setup sections.
- [ ] 2.2 Create `modules/onboarding/skills/harness-setup/` with `SKILL.md` and the six references (design D3), moving the setup text of the six skills into them, with its marketplace entry and README row. Verify: `modules/onboarding/tests/unit/harness-setup.test.mts` and `node scripts/skills.mts validate` pass.
- [ ] 2.3 Slim the six `agent-harness-*` `SKILL.md` files by the table and the rules of design D4, with their descriptions and marketplace descriptions. Verify: the six skills' unit tests pass, and every line removed from a skill is either in `harness-setup`, kept elsewhere in the skill, or one of the contributor paragraphs design D3 drops (checked against `git diff`).
- [ ] 2.4 Remove the three `assembled onboarding skill` entries from `modules/crossings.json`. It lands in the same commit as 2.3, since either half alone fails the boundary check. Verify: `node scripts/modules.mts check` passes and `grep -c "assembled onboarding skill" modules/crossings.json` prints 0.

## 3. The tools ship from `harness-setup`

- [ ] 3.1 Set `skill: "harness-setup"` for the five tools in their `module.json`; add the spec `harness-setup-skill` and the new description to `modules/onboarding/module.json`; run `node scripts/modules.mts map`; edit the root `AGENTS.md` module line and the scope of `modules/onboarding/AGENTS.md` by hand. Verify: `pnpm run build` writes exactly the five tool folders under `dist/skills/harness-setup/assets/`, no `agent-harness-*` skill in `dist/skills/` has `assets/`, and `node scripts/modules.mts check` passes.
- [ ] 3.2 Move the tests that name an old home (list in design D2), with the stub onboarding module for the two fixtures that copy real manifests. It lands in the same commit as 3.1, whose manifests break those tests until then. Verify: `pnpm run test:unit` passes, and so do the integration tests under `tests/integrations/scripts/` and `tests/integrations/build/`; the search described in design D2 finds only the listed exceptions.

## 4. Tool messages and rules

- [ ] 4.1 `NO_RUNTIME` and `RUNTIME_OLD` name hook-runtime and the `harness-setup` skill (design D6), tests first: the hooked-rules `cli.test.mts` and a new verify-gate integration test for a missing runtime. Bump the minor version in both `tool.json` files. Verify: both modules' integration tests pass.
- [ ] 4.2 Add `harness-setup` and `harness-setup:harness-setup` to `skills` of `modules/hooked-rules/rules/harness-read-only.md` and `.agents/hooked-rules/repo-harness-tools.md`, removing no entry. Verify: `tests/unit/shipped-rules.test.mts` and `node .agents/harness/hooked-rules/cli.mjs pointers --check` pass.

## 5. The audit offers setup

- [ ] 5.1 Write the failing test `modules/onboarding/tests/unit/harness-audit.test.mts` for the setup map: module folders, skills, single item IDs that exist in the checklist, a named part per item, no items only for `commits`. Verify: it fails because the map is missing.
- [ ] 5.2 Add `references/setup-modules.md` with the map of design D5 and the "Offer setup" step after the report in `harness-audit`'s Procedure; update its description and marketplace entry. Verify: the test passes and `SKILL.md` stays under 500 lines.

## 6. Docs and the whole check

- [ ] 6.1 README: a note that setting up, updating or removing a harness tool needs `harness-setup`, and the day-to-day rows without setup promises. Verify: `pnpm run lint` passes and no README line sends a reader to an `agent-harness-*` skill for installing or updating.
- [ ] 6.2 Run the whole check on the finished tree. Verify: `pnpm run check`, `claude plugin validate .` and `openspec validate --all` pass.

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
