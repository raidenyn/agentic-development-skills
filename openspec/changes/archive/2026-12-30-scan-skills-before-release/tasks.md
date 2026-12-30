## 1. The scan's rules

- [x] 1.1 Text and frontmatter rules: hidden characters, hidden comments, shell blocks, wildcard permissions and the capabilities field, with unit tests for each scenario of "Hidden instructions" and the declaration half of "Declared capabilities" (evidence: scan-text and scan-frontmatter tests 15/15, lint, typecheck at e5f56473)
- [x] 1.2 Script rules: language, comment removal, pipe to shell, credentials, unpinned runs and shown capabilities, with unit tests for JavaScript, shell and Python (evidence: scan-scripts tests 11/11, lint, typecheck at f36b60a5)
- [x] 1.3 Manifest rules and the scan of a skills folder from disk, with unit tests for files that cannot be inspected and for findings that depend on the declaration (evidence: scan tests 47/47, lint, typecheck at 9bc91d96)

## 2. The command

- [x] 2.1 `cli scan` with text, `--json` and `--sarif` output and its exit codes, with unit tests; `tool.json` at 0.2.0 (evidence: cli, sarif and scan tests 61/61, lint, typecheck at ad1207f4)

## 3. The gate in this repository

- [x] 3.1 The capabilities of `harness-setup`, `project-conductor` and `skill-authoring`, and `node scripts/skills.mts scan`, which reports 0 errors on the built skills (evidence: unit tests, skills integration 24/24, scan of 19 skills 0 errors 0 warnings at f78b7428)
- [x] 3.2 The scan in `pnpm run check`, in the `validate` workflow with its SARIF artifact, and in the release before the tag, with tests of the workflow and the release configuration (evidence: workflow and release tests red then 13/13, lint, typecheck, validate and scan 0 errors)

## 4. Documentation

- [x] 4.1 The skill text of `skill-authoring` with the rules, the capabilities and the release checklist, tested against the rule ids; `AGENTS.md`, `README.md` and the module's description name the scan (evidence: skill text tests red then 5/5, validate and scan 0 errors, instruction-files ok)
- [x] 4.2 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass on the final tree (evidence: at 413b2633 pnpm run check exit 0, validate 0 errors, claude plugin validate passed with the 12 group-manifest warnings; a planted zero-width space and curl-to-sh gave exit 1)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
