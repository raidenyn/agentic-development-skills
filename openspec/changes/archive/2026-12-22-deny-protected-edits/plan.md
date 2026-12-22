Planning: detailed

# Deny edits of protected paths: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A hooked rule can protect repository paths, and an agent's edit, write or patch call that touches one is denied before it runs.

**Architecture:** The OpenCode adapter learns a patch's paths before the call. The hooked-rules parser learns `protects`, a pure function turns rules and paths into a denial, and the handler returns it for edit calls at `tool.before`. The shipped rule `harness-read-only` uses it for `.agents/harness/`.

**Tech Stack:** Strict erasable TypeScript (`.mts`) for Node 24, `node:test`, Biome, pnpm. Repo scripts run on Node 26.

**Spec:** `design.md` and `specs/` in this folder. Read both.

## Global Constraints

- Work only on branch `feat/209-deny-edits-under-agents-harness-before-t`.
- Never edit `dist/` or `.agents/harness/` by hand, and do not run `harness-pin`. The pinned tools are v2.0.0 and reject `protects`, so no file in `.agents/hooked-rules/` may use it.
- No new dependency. No function over complexity 15 or 80 lines; never raise a limit or suppress a rule.
- `tool.json`: `hook-runtime` 0.10.1 → 0.11.0, `hooked-rules` 0.17.0 → 0.18.0. `MIN_RUNTIME` in the hooked-rules `cli.mts` stays `0.8.0`.
- `AGENTS.md` has at most 60 lines.
- Unit tests start no program. Commits follow Conventional Commits.
- Pull request title: `feat: deny agent edits of protected paths such as .agents/harness/`.

## Order and intermediate states

- Task 1 and Task 2 do not depend on each other. After Task 1 alone, a patch has paths and nothing uses them.
- Within Task 2, 2.1 comes before 2.2, and 2.2 before 2.3: until 2.3 the installed handler gets no edit call when no other handler wants one.
- Task 3.1 needs Task 2, since the parser must know the key. Task 3.2 uses the pinned v2.0.0 copy of the rule, which has no `protects`; the gate starts here only at the next pin.
- Task 4 is last. Finish a red-green pair before ending a turn, because the verify gate blocks a turn end while a test fails.

UNIT below is `node scripts/unit-tests.mts <file>`. INTEGRATION is `node scripts/build.mts && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>`.

## Review Focus

- `src/../.agents/harness/lock.json`, an absolute path, or a path relative to a subfolder must be denied like the plain path: the adapters normalize it (Task 2.3, step 1, and Task 1.1, step 1).
- An edit call with no `files` or an empty list, for example of a file outside the repository, must pass without an error (Task 2.2, step 3).
- A patch with CRLF line endings must give paths without a `\r` (Task 1.1, step 1).
- A subagent's edit must be denied as the main agent's is (Task 2.2, step 3).
- An invalid rule beside a valid one must not switch off the valid rule's protection (Task 2.2, step 3).

---

## Task 1: OpenCode patch paths

**Files:**
- Modify: `modules/hook-runtime/src/hook-runtime/lib/opencode-event.mts`, `modules/hook-runtime/src/hook-runtime/lib/opencode-hooks.mts` (the comment above `toolEvent`), `modules/hook-runtime/src/hook-runtime/tool.json`, `modules/hook-runtime/skills/agent-harness-hook-runtime/SKILL.md`
- Create: `modules/hook-runtime/src/hook-runtime/lib/opencode-event.test.mts`
- Test: `tests/integrations/hook-runtime/opencode-adapter.test.mts`

**Interfaces:**
- Produces: `toToolEvent(type, input, repoRoot, subPrefix?, base?)` keeps its signature. For `patch` at `tool.before`, `event.files` holds the header paths in patch order.

### 1.1 Paths from the patch text

