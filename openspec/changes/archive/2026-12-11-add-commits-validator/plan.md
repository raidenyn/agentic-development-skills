# Commits Validator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the dependency-free `commits` tool and the skill `agent-harness-commits`, and make this
repository's commit-msg hook, PR-title workflow and CI use the copied validator.

**Architecture:** A pure rule core (`parse` → base check → body rules → conventional rules → findings)
over an in-memory message, with file, git and output at the edge in `cli.mts` and `range.mts` through
an injected runner. Install, update and check reuse `src/shared/lib/install.mts` as `instruction-files`
does. `check-commit-msg` becomes a thin async wrapper that imports the copied `cli.mjs`.

**Tech Stack:** strict TypeScript (`.mts`, erasable syntax only) built to `.mjs` by `pnpm run build`;
`node:test`; Node built-ins only; Biome.

**Spec:** `openspec/changes/add-commits-validator/design.md` (D1–D12), `specs/commit-validation/spec.md`,
the four delta specs, `tasks.md`, `brainstorm.md` (Key Decisions). Task N.M below implements
`tasks.md` item N.M.

## Global Constraints

- No new dependency; the shipped tool uses only Node built-ins and runs its tests on Node 24.0.0.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand: `pnpm run build` / `pnpm run harness:update`.
- From Task 6.1 on, every change under `src/commits/` is followed by `pnpm run harness:update` in the same task.
- Functions: cognitive complexity ≤ 15 and ≤ 80 lines; no override for new files.
- Type-only declarations live in `*.types.mts`.
- Default behavior equals today's `check-commit-msg`: header pattern
  `^(feat|fix|perf|docs|chore|ci|build|refactor|test|style|revert)(\([a-z0-9-]+\))?!?: \S.*`, limits 100
  (file) and 92 (title) in code points, length checked before the pattern.
- Commits: Conventional Commits, scope `commits` for tool work (`feat(commits): …`, `test(commits): …`,
  `ci: …`); end every message with the attribution line the session gives.
- Never change an existing test's assertions to make it pass; the declared changes are listed in Task 6.2/6.3.

## Review Focus

1. A PR title with shell syntax or a leading `-` must stay data end to end (workflow env var, wrapper
   argument, `lint --title` value) — pinned in Tasks 1.3 and 6.2.
2. A contributor checkout without `.agents/harness.json` or with a broken one: no section means today's
   rules; a broken file is a named error, never a stack trace — pinned in Tasks 1.2 and 2.3.
3. A commit message file with a BOM, CRLF, lone CR or invalid UTF-8 behaves exactly as today — pinned by
   the moved cases (Task 2.2) and the wrapper cases (Task 6.2).
4. `--range` with an unknown revision or a value starting with `-` must fail with `error: git …`, not run
   a git option — pinned in Task 5.1.
5. Multi-line reasons in `--range` output: every line carries the `<sha7> <header>: ` prefix so CI logs
   stay greppable — pinned in Task 5.1.

---

### Task 1.1: Scaffold the skill

**Files:** Create: `skills/agent-harness-commits/SKILL.md` (via the script); Modify: `.claude-plugin/marketplace.json` (via the script), `README.md` (Skills table, after the instruction-files row).

- [ ] **Step 1:** `node scripts/skills.mts new agent-harness-commits "Use when a repository's commit messages and PR titles must be checked against Conventional Commits with the copied commits validator: onboarding, updating or removing agent-harness-commits, configuring its commits settings (types, scope, limits, squash suffix, BREAKING CHANGE, config-conventional rules), or wiring its git hook, PR-title workflow or CI range check."`
- [ ] **Step 2:** README row: ``| [`agent-harness-commits`](skills/agent-harness-commits/SKILL.md) | Validate commit messages, PR titles and commit ranges with one copied Conventional Commits checker and per-repo settings. |``
- [ ] **Step 3:** Run `node scripts/skills.mts validate` → `0 error(s)`. Commit `feat(commits): scaffold the agent-harness-commits skill`.

### Task 1.2: Tool skeleton and settings

**Files:** Create `src/commits/tool.json`, `src/commits/lib/settings.mts`, `src/commits/lib/settings.types.mts`, `src/commits/lib/settings.test.mts`; Modify `src/build.json`.

