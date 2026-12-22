## 1. Group rules in the repository scripts

- [x] 1.1 Add `scripts/skills/groups.mts` and let `validate` accept and check group entries, with the messages of design D3; unit tests cover each message and a valid group (evidence: groups and validate unit tests, validate at 92eb24ad)
- [x] 1.2 Let `new` take the category from the module and add the skill to the group's manifest (design D4); unit tests cover a grouped module, an empty module, mixed categories and an explicit `--category` (evidence: new and CLI unit tests at aa17de68)

## 2. Published catalogs

- [x] 2.1 Publish group entries in the Claude marketplace from `groups/<name>`, write `opencode/groups/<group>/`, and show the index page by group (design D5); unit tests cover all three and a repository without groups (evidence: pages and CLI unit tests at f54cb7a8)
- [x] 2.2 Carry `groups/` in the built tag (design D6); unit tests cover a checkout with and without groups (evidence: publish-built unit and integration tests at 5094a8b1)

## 3. The four groups

- [x] 3.1 Add the four group manifests and entries and set every skill's category; `validate`, `claude plugin validate .` and the integration tests pass (evidence: validate, claude plugin validate and integration tests at c0d9a29c)
- [x] 3.2 Show the groups in `README.md` and state the group conventions in `AGENTS.md`; lint and the instruction-file check pass (evidence: lint, instruction-file and pointer checks at 0958b5a3)

## 4. Proof

- [x] 4.1 Install a group with Claude Code from catalogs built by this branch, in a throwaway config, and record the output; `pnpm run check` passes (evidence: install of all four groups with Claude Code, and pnpm run check parts, at 0958b5a3)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