- [ ] **Step 1:** Create `opencode-event.test.mts` with a helper that calls `toToolEvent('tool.before', { tool: 'patch', id: 'c1', input: { patchText } }, '/repo', subPrefix, base)`, and these tests:
  - "a patch names its files before it runs": the patch updates `a.ts` with a hunk, updates `b.ts` with `*** Move to: c.ts` and a hunk, adds `d.ts`, deletes `e.ts`; `files` is `['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']`. The same text with `\r\n` line endings gives the same list.
  - "a patch path is relative to the session folder": update of `x.ts` with `subPrefix` `'sub'` and `base` `'/repo/sub'` gives `['sub/x.ts']`; `../y.ts` gives `['y.ts']`; `/repo/z.ts` gives `['z.ts']`; `/elsewhere/q.ts` gives `[]`.
  - "header text in file content is no path": an update of `a.md` whose hunk has the lines ` *** Delete File: x.ts` (one leading space) and `+*** Delete File: x.ts` gives `['a.md']`; an add of `a.md` with the content line `+*** Delete File: x.ts` gives `['a.md']`.
  - "an indented header outside an update counts": `  *** Delete File: e.ts` directly after `*** Begin Patch` gives `['e.ts']`.
  - "a path named twice is listed once": two update sections of `a.ts` give `['a.ts']`.
  - "a patch without readable text has no files": `patchText` missing, `42` and `'no patch'` each give `[]`.
  - "after the call the metadata decides": `toToolEvent('tool.after', ...)` with the same `patchText` for `a.ts`, `status: 'completed'` and `result.metadata.files: [{ file: 'm.ts' }]`, with `subPrefix` `'sub'`, gives `['m.ts']`.
- [ ] **Step 2:** Run UNIT on the new file. Expected: the tests that expect paths at `tool.before` fail with `[]`; "without readable text" and "after the call" pass.
- [ ] **Step 3:** Add `patchPaths(patchText: unknown): string[]` to `opencode-event.mts`: go through the lines (split at `/\r?\n/`) and match `/^\*\*\* (Add File|Update File|Delete File|Move to): (.+)$/`. Keep whether the last header opened an update section (`Update File`, and `Move to` inside it). Inside one, match the line with only its trailing whitespace removed; elsewhere match the trimmed line. Return the trimmed paths.
- [ ] **Step 4:** Give `editPaths` the event type. At `tool.before`, a `patch` call's paths are `patchPaths(toolInput.patchText)` and go through the session folder as `edit` and `write` paths do; `inFolder` skips only the metadata paths of a `patch` at `tool.after`. Update the comments above `inFolder`, `editPaths` and, in `opencode-hooks.mts`, `toolEvent`.
- [ ] **Step 5:** In `opencode-adapter.test.mts`, in "patch files come from metadata, edit and write files from input.path or input.filePath", change the expected `seen[2].e.files` from `[]` to `['README.md']` and rename the test to "patch files come from the patch text before the call and from metadata after it, edit and write files from input".
- [ ] **Step 6:** Run UNIT on the new file and INTEGRATION on `tests/integrations/hook-runtime/opencode-adapter.test.mts`. Expected: all pass.

### 1.2 Version and skill text

- [ ] **Step 1:** Set the version to `0.11.0` in `modules/hook-runtime/src/hook-runtime/tool.json`.
- [ ] **Step 2:** In the hook-runtime `SKILL.md`, replace "On OpenCode a `patch` call lists its files only at `tool.after`, so its `tool.before` has `files: []`." with "On OpenCode a `patch` call's `files` come from the headers of its patch text at `tool.before` and from the result's metadata at `tool.after`; before 0.11.0 its `tool.before` had `files: []`."
- [ ] **Step 3:** Run `node scripts/skills.mts validate` and `pnpm run typecheck`. Expected: both pass. Commit: `feat(hook-runtime): give an OpenCode patch its file paths before it runs`.

## Task 2: The `protects` list and the denial

