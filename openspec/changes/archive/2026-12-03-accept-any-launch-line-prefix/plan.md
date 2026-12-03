# Accept Any Launch-Line Command Character Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The conductor's launch line accepts any one non-space command character before `project-conductor`, so an OpenCode thread started with `$project-conductor <board URL>` passes its identity check.

**Architecture:** The only parser is the documented `sed` in `skills/project-conductor/references/run-github.md` › Identity, which agents run as written. Change its leading `^/` to `^[^[:space:]]`, align the prose, and pin the documented block with an integration test that extracts and runs it.

**Tech Stack:** Markdown skill docs, bash/sed (GNU and BSD `-E`), Node 26 `node:test` integration test in strict `.mts`.

**Spec:** `openspec/changes/accept-any-launch-line-prefix/design.md`, `specs/board-onboarding/spec.md`, `specs/conductor-wake/spec.md`

## Global Constraints

- A launch line is `<c>project-conductor <board URL>` or `<c>project-conductor:project-conductor <board URL>`, where `<c>` is exactly one non-space character; optional trailing space + text after the URL.
- No command character, or whitespace before it, is not a launch line.
- `<board URL>` stays `https://github.com/<users|orgs>/<board owner>/projects/<n>`, optional trailing `/`.
- Owner-facing messages keep `/project-conductor <board URL>` as the example and add "(or the host's command character, such as `$project-conductor` in OpenCode)".
- Never edit `skills/*/assets/`; no shipped tool changes, so no `tool.json` bump.
- Functions under Biome's limits (complexity 15, 80 lines).

## Review Focus

- A Windows line ending on the first line (`\r`) must still parse — the pipeline's `tr -d '\r'`; covered by a CRLF case in Task 1.
- Two command characters (`//project-conductor …`) must be rejected; covered in Task 1.
- Prose that names the skill mid-line ("please run /project-conductor …") must be rejected; covered in Task 1.
- The block in the doc moving or being reworded must fail the test loudly, not pass vacuously; Task 1 asserts the block was found.
- A board URL followed directly by non-space text (`…/projects/5x`) must be rejected; covered in Task 1.

---

### Task 1: Pin the documented launch-line parser with a test

**Files:**
- Create: `tests/integrations/project-conductor/launch-line.test.mts`

**Interfaces:**
- Produces: `extractBlock(doc: string): string` (the body of the first ```` ```bash ```` fence after the line "Take the board from the launch line:", unchanged; throws `launch-line block not found` when the line or the fence is missing) and `parse(line: string): Promise<string>` (makes a temp folder with `tests/support/temp.mts`, writes `line + '\n'` to `<folder>/first.txt`, replaces every `<work>` in the block with the folder, runs `bash -c <block>` with `LC_ALL=C.UTF-8` via `execFile`, returns trimmed stdout). Nothing is stripped from the block: the `sed` uses `#` as its delimiter.

- [ ] **Step 1: Write the test.** `test('documented launch-line block is found')` asserts `extractBlock` returns a string containing `sed -nE` and `<work>/first.txt`. Then table-driven cases, each `assert.equal(await parse(line), expected)`:

| line | expected |
|---|---|
| `/project-conductor https://github.com/users/raidenyn/projects/5` | `user raidenyn 5` |
| `$project-conductor https://github.com/users/raidenyn/projects/5` | `user raidenyn 5` |
| `$project-conductor:project-conductor https://github.com/orgs/acme/projects/12/` | `organization acme 12` |
| `/project-conductor:project-conductor https://github.com/users/raidenyn/projects/5 dry run` | `user raidenyn 5` |
| `!project-conductor https://github.com/users/raidenyn/projects/5` | `user raidenyn 5` |
| `$project-conductor https://github.com/users/raidenyn/projects/5\r` (TS literal ends in a real CR, `'\r'`) | `user raidenyn 5` |
| `xproject-conductor https://github.com/users/raidenyn/projects/5` | `user raidenyn 5` |
| first message `$project-conductor https://github.com/users/a/projects/1` + `\n` + `/project-conductor https://github.com/users/b/projects/2` | `user a 1` |
| `project-conductor https://github.com/users/raidenyn/projects/5` | `` |
| ` /project-conductor https://github.com/users/raidenyn/projects/5` | `` |
| `//project-conductor https://github.com/users/raidenyn/projects/5` | `` |
| `please run /project-conductor https://github.com/users/raidenyn/projects/5` | `` |
| `$project-conductor https://github.com/raidenyn/agentic-development-skills` | `` |
| `$project-conductor https://github.com/users/raidenyn/projects/5x` | `` |

- [ ] **Step 2: Run it and see the `$`, `!` and `x` cases fail.**
Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/project-conductor/launch-line.test.mts`
Expected: FAIL on exactly the accept rows that start with `$`, `!` or `x` (rows 2, 3, 5, 6, 7, 8); every reject row passes.

### Task 2: Accept any command character

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (Identity: opening paragraph, the `sed` block, the sentence after it, the "the `sed` prints nothing" row)
- Modify: `skills/project-conductor/references/onboarding-github.md` (step 3)
- Modify: `skills/project-conductor/SKILL.md` (opening paragraph, Launch line table row, Preflight bullet, report template, "The board" row, Run one wake step 1)

**Interfaces:**
- Consumes: Task 1's test.

- [ ] **Step 1: In the `sed`, replace `^/(project-conductor:)?` with `^[^[:space:]](project-conductor:)?`.** Nothing else in the block changes.
- [ ] **Step 2: Rewrite every rule statement** listed in design.md › Decisions › Wording to the `<c>project-conductor <board URL>` form, with the exact sentences given there (including "with an optional trailing slash").
- [ ] **Step 3: Add the host-character note** to every owner message listed there, and rewrite the identity-failure opening as given.
- [ ] **Step 3b:** `grep -n '/project-conductor <' skills/project-conductor` — every hit is an owner-message example followed by the note.
- [ ] **Step 4: Run the Task 1 test.** Expected: all PASS.
- [ ] **Step 5: Commit** `fix(project-conductor): accept any command character in the launch line`.

### Task 3: Checks

- [ ] **Step 1:** `node scripts/skills.mts validate && claude plugin validate . && pnpm run check` — all pass.