**Interfaces — Produces:**
- `settings.types.mts`: `type Severity = 'error' | 'warning' | 'off'`; `type ConventionalRule` = the union of the twelve rule names; `interface Settings { types: string[]; scope: string; headerMax: number; titleMax: number; squashSuffix: boolean; breakingNeedsBang: boolean; blankSecondLine: boolean; pass: string[]; conventional: Partial<Record<ConventionalRule, Severity>> }`; `interface SettingsResult { settings: Settings; errors: string[]; missing: boolean }`.
- `settings.mts`: `export const TOOL = 'commits'`, `export const NO_SECTION = 'no "commits" section; run install'`, `export const CONVENTIONAL_RULES: readonly ConventionalRule[]` (alphabetical), `export function defaultSettings(): Settings`, `export function parseSettings(section: unknown): SettingsResult`, `export function readSettings(repoRoot: string): SettingsResult` (uses `readHarnessConfig`; `ConfigError` → one error), `export function headerPattern(s: Settings): RegExp` = ``new RegExp(`^(?<type>${types.join('|')})(?<scope>\((?:${scope})\))?(?<bang>!)?: \S.*`, 'u')`` (named groups, the user's scope wrapped in a non-capturing group), `export function passPatterns(s: Settings): RegExp[]`.

- [ ] **Step 1:** `src/commits/tool.json` = `{ "name": "commits", "version": "0.1.0", "handler": false }`; add to `src/build.json` `"commits": {"skill": "agent-harness-commits", "shared": ["lib/config.mts", "lib/state.mts", "lib/install.mts", "lib/telemetry.mts"]}`.
- [ ] **Step 2: failing tests** in `settings.test.mts`:
  - `{}` → `defaultSettings()`, no errors; the default `headerPattern` and today's pattern, written as a literal regex in the test, give the same `test()` result on a fixed list (`feat: x`, `feat(a-b)!: x`, `feat(A): x`, `feat(): x`, `feat:x`, `Feat: x`, `featx: y`, `feat(a.b): x`, `revert: x`, `feat: `); `scope: "api|ui"` accepts `feat(ui): x` and rejects `ui): x`; a scope with its own groups leaves `type`, `scope`, `bang` groups intact; default `pass` sources are `^Merge `, `^Revert "`, `^Reapply "`, `^fixup! `, `^squash! `, `^amend! `.
  - `parseSettings(undefined)` → defaults, `missing: true`; `readSettings` on a dir with no `.agents/harness.json` and on one whose file has only other tools' sections → defaults, no errors, `missing: true`; other tools' keys never reported.
  - Errors: tests match the prefix `commits.<key>: ` (nested keys dotted, e.g. `commits.conventional.type-enum: `; a non-object section is `commits: must be an object`); reasons are free text naming the value: `{"typs": []}` names `typs`; `types: []`, `types: ["Feat"]`, `types: "feat"`; `headerMax: 0`, `titleMax: 1.5`; `squashSuffix: "yes"`; `scope: "("`, `pass: ["["]` (invalid regex); `conventional: {"subject-cased": "error"}`, `conventional: {"type-enum": "fatal"}`; a non-object section.
  - The veles section and the line-mcp section of design D11 parse with no error.
  - `scope: "(?<type>a)"` → `commits.scope: …` (validated by building the full `headerPattern`, so a duplicate group name or a pattern that fails only in context is a setting error, never a stack trace).
- [ ] **Step 3:** Run `node --import ./tests/support/unit-preload.mts --test src/commits/lib/settings.test.mts` → FAIL (module missing).
- [ ] **Step 4:** Implement per D3 with small per-key validators (one function per key kind) to stay under the complexity limit.
- [ ] **Step 5:** Re-run → PASS. Commit `feat(commits): parse the commits settings section`.

### Task 1.3: CLI skeleton

**Files:** Create `src/commits/cli.mts`, `src/commits/cli.types.mts`, `src/commits/cli.test.mts`.

**Interfaces — Produces:**
- `cli.types.mts`: `type Runner = (cmd: string, args: string[], opts: { cwd: string }) => { status: number | null; stdout: string; stderr?: string; error?: Error }`; `interface Io { out(s: string): unknown; err(s: string): unknown; run: Runner }`; `type LintInput = { kind: 'file' | 'title' | 'range'; value: string }`; `type Parsed = { command: string; input?: LintInput; repo?: string } | { usage: string }`.
- `cli.mts`: `export async function main(argv: string[], io?: Partial<Io>): Promise<number>`; `export function parseArgs(argv: string[]): Parsed`. `install`/`update`/`check` exactly as `src/instruction-files/cli.mts` (requireNode24, isWorkTree, refuse on section errors before writing, `installTool`, `ensureSection(repoRoot, 'commits', {})`, `check` = `checkTool` + section errors + `NO_SECTION` when missing, each prefixed `commits: `). Default `run` is a `spawnSync`-based runner returning `stderr`. `lint` returns 2 with `usage: node cli.mjs lint (--file PATH | --title TEXT | --range A..B) [--repo DIR]` until Task 2.3.

- [ ] **Step 1: failing tests:** `parseArgs(['lint','--title','--help'])` → input `{kind:'title', value:'--help'}`; `['lint','--file','a','--title','b']` → usage; `['lint']` → usage; `['lint','--title']` → usage; `['lint','--bogus','x']` → usage; `['lint','--repo','/r','--range','a..b']` → repo `/r`; `main(['frob'])` → 2.
- [ ] **Step 2:** Run → FAIL. **Step 3:** implement. **Step 4:** run → PASS; `pnpm run build` writes `skills/agent-harness-commits/assets/commits/cli.mjs`.
- [ ] **Step 5:** Commit `feat(commits): add the commits CLI with install, update and check`.

### Task 1.4: Register the tool in the passing lists

**Files:** Modify `tests/support/assets.mts` (`commits: join(root, 'skills', 'agent-harness-commits', 'assets', 'commits')`), `tests/integrations/build/no-tests-shipped.test.mts` (`assetRoots`), `scripts/skills/pages.test.mts` (list near line 714, alphabetical), `.agents/hooked-rules/repo-harness-tools.md` (`skills:` gains `"agent-harness-commits"` and `"agent-harness-commits:agent-harness-commits"`).

- [ ] **Step 1:** Edit the four lists. **Step 2:** Run `pnpm run test:unit` and `node --import ./tests/support/isolate-home.mts --test tests/integrations/build/no-tests-shipped.test.mts` → PASS; run the pointer check the verify gate selects (`node scripts/verify.mts` passes). **Step 3:** Commit `test(commits): register the commits tool in the shared lists`.

### Task 2.1: Message parsing

**Files:** Create `src/commits/lib/parse.mts`, `parse.types.mts`, `parse.test.mts`, `py-repr.mts` (copy of `src/instruction-files/lib/py-repr.mts`), `py-repr.test.mts` (copy).

**Interfaces — Produces:** `type Mode = 'file' | 'title' | 'range'`; `interface Parsed { header: string | null; lines: string[] /* message lines after removal */; headerIndex: number; body: string[]; footer: string[]; secondLine: string | null }`; `export const SCISSORS_TAIL = ' ------------------------ >8 ------------------------'`; `export function parseMessage(text: string, mode: Mode, commentChar?: string): Parsed`; `export function splitFooter(after: string[]): { body: string[]; footer: string[] }` with `FOOTER_TOKEN = /^\s*(?:BREAKING CHANGE|[\w-]+)(?::\s+|\s+#).+/i`, `NOTE = /^[\s|*]*(BREAKING CHANGE|BREAKING-CHANGE)[:\s]+/i`; `export function headerParts(header: string): { type: string; scope: string; subject: string; bang: boolean }` with `/^(\w*)(?:\((.*)\))?(!)?: (.*)$/` (empty strings and `false` when no match).

- [ ] **Step 1: failing tests:** file mode with `\n\n# c\nfeat: x\n` → header `feat: x`; custom `;` comment char; a BOM kept before the header; scissors `#` + `SCISSORS_TAIL` drops the rest; CRLF; empty/only-comments → header `null`; title mode keeps `# heading` body lines and header is line 1 with trailing newlines removed, never `null` (`''` and `'\n\n'` give the header `''`, which the base check rejects as today); range mode header is first non-blank line; `secondLine` is the line right after the header; `splitFooter(['', 'body', 'Signed-off-by: a'])` → body `['body']`, footer `['Signed-off-by: a']`; `BREAKING CHANGE: x` starts the footer; `Note: x` starts the footer; blank lines trimmed at both ends of body.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS. **Step 5:** Commit `feat(commits): parse commit messages in file, title and range modes`.

### Task 2.2: Base check, lint core and compatibility exports; move the rule cases

**Files:** Create `src/commits/lib/base.mts`, `lint.mts`, `lint.types.mts`, `message.mts`, `message.test.mts`, `tests/support/commit-cases.mts`; Modify `scripts/skills/commit-msg.test.mts` (remove the moved cases only).

**Interfaces:**
- Consumes: `parseMessage`, `headerParts`, `Settings`, `headerPattern`, `passPatterns`, `defaultSettings`.
- Produces: `lint.types.mts`: `interface Finding { severity: 'error' | 'warning'; text: string }`. `base.mts`: `export function checkBase(header: string, limit: number, s: Settings): Finding[]` (today's two messages, length first, code points; with `squashSuffix` strip one ` \(#\d+\)$` before both, the invalid-header message shows the original header; types line = `s.types.join(', ')`). `lint.mts`: `export function lintMessage(text: string, mode: Mode, s: Settings, commentChar?: string): Finding[]` (null header → `[]`; pass pattern in file/range → `[]`; then base, body rules, conventional rules — the last two are empty hooks filled by Tasks 3.1 and 4.2). `message.mts`: `checkCommitMsg(text: string, mode: 'file' | 'title', commentChar = '#'): string | null` (throws `Error('unknown mode: ' + pyRepr(mode))`), `checkHeader(header: string, limit: number): string | null`, `gitCommentChar(cwd: string, run: Runner = realRun): string`, `readCommitFile(path: string): string`, re-export `SCISSORS_TAIL`, `HEADER_LIMIT = 100`, `TITLE_LIMIT = 92`, `COMMIT_TYPES`, and `realRun`.
- `lib/run.mts`: `export const realRun: Runner` (the one `spawnSync`-based runner, returning `stderr`); `cli.mts` and `message.mts` import it.
- `tests/support/commit-cases.mts`: `export interface CommitCase { mode: 'file' | 'title'; text: string; commentChar?: string; expected: string | null }` and `export const COMMIT_CASES: CommitCase[]`: every input the moved title, emoji, file and scissors tests use, with the exact output today's `checkCommitMsg` gives for it, recorded by running today's module before it changes (Step 0). It is a new table for Task 5.2, not a rewrite of the moved tests.

- [ ] **Step 0:** Write `tests/support/commit-cases.mts` by evaluating today's `checkCommitMsg` from `scripts/skills/commit-msg.mts` on each input of those tests (a throwaway script in the scratchpad); paste the results as literals.
- [ ] **Step 1:** Move verbatim (only the import path changed; the helpers `scriptedRun`, `tempPath` and the `after` cleanup are copied into the new file and stay in the old one for its CLI cases; `Run` becomes `Runner` from `../cli.types.mts`; the old file's import line is trimmed to what it still uses), from `scripts/skills/commit-msg.test.mts` to `src/commits/lib/message.test.mts`: the six title/emoji tests, the ten file/unknown-mode/scissors tests, the four `gitCommentChar` tests, `readCommitFile normalizes CRLF and lone CR` (their `includes`, `notEqual` and `match` assertions stay as they are). Delete them from the old file in the same step.
- [ ] **Step 2:** Run `node --import ./tests/support/unit-preload.mts --test src/commits/lib/message.test.mts` → FAIL.
- [ ] **Step 3:** Implement `base.mts`, `lint.mts`, `message.mts` (`checkCommitMsg` = `lintMessage(...).map(f => f.text).join('\n') || null` over defaults; title mode with defaults gives today's single-line result).
- [ ] **Step 4:** Run the moved tests and `scripts/skills/commit-msg.test.mts` (remaining CLI cases still against the old module) → PASS.
- [ ] **Step 5:** Commit `refactor(commits): move the commit rule and its cases into the commits tool`.

### Task 2.3: `lint --file` and `lint --title`

**Files:** Modify `src/commits/cli.mts`; Create `src/commits/lib/output.mts`; Test `src/commits/cli.test.mts`.

**Interfaces — Produces:** `output.mts`: `export function printFindings(findings: Finding[], err: (s: string) => unknown, prefix = ''): number` (errors print `text`, warnings `warning: text`; each line of a multi-line text gets `prefix`; returns 1 if any error else 0).

- [ ] **Step 0: failing unit tests for `printFindings`:** each finding is one `err` call ending in `\n`; a warning prints `warning: <text>`; a two-line error with prefix `abc1234 h: ` prints the prefix before each line; a warning with a prefix prints `<prefix>warning: <text>`; returns 0 for warnings only.
- [ ] **Step 1: failing tests** (fake runner, `--repo` a temp dir with or without `.agents/harness.json` written by the test via `node:fs` — no git):
  - `lint --title "feat: x"` → 0, no output; `lint --title "Added sandbox checks"` → 1 with the three-line message; `lint --title --help` → 1.
  - `lint --file <path>` reads the file before calling `run` (fake records call order); unreadable path → `error: cannot read <path>: …`, exit 1, `run` not called; invalid UTF-8 → same form.
  - `.agents/harness.json` = `{"commits": {"typs": []}}` → `error: .agents/harness.json: commits.typs: …`, exit 1, no check run; invalid JSON → one `error: .agents/harness.json: …` line.
  - multi-line `lint --title "feat: x\n\nbody"` → 0 with defaults; `lint --title ""` → 1 with the invalid-header message.
- [ ] **Step 2:** FAIL → **Step 3:** implement (`gitCommentChar(process.cwd(), io.run)` after the read) → **Step 4:** PASS. **Step 5:** Commit `feat(commits): lint a commit message file or a PR title`.

### Task 3.1: squashSuffix, blankSecondLine, breakingNeedsBang

**Files:** Create `src/commits/lib/body.mts`, `body.test.mts`; Modify `lint.mts`.

**Interfaces — Produces:** `export function bodyFindings(p: Parsed, s: Settings, header: string): Finding[]`. Messages (veles's): `the second line must be blank (separate header from body)`; `a BREAKING CHANGE footer requires '!' in the header, e.g. '<type><scope>!: ...'` where `<type><scope>` is the matched header's type and `(scope)` or `<type>(<scope>)` when the header does not match. The bang test and the example's type and scope come from the named groups `type`, `scope`, `bang` of `headerPattern(s)` matched against the header after `squashSuffix`; a header that does not match never has a bang.

- [ ] **Step 1: failing tests** with the veles section of D11: `feat(api): x\n\nBREAKING CHANGE: y` → the bang message with `feat(api)!: ...`; `feat(api)!: x` + same footer → none; `feat: wow!` + footer → message; `update stuff` + footer → message with `<type>(<scope>)!: ...` plus the base message; `feat: x\nbody` → second-line message; with defaults neither fires; squashSuffix: valid 100-cp header + ` (#123)` passes with `squashSuffix: true`, fails with the length message otherwise; invalid header + ` (#1)` shows the original header in the message.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(commits): add the veles body and squash settings`.

### Task 3.2: types, scope, limits and pass beyond defaults

**Files:** Test `src/commits/lib/lint.test.mts` (no new code expected; fix `settings.mts`/`base.mts` if a case fails).

- [ ] **Step 1: tests:** veles scope `feat(app/ui.v2): x` passes with `scope: "[a-z0-9][a-z0-9./-]*"`, fails with defaults; line-mcp `types` (nine) rejects `style: x` and the message's types line is `types: feat, fix, refactor, test, docs, chore, ci, build, perf`; `headerMax: 120` accepts a 110-cp header; `titleMax: 100` accepts a 95-cp title; line-mcp `pass` makes `fixup! feat: x` fail in file mode and `Merge branch 'x'` pass; title mode ignores `pass`.
- [ ] **Step 2:** Run → PASS (or fix and re-run). **Step 3:** Commit `test(commits): cover the header settings one by one`.

### Task 4.1: subject-case detection

**Files:** Create `src/commits/lib/subject-case.mts`, `subject-case.test.mts`.

**Interfaces — Produces:** `export function subjectCaseFails(subject: string): boolean` (D7: pass unless the raw first character matches `/^[\p{Ll}\p{Lu}\p{Lt}]/u`; strip `` /`.*?`|".*?"|'.*?'/g ``, trim; fail when empty, `/^\d/`, or `s[0] === s[0].toUpperCase()` on the first UTF-16 unit).

- [ ] **Step 1: tests** (plus the `never`-form cases of commitlint 21's `subject-case` tests in `/home/dev/repos/line-mcp/node_modules/@commitlint/rules`, if present, copied as data): `add thing` false; `Add thing` true; `ADD` true; `AddThing` true; `ǅx` false; `` `Foo` bar `` false (raw starts with backtick); `a "Quoted"` false; `ünicode` false; `Ünicode` true; `1 thing` false; `-x` false.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(commits): detect forbidden subject cases without es-toolkit`.

### Task 4.2: The twelve config-conventional rules

**Files:** Create `src/commits/lib/conventional.mts`, `conventional.test.mts`; Modify `lint.mts`.

**Interfaces — Produces:** `export function conventionalFindings(p: Parsed, header: string, limit: number, s: Settings): Finding[]`, one small function per rule, run in `CONVENTIONAL_RULES` order, each finding `<message> [<rule>]` with the D6 table's messages; lengths by `.length`; URL exemption `/\bhttps?:\/\/\S+/`; `header-max-length` uses the mode limit on the header after `squashSuffix`; `type-enum` message `type must be one of [<types joined by ", ">]`.

- [ ] **Step 1: tests:** for each rule, only that rule on as `"error"`, a violating message → exit-1 finding with its exact text; `body-leading-blank` as `"warning"` on `feat: x\nbody` → one warning; a 140-char body line containing `https://example.com/x` passes `body-max-line-length`; a header of 51 emoji (102 UTF-16 units) fails `header-max-length` with `current length is 102`; `Feat: X.` with `type-case`, `subject-case`, `subject-full-stop` → base message, then `subject-case`, `subject-full-stop`, `type-case` lines in that order; `feat: ...` passes `subject-full-stop`; the full line-mcp section of D11 on `feat: add thing` → no finding, and on `Feat: Add thing.` → findings; `feat: x\n\nbody\nSigned-off-by: a` with `footer-leading-blank: "warning"` → the warning.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(commits): add the config-conventional rules`.

### Task 5.1: Range mode and its integration tests

**Files:** Create `src/commits/lib/range.mts`, `tests/integrations/commits/lint.test.mts`; Modify `src/commits/cli.mts`, `package.json` (`test:tools`: add `"tests/integrations/commits/**/*.test.mts"` beside the instruction-files glob).

**Interfaces — Produces:** `export function lintRange(repo: string, range: string, s: Settings, io: Io): number` running `git rev-list --reverse --no-merges --end-of-options <range>` and `git log -1 --format=%B <sha>` in `repo`, printing through `printFindings(findings, io.err, '<sha7> <header>: ')`; a non-zero git → `error: git <args joined by space>: <first stderr line>`, exit 1.

- [ ] **Step 1: failing integration tests** (`tempRepo()`, spawn `ASSETS.commits/cli.mjs` with `runNode` and `cwd: repo.dir` for every case, so settings and the comment character come from the temp repo): commits `feat: a`, `update stuff`, `feat: c` → exit 1, every stderr line starts with the sha7 of `update stuff` + ` update stuff: `; a `--no-ff` merge plus `fixup! feat: a` → exit 0; `--range -x..HEAD` → `error: git …`, exit 1, no option effect; `--range nope..HEAD` → `error: git …`, exit 1; `git status --porcelain` empty after `lint`; `--title` with `feat: x\n\nBREAKING CHANGE: y` and `{"commits": {"breakingNeedsBang": true}}` → the bang message, exit 1; `--file` on a real `git commit -v` message captured by a commit-msg hook that copies `$1` (as `captureRepo` in `tests/integrations/scripts/skills.test.mts` does), with `core.commentChar` set to `;` by `git config` in the repo → exit 0.
- [ ] **Step 2:** `pnpm run build`; run `node --import ./tests/support/isolate-home.mts --test tests/integrations/commits/lint.test.mts` → FAIL. **Step 3:** implement. **Step 4:** build, run → PASS. **Step 5:** Commit `feat(commits): lint every commit of a git range`.

### Task 5.2: Defaults against the built copy (criterion 1)

**Files:** Create `tests/integrations/commits/defaults.test.mts`.

- [ ] **Step 1:** For each `COMMIT_CASES` entry, in a `tempRepo()` with no `.agents/harness.json` and `cwd: repo.dir`: title cases → `cli.mjs lint --title <text>`; file cases → write the text to a file in a `tempRepo()` (set `core.commentChar` when `commentChar` is given) and run `lint --file` with `cwd: repo.dir`; assert exit 0 with empty stderr when `expected` is null, else exit 1 with stderr `expected + '\n'`.
- [ ] **Step 2:** Run → PASS. **Step 3:** Commit `test(commits): run today's commit cases against the built validator`.

### Task 5.3: Install, update and check integration tests

**Files:** Create `tests/integrations/commits/cli.test.mts` modelled on `tests/integrations/instruction-files/cli.test.mts`.

- [ ] **Step 1:** Cases: fresh install (folder, lock entry, `"commits": {}`, `check` → `commits: ok`); repeat install no diff; update from an older unedited copy; edited copy refused naming the file; tampered, missing and extra copied files fail `check`; no `.claude/settings.json`, `opencode.json` or `.githooks/` written; `{"commits": {"typs": []}}` refused before writing; `check` with no section prints `commits: no "commits" section; run install`; `check` with an invalid section names it; install outside a work tree refused.
- [ ] **Step 2:** Run → PASS (fix the CLI if not). **Step 3:** Commit `test(commits): cover install, update and check`.

### Task 6.1: Install into this repository

**Files:** Modify `.agents/harness.json`, `.agents/harness/lock.json`, `package.json` (`harness:update` gains `&& node skills/agent-harness-commits/assets/commits/cli.mjs update`), `tests/integrations/build/vendored.test.mts` (`TOOLS` gains `['commits', 'agent-harness-commits']`); Create `.agents/harness/commits/**` (by the tool).

- [ ] **Step 1:** `pnpm run build && node skills/agent-harness-commits/assets/commits/cli.mjs install` → `"commits": {}` added, copy and lock written.
- [ ] **Step 2:** Then edit `TOOLS` and `harness:update`; run `pnpm run harness:update` → `git status` shows only the intended files; `node .agents/harness/commits/cli.mjs check` → `commits: ok`; vendored test PASS.
- [ ] **Step 3:** Commit `feat(commits): install the commits tool in this repository`.

### Task 6.2: Switch the hook, the workflow and `check-commit-msg`

**Files:** Modify `scripts/skills/commit-msg.mts`, `scripts/skills/commit-msg.test.mts`, `scripts/skills.mts`, `.githooks/commit-msg`, `.github/workflows/pr-title.yml`, `tests/integrations/scripts/skills.test.mts`, `tests/support/fixtures/skills-cli/*` only if a fixture output changes (it should not).

**Interfaces:**
- `commit-msg.mts`: only `export async function checkCommitMsgCli(path: string | undefined, text: string | undefined, run: Run = realRun): Promise<number>`; `const COPY = resolve(import.meta.dirname, '../../.agents/harness/commits/cli.mjs')`; local `interface CommitsCli { main(argv: string[], io: { out(s: string): unknown; err(s: string): unknown; run: Run }): Promise<number> }`; missing copy → `console.error('error: .agents/harness/commits/cli.mjs is missing; run pnpm run harness:update')`, return 1; `err: (s) => console.error(s.replace(/\n$/, ''))`.
- `.githooks/commit-msg`: `exec node "$(git rev-parse --show-toplevel)/.agents/harness/commits/cli.mjs" lint --file "$1"`.
- `pr-title.yml`: the D9 step verbatim.

- [ ] **Step 1:** Make the wrapper's seven test cases async (async `capture`, `await checkCommitMsgCli(...)`), assertions unchanged; add `check-commit-msg without the copy` in `tests/integrations/scripts/skills.test.mts` (fixture without `.agents/harness/commits/` → missing-copy error, exit 1).
- [ ] **Step 2:** Integration test edits: `fixtureRepo()` and the no-`node_modules` fixture also `cpSync(join(ROOT, '.agents', 'harness', 'commits'), …)` beside the other `cpSync` calls, before the fixture commit; `import { checkCommitMsg, gitCommentChar } from '../../../src/commits/lib/message.mts'`; the workflow-line test extracts the step's `run:` block from `pr-title.yml` (read the file, take the block under `name: Check the PR title…`) and runs it with `sh -c` and `TITLE` set; new cases: copy branch with `TITLE='update stuff'` → exit 1; fallback branch in a fixture without the copy whose `scripts/skills.mts` is a stub writing its `process.argv.slice(2)` as JSON to a file → receives `["check-commit-msg", "--text=<title>"]`; `TITLE='feat: $(touch pwned)'` → no `pwned` file.
- [ ] **Step 3:** Run them → FAIL. **Step 4:** Implement the wrapper, await it in `scripts/skills.mts`, update the hook and the workflow; delete the old rule code from `commit-msg.mts`.
- [ ] **Step 5:** Run `pnpm run test:unit` and `node --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/skills.test.mts` → PASS, including the existing hook tests (bad header refused through the copy). Commit `feat(commits): run the copied validator from the hook, the PR-title workflow and check-commit-msg`.

### Task 6.3: CI and the verify gate

**Files:** Modify `.github/workflows/validate.yml` (step `Check the commits install` → `node .agents/harness/commits/cli.mjs check`, after the instruction-files steps), `scripts/affected.mts` (`INSTALL_CHECKS` gains `['node', '.agents/harness/commits/cli.mjs', 'check']`; `RUNTIME_EDGES` gains the two D10 edges), `scripts/affected.test.mts`, `scripts/verify.test.mts`.

- [ ] **Step 1: failing tests:** `affected.test.mts`: `planChecks(['src/commits/lib/lint.mts'], 'full', ROOT)` (full mode, since edit mode drops integration tests) → plan includes `scripts/skills/commit-msg.test.mts`, `scripts/skills.test.mts`, `tests/integrations/scripts/skills.test.mts`; install-check lists include the commits `check`. `verify.test.mts`: `FULL_CHECKS`/`fullUnits` expectations gain the commits `check` (exact-list change on purpose; note in the PR).
- [ ] **Step 2–4:** FAIL → implement → PASS (`pnpm run test:unit`). **Step 5:** Commit `ci(commits): run the commits check in CI and the verify gate`.

### Task 7.1: The skill

**Files:** Create `scripts/skill-tests/agent-harness-commits.test.mts`; Modify `skills/agent-harness-commits/SKILL.md`.

- [ ] **Step 1: failing test** (as `scripts/skill-tests/agent-harness-instruction-files.test.mts`): frontmatter `name`, description starts `Use when`, headings `## Onboard`, `## Update`, `## Remove`, `## Check`, the untrusted-checkout warning, the strings `lint --file`, `lint --title` and `lint --range`.
- [ ] **Step 2:** Write `SKILL.md` per D11 and the spec requirement "Commits tool commands and skill": settings table (D3), output (spec "Output and exit codes"), the hook line, the D9 workflow with its fallback note, the CI range command `node .agents/harness/commits/cli.mjs lint --range "$BASE..$HEAD"`, the veles and line-mcp starting sections with the veles differences, Update (`update` from the skill folder), Remove (delete the folder, the lock entry, the section, the hook line and workflow step), Check.
- [ ] **Step 3:** Run the skill test and `node scripts/skills.mts validate` → PASS. Commit `docs(commits): write the agent-harness-commits skill`.

### Task 7.2: Recorded local commit attempt

- [ ] **Step 1:** In a scratch clone of this branch: `node scripts/skills.mts install-hooks`, then `git commit --allow-empty -m "update stuff"` → refused with the invalid-header message from `.agents/harness/commits/cli.mjs`; save the transcript for the PR description (no commit made).
- [ ] **Step 2:** Note for the PR description: this PR's CI run of `pr-title.yml` takes the fallback branch (its base has no copy, design D9); the copy branch is proved by the Task 6.2 integration test, and by the first PR after the merge.

### Task 7.3: Final checks

- [ ] **Step 1:** Run `node scripts/skills.mts validate`, `pnpm dlx @anthropic-ai/claude-code@2.1.330 plugin validate .` (or `claude plugin validate .`), `pnpm run check`, `pnpm run harness:update` then `git status --porcelain` (empty), `node .agents/harness/instruction-files/cli.mjs check`, `node .agents/harness/instruction-files/cli.mjs lint`, and `NODE_OPTIONS=--disable-warning=ExperimentalWarning npx -y node@24.0.0 --run test:tools` (or the CI `harness-node24` job as the recorded evidence). All pass.
- [ ] **Step 2:** Fix what fails without changing existing tests' assertions; commit any fix with its own Conventional Commit.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