**Files:**
- Modify in `modules/hooked-rules/src/hooked-rules/`: `lib/rules.mts`, `lib/rules.types.mts`, `lib/deliver.mts`, `handler.mts`, `tool.json`
- Create: `modules/hooked-rules/src/hooked-rules/lib/deliver.test.mts`
- Test: `lib/rules.test.mts`, `handler.test.mts`, `modules/hooked-rules/tests/integration/shipped-rules.test.mts`, `modules/verify-gate/tests/integration/verify-hosts.test.mts`, `tests/integrations/hooked-rules/delivery.test.mts`; add `protects: []` to the `Rule` objects built by hand in `handler.test.mts`, `head-review-gate.test.mts`, `lib/selector.test.mts` and `lib/pointers.test.mts`

**Interfaces:**
- Produces: `Rule.protects: string[]`, each path without its trailing `/`; `protectedDenial(rules: Rule[], files: readonly string[]): string | null` exported from `lib/deliver.mts`.

### 2.1 The parser

- [ ] **Step 1:** In `rules.test.mts` add:
  - "protects alone is a valid rule": `protects: ["dist/", ".agents/harness", "a b/c.md"]` parses to `['dist', '.agents/harness', 'a b/c.md']`, and a rule without the key has `protects: []`.
  - "a protects entry must be a plain repository path": for each of `""`, `"/"`, `"/etc"`, `"../other"`, `"a/../b"`, `"./a"`, `"a//b"`, `"dist/**"` and `"a\\\\b"` as written in the file (the path `a\b`), the error matches `/protects/`.
