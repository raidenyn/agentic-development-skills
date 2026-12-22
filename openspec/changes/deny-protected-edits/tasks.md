## 1. OpenCode patch paths

- [x] 1.1 In the hook runtime, fill `files` of an OpenCode `patch` call at `tool.before` from the headers of its patch text, relative to the session folder. Outcome: a unit test and the adapter test show added, updated, deleted and moved paths, the subfolder case, header text inside file content, and a missing patch text; `tool.after` keeps the metadata paths. (evidence: opencode-event.test.mts 7/7 and opencode-adapter.test.mts 142/142 at fd36be00)
- [x] 1.2 Bump `hook-runtime` to 0.11.0 and replace the sentence on `patch` in its skill. Outcome: the skill says where `files` comes from at each event, and `validate` passes. (evidence: skills.mts validate and typecheck at fd36be00)

## 2. The protects list and the denial

- [x] 2.1 Parse `protects` in a rule file. Outcome: parser tests cover a rule with only `protects`, the trailing `/`, and an error naming `protects` for each invalid path form of the spec. (evidence: rules.test.mts 53/53 at dfb2c360)
- [x] 2.2 Deny an edit call that touches a protected path, on every call and without state. Outcome: tests cover the match, the neighbor names, the text with one and with seven files, the byte limit, the retry, a rule already delivered, a shell write, and that no state file is written. (evidence: deliver.test.mts 6/6 and handler.test.mts 41/41 at dfb2c360)
- [x] 2.3 Declare the `edit` kind and bump `hooked-rules` to 0.18.0. Outcome: with only the hook runtime and `hooked-rules` installed, a Claude Code `Edit` of a protected file is denied through the installed entry, twice in a row. (evidence: shipped-rules, verify-hosts and delivery integration tests 147/147 at dfb2c360)

## 3. The shipped rule and this repository

- [x] 3.1 Protect `.agents/harness/` in `harness-read-only` and name the ways to change the folder in its text. Outcome: with the real shipped rule enabled in a test repository, an `Edit` below the folder is denied and the installed tool's `update` still succeeds. (evidence: shipped-rules unit 7/7 and integration 12/12 at 7be96113)
- [x] 3.2 Enable `harness-read-only` in this repository and update the pointer block, keeping `AGENTS.md` within its 60-line cap. Outcome: a test shows that every shipped rule is enabled here, and `pointers --check` and the instruction-file check pass. (evidence: shipped-rules unit 7/7, hooked-rules check, pointers --check, instruction-files lint at 7be96113)

## 4. Documentation

- [x] 4.1 Document `protects` in the `agent-harness-hooked-rules` skill: the key, the moment, a section with the open paths, the shipped-rules table, the description there and in the marketplace, and the module description with its map. Outcome: a test finds each open path in the section, and `validate`, `check:modules` and lint pass. (evidence: shipped-rules unit 8/8, skills validate, check:modules, lint at c44b00b1)
- [x] 4.2 Run the whole check. Outcome: `pnpm run check` and `claude plugin validate .` pass. (evidence: pnpm run check and claude plugin validate . pass at c44b00b1)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
