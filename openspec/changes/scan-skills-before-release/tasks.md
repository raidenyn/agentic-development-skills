## 1. The scan's rules

- [ ] 1.1 Text and frontmatter rules: hidden characters, hidden comments, shell blocks, wildcard permissions and the capabilities field, with unit tests for each scenario of "Hidden instructions" and the declaration half of "Declared capabilities"
- [ ] 1.2 Script rules: language, comment removal, pipe to shell, credentials, unpinned runs and shown capabilities, with unit tests for JavaScript, shell and Python
- [ ] 1.3 Manifest rules and the scan of a skills folder from disk, with unit tests for files that cannot be inspected and for findings that depend on the declaration

## 2. The command

- [ ] 2.1 `cli scan` with text, `--json` and `--sarif` output and its exit codes, with unit tests; `tool.json` at 0.2.0

## 3. The gate in this repository

- [ ] 3.1 The capabilities of `harness-setup`, `project-conductor` and `skill-authoring`, and `node scripts/skills.mts scan`, which reports 0 errors on the built skills
- [ ] 3.2 The scan in `pnpm run check`, in the `validate` workflow with its SARIF artifact, and in the release before the tag, with tests of the workflow and the release configuration

## 4. Documentation

- [ ] 4.1 The skill text of `skill-authoring` with the rules, the capabilities and the release checklist, tested against the rule ids; `AGENTS.md`, `README.md` and the module's description name the scan
- [ ] 4.2 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass on the final tree

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