- [ ] **Step 2:** Run UNIT on `rules.test.mts`. Expected: both fail with `unsupported frontmatter key "protects"`.
- [ ] **Step 3:** Add `protects` to `LIST_KEYS` and to `Rule` (with a doc comment), and parse it with `protectedPaths(items: string[]): string[]`. Its error is ``\`protects\` needs plain paths inside the repository, with forward slashes and no `*`, got <JSON of the item>``. Add it to the check for at least one entry; that error becomes ``a rule needs at least one entry in `skills`, `commands`, `gates`, `stops` or `protects` ``. Update the comment at the top of the file.
- [ ] **Step 4:** Add `protects: []` to the hand-built rules. Run UNIT on `rules.test.mts` and `pnpm run typecheck`. Expected: pass. Commit: `feat(hooked-rules): accept a protects list in a rule file`.

### 2.2 The denial

- [ ] **Step 1:** In the new `deliver.test.mts`, build rules with `parseRule` and add:
  - "an edit below a protected path is denied with the rule's text": rule `a.md` with `protects: [".agents/harness/"]` and body `Do not edit.`; for `['.agents/harness/lock.json']` the text is exactly ``Do not edit.\n\nhooked-rules: the edit was not made; it touches the protected path `.agents/harness/lock.json`.``
  - "the protected file itself matches and a neighbor does not": `protects: [".agents/harness", "a.txt"]`; `a.txt` and `.agents/harness` are denied; `.agents/harness.json`, `.agents/harness-notes/a.md`, `a.txt.bak`, `b/a.txt` and `[]` give null.
  - "one protected file among several denies": `['src/a.ts', 'dist/x.js']` with `protects: ["dist/"]` names only `dist/x.js`.
  - "five files are named and the rest counted": seven files `dist/1` to `dist/7` give the ending ``it touches the protected paths `dist/1`, `dist/2`, `dist/3`, `dist/4`, `dist/5` and 2 more.``
  - "two rules join in name order": rules `b.md` and `a.md` given in that order, both matching; the text of `a.md` comes first, with one blank line between the parts.
  - "a long denial is cut, never dropped": three matching rules with bodies of 4000 bytes give a text of at most `CONTEXT_CAP` bytes that ends with `…`.
- [ ] **Step 2:** Run UNIT on it. Expected: it fails because `protectedDenial` is not exported. Then add `protectedDenial` to `deliver.mts`, using `byName`, `ruleText`, `RULE_SEPARATOR` and `cutToCap`. Run again. Expected: pass.
- [ ] **Step 3:** In `handler.test.mts` add a `describe('protected paths')` with a repository that holds the rule `protects: [".agents/harness/"]`, `skills: ["setup"]`, and `edit(files, callId)` built with `toolCall('tool.before', 'Edit', 'edit', {}, callId, { files })`:
  - "every edit of a protected path is denied, without state": two calls with different ids both return `deny`, as does one with `agentId: 'sub'`; neither the ledger file nor the session file exists afterwards.
  - "a rule delivered at its skill still denies": after `skill('setup')` delivered the rule, the edit is denied.
  - "an edit without protected files passes": `files` of `['src/a.ts']`, `[]` and `undefined` return null.
  - "a shell write is not denied": `bash('tool.before', "sed -i s/a/b/ .agents/harness/lock.json", 'c1')` returns null.
  - "an invalid rule leaves the others in force": with a second file `bad.md` that has no frontmatter, the edit is still denied.
- [ ] **Step 4:** Run UNIT on `handler.test.mts`. Expected: the tests that expect a denial fail. In `toolBefore`, after the writable-child guard, return for kind `edit` the result of `protectedEdit(env: Env, event: EventPayload, ctx: Ctx, options: RuleOptions): HandlerResult | null`: null without files, else `loadChecked` and `protectedDenial`. Update the comments above `toolBefore` and at the top of the file. Run again. Expected: pass. Commit: `feat(hooked-rules): deny an edit of a protected path`.

### 2.3 The declared kind

- [ ] **Step 1:** In `shipped-rules.test.mts` (integration) add "an edit of a protected path is denied through the installed entry, every time": a repository installed with `{}` and `.agents/hooked-rules/keep.md` with `protects: ["kept/"]`. Give the `hook` helper an optional third way to change the payload's `tool_input.file_path`. The payload `PreToolUse-Edit` with `<repo>/kept/a.md` is denied twice, with `kept/a.md` in the reason; `<repo>/src/../kept/a.md` is denied; `<repo>/src/a.md` prints nothing.
- [ ] **Step 2:** Run INTEGRATION on the file. Expected: the first denial is missing, because the entry skips the handler. In `modules/hooked-rules/src/hooked-rules/tool.json` set the version to `0.18.0` and `tools` to `["shell", "edit", "skill", "other"]`. In `modules/verify-gate/tests/integration/verify-hosts.test.mts`, give the `agent-stub` tool in `agentStub` the same `tools` list, since it stands for the rules handler's declaration.
- [ ] **Step 3:** In `tests/integrations/hooked-rules/delivery.test.mts`, rename "an edit-kind tool.before never denies" to "a command gate is not checked on an edit-kind tool.before", since an edit can be denied now. Run INTEGRATION on `modules/hooked-rules/tests/integration/shipped-rules.test.mts`, `modules/verify-gate/tests/integration/verify-hosts.test.mts` and `tests/integrations/hooked-rules/delivery.test.mts`. Expected: pass. Commit: `feat(hooked-rules): receive edit calls in the installed handler`.

## Task 3: The shipped rule and this repository

**Files:**
- Modify: `modules/hooked-rules/rules/harness-read-only.md`, `.agents/harness.json`, `AGENTS.md`
- Test: `tests/unit/shipped-rules.test.mts`, `modules/hooked-rules/tests/integration/shipped-rules.test.mts`

**Interfaces:**
- Consumes: `protects` (Task 2.1) and the installed denial (Task 2.3).

### 3.1 The shipped rule

- [ ] **Step 1:** In `tests/unit/shipped-rules.test.mts` add "harness-read-only protects the installed tools and says how to change them": the parsed `protects` is `['.agents/harness']`, and the body contains `` `install` ``, `` `update` `` and `pins a release`. In the integration file add "the real harness-read-only denies an edit and lets update run": install the runtime and the built tool (`ASSETS.hookedRules`) with `{ rules: ['harness-read-only'] }`; `PreToolUse-Edit` of `<repo>/.agents/harness/lock.json` is denied; `PreToolUse-Bash` with `node .agents/harness/hooked-rules/cli.mjs update --repo .` prints nothing; and running `update` from the built tool's `cli.mjs` exits 0.
- [ ] **Step 2:** Run UNIT on the first and INTEGRATION on the second file. Expected: both new tests fail on the missing protection. In the rule file add `protects: [".agents/harness/"]` after `skills` and replace the body with:

  ```markdown
  `.agents/harness/` is an installed release of the harness tools. Never edit a file there by hand. It changes only through a tool's `install` or `update`, or through the repository's own script that pins a release. To change how a tool behaves here, edit `.agents/harness.json` or a rule in `.agents/hooked-rules/`; to fix the tool, change its source and release it.
  ```

- [ ] **Step 3:** Run both again. Expected: pass. Commit: `feat(hooked-rules): protect .agents/harness/ in harness-read-only`.

### 3.2 This repository

- [ ] **Step 1:** In the unit test "this repository enables shipped rules and keeps no copy of them", replace the check for unknown names with `assert.deepEqual([...enabled].sort(), [...rules.keys()].sort())`. Run it. Expected: it fails on `harness-read-only`.
- [ ] **Step 2:** Add `"harness-read-only"` after `"conductor-run"` in `.agents/harness.json`. In `AGENTS.md`, make the paragraph that starts "Agent hooks run" the last item of the list above it (`- Agent hooks run ...`) and remove the blank line between them. Run `node .agents/harness/hooked-rules/cli.mjs pointers`.
- [ ] **Step 3:** Run the unit test, `node .agents/harness/hooked-rules/cli.mjs check`, `node .agents/harness/hooked-rules/cli.mjs pointers --check` and `pnpm run lint`; `wc -l AGENTS.md` prints 60. Expected: all pass. Commit: `chore: enable harness-read-only in this repository`.

## Task 4: Documentation

**Files:**
- Modify: `modules/hooked-rules/skills/agent-harness-hooked-rules/SKILL.md`, its `references/shipped-rules.md`, `modules/hooked-rules/module.json`, `modules/hooked-rules/AGENTS.md` and the root `AGENTS.md` (by `map`), `.claude-plugin/marketplace.json`
- Test: `tests/unit/shipped-rules.test.mts`

### 4.1 Skill, table and descriptions

- [ ] **Step 1:** In the unit test file add "the skill lists what a protected path does not stop": the section `## Protected paths` of the skill's `SKILL.md` (up to the next `## `) contains `sed -i`, `MCP`, `symlink`, `letter case`, `another checkout`, `0.11.0` and `` `check` ``. Run it. Expected: it fails.
- [ ] **Step 2:** In `SKILL.md`: add the row `protects` | list of paths | "files and folders no edit call may touch" to the key table; add `protects` to the sentence on needed entries; add the moment row `Protect` | "`tool.before` of kind `edit` whose `files` touch a `protects` path; denies every time" | none; and say in the opening paragraph that a rule can deny an edit of a protected path. After "Gate with a proof", add `## Protected paths` (at most 25 lines): what a path covers, that patterns are errors, that the denial repeats and keeps no state, the example `protects: ["dist/"]`, the open paths of the spec, and that the tools' `check` finds a changed copy afterwards. An unreadable rules folder or an invalid rule file also opens the gate; link the list under "Gate with a proof" for these.
- [ ] **Step 3:** In both the skill's frontmatter and its marketplace entry, change "before a gated command or as a block" to "before a gated command, before an edit of a protected path or as a block", and "a gate denies a command" to "a gate denies a command or an edit". In `shipped-rules.md`, the `harness-read-only` row says "Denies an edit of `.agents/harness/` and says how the folder may change", needs "nothing; on OpenCode, hook-runtime 0.11.0 for `patch`".
- [ ] **Step 4:** In `module.json`, change the description's end to "at a skill, after or before a command, before an edit of a protected path, or at turn end." Run `node scripts/modules.mts map`.
- [ ] **Step 5:** Run the unit test, `pnpm run format`, `node scripts/skills.mts validate`, `pnpm run check:modules` and `pnpm run lint`. Expected: all pass, and `git status` shows only files this plan names. Commit: `docs(hooked-rules): describe protected paths`.

### 4.2 The whole check

- [ ] **Step 1:** Run `pnpm run check` and `claude plugin validate .`. Expected: both pass. Fix what fails in the task it belongs to.
