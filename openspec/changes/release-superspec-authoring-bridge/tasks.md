## 1. Bridge patch

- [x] 1.1 Read the bridge patch with `git -C /home/dev/repos/superspec show b75471c:<path in design.md>` (or `gh api` on `raidenyn/superspec`), check its SHA-256 against design.md, apply it with `git apply --3way` and resolve its five conflicts as design.md "Apply the patch three-way, then sweep" says (`skills/task-run/SKILL.md` stays within 85 lines); `tests/integrations/task-run/{care-auto-merge,workflow-run}.test.mts`, `tests/integrations/project-conductor/restart-recovery.test.mts` and `tests/integrations/hooked-rules/delivery.test.mts` pass
- [ ] 1.2 Sweep `skills/`, `openspec/specs/` and `.agents/hooked-rules/` with design.md's grep and apply its rewrite and keep rules; the deltas are the source of truth: a living-spec requirement is edited only to the text of its delta (`task-run-thread`, `hooked-rules-delivery`, `unattended-run-setup`), no other one
- [ ] 1.3 Add a test in `tests/integrations/superspec-setup/` that every `openspec/schemas/superspec/...` path and every `entrypoints/*.md` mention in `skills/**/*.md` (not `skills/*/assets/`) and `.agents/hooked-rules/*.md` exists in this repository's copy, allowing only `rules/review.md` as an old-layout fallback

## 2. superspec-setup

- [ ] 2.1 `SKILL.md`: OpenSpec 2.3.0 wording in step 1, `--scope global` when the user asks (steps 2 and "Before you start", "Do not"), and the Superpowers check's machine-wide search paths; a text test in `tests/integrations/superspec-setup/` pins them
- [ ] 2.2 `SKILL.md`: add the "Lifecycle action" section with the `# onboard:lifecycle` block and its verification, called from step 4; test the block first, for every case design.md lists
- [ ] 2.3 `references/update.md`: run the lifecycle step after `update:commit` and on an up-to-date copy, with its diff, approval, commit and restore commands; test those commands
- [ ] 2.4 `references/migrate.md`: run the lifecycle step before `record` with the config in `$work/extra`, add the missing-config stop to `migrate:apply` and its "Stop if"; test both; give the migrate consumer fixture a config

## 3. This repository

- [ ] 3.1 Add the lifecycle block to `openspec/config.yaml`; `openspec lifecycle actions --at change.apply.completed --json` lists `superspec-apply-completed` with mode `auto`

## 4. Checks

- [ ] 4.1 `openspec validate --all`, `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass

After the merge (not tasks of this change): run the manual release workflow, then comment on issue #195 with the merge commit, the pull request and the release tag.

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
