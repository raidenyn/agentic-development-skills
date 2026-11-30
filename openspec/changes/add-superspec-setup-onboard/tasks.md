## 1. Scaffold, templates and their test

- [ ] 1.1 Scaffold with `node scripts/skills.mts new superspec-setup "<description>"` (description starts "Use when", names onboarding Superspec/OpenSpec in a repository and the old triggers); keep the generated marketplace entry with `category: development` and fill its description like the other entries; `tags` are optional and the scaffold writes none, so leave them out.
- [ ] 1.2 Write `tests/integrations/superspec-setup/reminder.test.mts` (design D6): a temp repo with an empty `AGENTS.md`, hook runtime and hooked-rules installed, the reminder template copied, `superspec-finalize-pending` switched on, `pointers` run; assert `check` and `pointers --check` exit 0 and the `AGENTS.md` block lists the rule; a test that the stop merge adds no duplicate; content checks on the rule body and the policy template. Run it and see it fail (no templates yet).
- [ ] 1.3 Write `skills/superspec-setup/references/superspec-reminder.md` (design D4): frontmatter with `pointer`, `skills`, `gates`, `commands`, `stops`; a body that only points to `openspec instructions`, `finalize` in the schema copy and `openspec/decision-policy.md`.
- [ ] 1.4 Write `skills/superspec-setup/references/decision-policy.md` (design D5): header and the Situation | Action table, no schema step restated. Run the test from 1.2 until it passes.

## 2. The skill

- [ ] 2.1 Write `skills/superspec-setup/SKILL.md`: overview, when to use, modes (onboard now; migrate and update not yet), onboard steps 1-8 from design D2-D4 with each stop condition, the install stamp format (D3), the do-not list, and the v6 workflow cheat sheet. Keep it under about 300 lines.
- [ ] 2.2 Add the `superspec-setup` row to the README Skills table, in name order.
- [ ] 2.3 Check that every onboard-inventory item of the RFC appendix appears in `SKILL.md`, and write the checklist into the PR summary kept in the scratchpad with the run logs.

## 3. Checks

- [ ] 3.1 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`; fix what fails.

## 4. Recorded runs (evidence for the PR)

- [ ] 4.1 Link the branch's skill: `ln -s <checkout>/skills/superspec-setup ~/.claude/skills/superspec-setup` (remove the link after the runs).
- [ ] 4.2 Run 1, empty git repository in the scratchpad, no harness: follow onboard; record the commands and output, including the Superpowers names found; check that the schema folder equals the fork's `main` plus the stamp (`diff -r`), `config.yaml` says `schema: superspec`, the policy equals the template, `openspec schemas` lists it, the OpenSpec skills are in the repository, and `AGENTS.md` has one reminder line.
- [ ] 4.3 Run 2, same folder: onboard keeps the schema, policy and reminder and says so (`git status` clean after it).
- [ ] 4.4 Run 3, a fresh scratch repo with no `AGENTS.md`, the hook runtime and hooked-rules installed: onboard creates `AGENTS.md` and adds the hooked rule; record `check` and `pointers --check` output and the files written.
- [ ] 4.5 Run 4, a scratch repo that already holds a schema copy with a Superpowers name broken (copied from a local fork clone edited with `sed`, committed before onboard): onboard keeps the schema, the check stops it with a message naming the skill and listing only the files onboard wrote, and no policy or reminder is written.
- [ ] 4.6 Save the transcripts and outputs under the scratchpad and summarize them for the PR body.
