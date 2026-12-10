# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `add-instruction-files-check`
**Checked head**: `aeeb912aafe697f4e3e49c2520b2b76388acd48e`
**Checked tree**: `452a9102244da88e10375d5f4c58436448d0f8dc`
**Iteration**: `1`
**Verifier**: the apply session (the openspec-verify-change skill's five checks, run in the apply worktree now)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
summary: 31 items, 31 passed, 0 failed
  change: 2 items, 2 passed
  spec:   29 items, 29 passed
```

If any items failed, list id + issues:

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

`grep -c "^- \[x\]" openspec/changes/add-instruction-files-check/tasks.md` → `21`;
`grep -c "^- \[ \]"` → `0`. `openspec instructions apply` reports `21/21 complete ✓`.

**Incomplete tasks** (if any):

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

For each capability directory under `openspec/changes/<name>/specs/`,
compare with `openspec/specs/<capability>/spec.md`:

| Capability | Sync status | Notes |
|---|---|---|
| `instruction-file-check` | ✗ pending sync | new capability; `openspec/specs/instruction-file-check/` does not exist yet |
| `harness-tool-install` | ✗ pending sync | ADDED requirement "Instruction-file tool published and onboarded" |
| `code-quality-checks` | ✗ pending sync | two MODIFIED requirements (phase names; Markdown and skill files) |
| `node-test-suites` | ✗ pending sync | MODIFIED requirement (tool test areas) |

The archive step syncs them (finalize step 6).

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| Command and output | D4: `lint`, `<severity> <path>: <message>`, exit 1 on an error, `instruction-files: ok`, config/environment lines | "Lint command and finding format" | none; `src/instruction-files/lib/lint.mts:24-92` |
| Config section | D3: keys, defaults, errors, missing section line | "Config section" | none; `src/instruction-files/lib/settings.mts` + `settings.test.mts` |
| `CLAUDE.md` places | D6: places are the root and the node files present, strays reported, one finding per path for `none`/`import`, `symlink` by D8 | "CLAUDE.md mode" | none; D6's one-finding sentence was corrected in this iteration to limit itself to `none`/`import` (`design.md:181-183`), matching `claude-md.mts` and `required-link.mts` |
| Scoped rules | D7: scopes from the node list, names, caps, restricted frontmatter, listing, always-on, moved | "Scoped rules", "Always-on and moved rules" | none; `rules.mts`, `scopes.mts`, `frontmatter.mts`, `rule-sets.mts` |
| Links | D8: `.claude/rules` and `.claude/skills/*`, stand-in warning on Windows only | "Claude links" | none; `links.mts`, `required-link.mts` |
| Onboarding | D10: cap 60, no nodes, `CLAUDE.md` import, CI and verify lists | `harness-tool-install` ADDED, `code-quality-checks` MODIFIED | none; `.agents/harness.json:16`, `.github/workflows/validate.yml:66-70`, `scripts/affected.mts:16-21`, `scripts/verify.mts` |

**Drift warnings** (non-blocking):

None.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one (`452a9102244da88e10375d5f4c58436448d0f8dc`)

`git status --porcelain` before the checks named only `openspec/changes/add-instruction-files-check/apply.md`
(this change's receipt, exempt). Nothing else was modified or untracked.

**Commit range** (if known): `30fa17f24db931a6868dfed7e1520a6f6f7b477f..aeeb912aafe697f4e3e49c2520b2b76388acd48e` (23 commits)

### Requirement mapping (openspec-verify-change, step 6)

Every ADDED and MODIFIED requirement has implementation evidence and tests:

| Requirement | Implementation | Tests |
|---|---|---|
| Lint command and finding format | `src/instruction-files/lib/lint.mts`, `src/instruction-files/cli.mts` | `lint.test.mts` (unit), `tests/integrations/instruction-files/lint.test.mts` (24 cases) |
| Config section | `src/instruction-files/lib/settings.mts` | `settings.test.mts` (32 tests) |
| Legacy paths | `lib/legacy.mts` | `legacy.test.mts`, integration legacy fixture |
| Root file | `lib/files.mts`, `lib/text.mts` | `files.test.mts`, `text.test.mts` |
| Node files | `lib/files.mts` | `files.test.mts` |
| Root node map | `lib/files.mts` | `files.test.mts` |
| `CLAUDE.md` mode | `lib/claude-md.mts`, `lib/required-link.mts` | `claude-md.test.mts` (17 tests), `required-link.test.mts` |
| Scoped rules | `lib/rules.mts`, `lib/scopes.mts`, `lib/frontmatter.mts`, `lib/py-repr.mts` | `rules.test.mts` (31), `scopes.test.mts`, `frontmatter.test.mts`, `py-repr.test.mts` |
| Always-on and moved rules | `lib/rule-sets.mts` | `rule-sets.test.mts` (14) |
| Claude links | `lib/links.mts` | `links.test.mts` (14) |
| Install, update and check | `src/instruction-files/cli.mts` | `cli.test.mts` (unit), `tests/integrations/instruction-files/cli.test.mts` (9) |
| Skill with onboarding guidance | `skills/agent-harness-instruction-files/SKILL.md` | `scripts/skill-tests/agent-harness-instruction-files.test.mts` |
| (harness-tool-install) published and onboarded | `src/build.json`, `.claude-plugin/marketplace.json`, `README.md`, `.agents/harness.json`, `.agents/harness/instruction-files/`, `package.json`, `.github/workflows/validate.yml`, `scripts/affected.mts`, `scripts/verify.mts` | `vendored.test.mts`, `pages.test.mts`, `affected.test.mts`, `verify.test.mts`, `verify-phases.test.mts`, `seeded.test.mts` |
| (code-quality-checks) phase names, Markdown and skill files | `scripts/verify-phases.mts`, `scripts/affected.mts` | `verify-phases.test.mts`, `affected.test.mts` |
| (node-test-suites) tool test areas | `package.json` `test:tools` | `tests/integrations/build/suites.test.mts` |

Scenario coverage: each `#### Scenario:` in the delta specs has at least one test; the 66 ported
veles cases are titled `veles: test_<name>` and the integration suites cover the git-dependent
scenarios (ignored files, untracked links, `core.symlinks=false` stand-in, nested worktree entry,
the seeded over-cap run).

### Coherence (openspec-verify-change, step 7)

Design adherence: each decision D1-D10 is implemented where its file map says; the whole-branch
review checked the port against `veles-android` `origin/master` line by line.
Code pattern consistency: the tool follows the other three shipped tools (same `tool.json`, shared
`lib/` copies, `build.json` entry, CLI shape, integration-suite layout, `tests/support/assets.mts`).

---

## Overall Decision

- [ ] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: the delta specs are pending sync (recorded in check 3; finalize step 6 syncs them), and the Node 24.0.0 run rests on the local Node 24.0.0 run of `test:tools` with CI's `NODE_OPTIONS` (all green) rather than the CI job itself, which has not run yet; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code or a checked tree that changed during the checks: `<which>`

**Next step**:

Go on to the `finalize` artifact: write the receipt, archive the change (syncing the four delta
specs), open the draft pull request with the seeded run in its description, then the head review and
ready.

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - FAIL, checked tree changed → commit or revert what changed it, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
