# Instruction-file check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the `instruction-files` tool and the `agent-harness-instruction-files` skill, whose `lint` command checks a repo's instruction files against its `.agents/harness.json` settings, and onboard this repository.

**Architecture:** One git snapshot of the repo, built once at the edge; every check group is a pure function `(settings, snapshot) → Finding[]`; `lint` runs the groups in a fixed order and prints `<severity> <path>: <message>`. `install`/`update`/`check` reuse `src/shared/lib/install.mts` like the other tools.

**Tech Stack:** Strict TypeScript (erasable syntax) under `src/instruction-files/`, built to `.mjs` by `scripts/build.mts`; `node:test`; Node built-ins only; Node 24.0.0 floor for the tool and its tests.

**Spec:** `openspec/changes/add-instruction-files-check/design.md` (D1–D10) and `specs/instruction-file-check/spec.md`, `specs/harness-tool-install/spec.md`, `specs/code-quality-checks/spec.md`, `specs/node-test-suites/spec.md`. veles source: veles-android `master`, `docs/checks/check_agent_files.py` and `docs/checks/test_check_agent_files.py` (read with `git -C ~/repos/veles-android show origin/master:<path>`).

## Global Constraints

- No new dependency; tool code imports only Node built-ins and `src/shared/lib/*` files listed for it in `src/build.json`.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand; `pnpm run build` and `harness:update` write them.
- Biome: no function over cognitive complexity 15 or 80 lines; add no `biome.json` override. Type-only declarations go in `*.types.mts`.
- Unit tests (`*.test.mts` beside the source) start no child process; anything needing git is an integration test in `tests/integrations/instruction-files/`.
- Every test passes on Node 24.0.0 (`node --run test:tools`).
- Each ported test's title starts with `veles: test_<name>` so the port can be audited; new tests have plain titles.
- No committed fixture tree contains `AGENTS.md`, `CLAUDE.md` or `CLAUDE.local.md`; fixtures are built in memory or in `tempRepo()`.
- The verify gate runs on each edit: every task ends with `node scripts/verify.mts` passing (`node .agents/harness/verify-gate/cli.mjs run`).
- Conventional Commits, one commit per task, scope `instruction-files` (e.g. `feat(instruction-files): …`, `test(instruction-files): …`, `chore(harness): …`).
- `tool.json` version stays `0.1.0` for the whole PR (a new tool; one bump per PR).
- Existing assertions change only where the delta specs change the planned lists (Task 18): the `AGENTS.md` plans in `scripts/affected.test.mts`, `FULL_CHECKS` and `editChecks('AGENTS.md')` (`scripts/verify.test.mts:105-118`); no other existing test is edited.
- The gate rebuilds `skills/agent-harness-instruction-files/assets/` on every `src/` edit: each task's commit includes the regenerated assets (CI runs `build:check`).
- Output streams: `lint` prints everything (findings, `instruction-files: ok`, config and environment lines) to stdout, as veles does; `install`/`update`/`check` print success to stdout and failures to stderr, as the other tools do.

## Review Focus

- **A huge or undecodable file** (a 50 MB `AGENTS.md`, invalid UTF-8): rule sizes are decided from `size()` before `read()` (Task 11: an oversized rule is never read); `read()` decodes with replacement characters and never throws, returning `null` only when the file cannot be opened. Test in Task 14: a tracked `AGENTS.md` holding the bytes `ff fe 41` plus 70 lines gives the cap finding, not a crash.
- **Paths with spaces or non-ASCII**: git is called with `-z` and argument arrays. Test in Task 14: a tracked `docs/ä b/AGENTS.md` is reported raw as `error docs/ä b/AGENTS.md: is not listed in the root node map` (the map pattern cannot list a folder with a space, as in veles).
- **Windows-style input**: CRLF and lone CR in `AGENTS.md`, `CLAUDE.md` and rule frontmatter; tests in Tasks 8, 9 and 10.
- **A config that names things that do not exist**: an absent required node folder is one finding (Task 8); `rules` set with no `rules.dir` folder gives no finding unless `alwaysOn` or `moved` requires a file (Tasks 11 and 12).
- **`lint` run from the copied folder without `--repo`**: `defaultRepo()` resolves three levels up; test in Task 14 runs the installed copy without `--repo`.

---

## File map

| File | Responsibility |
|---|---|
| `src/instruction-files/tool.json` | name, version 0.1.0, `handler: false` |
| `src/instruction-files/cli.mts` | `install`, `update`, `check`, `lint`; argument parsing; `defaultRepo()` |
| `src/instruction-files/lib/finding.types.mts` | `Severity`, `Finding` |
| `src/instruction-files/lib/settings.mts` + `.types.mts` | section → `Settings` or errors (D3) |
| `src/instruction-files/lib/snapshot.mts` + `.types.mts` | `Snapshot` interface, `gitSnapshot()` (D2) |
| `src/instruction-files/lib/required-link.mts` | one required symlink's judgement (D8) |
| `src/instruction-files/lib/py-repr.mts` | Python `%r` rendering for ported messages (D7) |
| `src/instruction-files/lib/text.mts` | `lineCount`, `hasLine` (D5) |
| `src/instruction-files/lib/legacy.mts` | legacy group (D5) |
| `src/instruction-files/lib/files.mts` | root, nodes, node map (D5) |
| `src/instruction-files/lib/claude-md.mts` | `CLAUDE.md` mode (D6) |
| `src/instruction-files/lib/frontmatter.mts` | restricted frontmatter parser (D7) |
| `src/instruction-files/lib/scopes.mts` | scopes from the node list, `scopeFor` (D7) |
| `src/instruction-files/lib/rules.mts` | scoped rule checks and listings (D7) |
| `src/instruction-files/lib/rule-sets.mts` | always-on and moved rules (D7) |
| `src/instruction-files/lib/links.mts` | `.claude/` rules and skills links (D8) |
| `src/instruction-files/lib/lint.mts` | group order, formatting, exit code (D4) |
| `tests/support/instruction-snapshot.mts` | in-memory `Snapshot` for unit tests |
| `tests/integrations/instruction-files/lint.test.mts`, `cli.test.mts`, `seeded.test.mts` | git-backed tests |
| `skills/agent-harness-instruction-files/SKILL.md` | skill text |
| `scripts/skill-tests/agent-harness-instruction-files.test.mts` | skill content test |

## Shared interfaces (defined once, used by every task)

```ts
// lib/finding.types.mts
export type Severity = 'error' | 'warning';
export interface Finding { severity: Severity; path: string; message: string }

// lib/settings.types.mts
export type ClaudeMdMode = 'none' | 'import' | 'symlink';
export interface RulesSettings { dir: string; cap: number; repoCap: number; alwaysOn: string[] | null; moved: Record<string, string> | null }
export interface Settings {
  root: { path: string; cap: number; lines: string[] };
  nodes: { paths: string[]; cap: number; lines: string[] };
  claudeMd: ClaudeMdMode;
  legacy: Record<string, string>;      // pattern -> hint, in config order
  rules: RulesSettings | null;          // null: rule checks off
  links: { rules: boolean; skills: boolean } | null; // null: link checks off
}
export interface SettingsResult { settings: Settings | null; errors: string[] } // settings null iff errors

// lib/snapshot.types.mts
export interface IndexEntry { mode: string; sha: string }
export interface Snapshot {
  root: string;                 // resolved repo path
  platform: string;             // process.platform, or a test value
  files: string[];              // sorted; tracked + untracked-unignored; no '/'-ending entries
  index: Map<string, IndexEntry>;
  links: Set<string>;           // tracked mode 120000, or untracked lstat symlink
  read(path: string): string | null;   // UTF-8, CRLF and lone CR -> LF; null when unreadable
  size(path: string): number | null;
  readlink(path: string): string | null;
  blob(sha: string): string;    // git cat-file -p
  lexists(path: string): boolean;
  isDir(path: string): boolean; // real directory, not a link
}
export type GitRunner = (args: string[]) => string; // throws GitError
```

---

### Task 1: Skill scaffold (tasks.md 1.1; `tool.json` and the `src/build.json` entry are Task 2's Step 0, right before the first source file)

**Files:**
- Create: `skills/agent-harness-instruction-files/SKILL.md` (by the scaffold command)
- Modify: `.claude-plugin/marketplace.json` (by the scaffold command), `README.md` (Skills table)

**Interfaces:** Produces the skill folder that the build writes assets into from Task 2 on.

- [ ] **Step 1:** Run `node scripts/skills.mts new agent-harness-instruction-files "Use when a repository's agent instruction files (AGENTS.md, nested node files, CLAUDE.md, scoped rules in .agents/rules, .claude links) must be checked in CI or by hand, when onboarding, updating or removing the instruction-file check, or when its lint output needs explaining."` Expected: `SKILL.md` and a marketplace entry with `source` `./skills/agent-harness-instruction-files`.
- [ ] **Step 2:** Add the README Skills row after the hooked-rules row: `` | [`agent-harness-instruction-files`](skills/agent-harness-instruction-files/SKILL.md) | Check AGENTS.md caps and required lines, the node map, CLAUDE.md, scoped rules and .claude links from each repo's own settings. | ``
- [ ] **Step 3:** Run `node scripts/skills.mts validate`. Expected: exit 0.
- [ ] **Step 4:** Commit: `feat(instruction-files): scaffold the agent-harness-instruction-files skill`.

### Task 2: Settings (tasks.md 1.2)

**Files:**
- Create: `src/instruction-files/tool.json`, `src/instruction-files/lib/settings.mts`, `lib/settings.types.mts`, `lib/finding.types.mts`, `lib/settings.test.mts`
- Modify: `src/build.json`

**Interfaces:**
- Consumes: `readHarnessConfig(repoRoot)` and `ConfigError` from `../../shared/lib/config.mts`.
- Produces: `export const TOOL = 'instruction-files'`; `export const NO_SECTION = 'no "instruction-files" section; run install'`; `export function parseSettings(section: unknown): SettingsResult`; `export function readSettings(repoRoot: string): SettingsResult & { missing: boolean }` (missing section or file → `{settings: null, errors: [NO_SECTION], missing: true}`; `ConfigError` → its message as the one error).

- [ ] **Step 0: Register the tool before any source file** (the gate's build refuses an unlisted `src/<tool>/` folder): create `src/instruction-files/tool.json` `{ "name": "instruction-files", "version": "0.1.0", "handler": false }` and the `src/build.json` entry in one shell command (either file alone fails the gate's build), adding to `src/build.json` `tools`: `"instruction-files": { "skill": "agent-harness-instruction-files", "shared": ["lib/config.mts", "lib/state.mts", "lib/install.mts", "lib/telemetry.mts"] }`. Run `node scripts/build.mts`; expected exit 0.
- [ ] **Step 1: Write the failing tests** in `settings.test.mts` (plain `node:test`, no git), using the message table below:
  - `parseSettings({})` → settings equal to `{root:{path:'AGENTS.md',cap:40,lines:[]}, nodes:{paths:[],cap:40,lines:[]}, claudeMd:'none', legacy:{}, rules:null, links:null}`, errors `[]`.
  - `nodes.cap` defaults to `root.cap`: `parseSettings({root:{cap:60}}).settings.nodes.cap === 60`.
  - `rules: {}` → `{dir:'.agents/rules', cap:24000, repoCap:4096, alwaysOn:null, moved:null}`; `links: {}` → `{rules:false, skills:false}`.
  - Message table (exact text; `<k>` is the dotted key such as `instruction-files.root.cap`):

    | Case | Message |
    |---|---|
    | section not an object | `"instruction-files" must be an object` |
    | nested key not an object | `"<k>" must be an object` |
    | unknown key | `unknown key "<key>" in "<object>"` |
    | wrong scalar or list type | `"<k>" must be a string` / `a boolean` / `a list of strings` / `an object of strings` |
    | cap not a positive integer | `"<k>" must be a positive integer` |
    | `root.path` empty, with `/`, or `CLAUDE.md` | `"instruction-files.root.path" must be a file name at the repository root, not "<v>"` (for `CLAUDE.md`: `"instruction-files.root.path" must not be "CLAUDE.md"`) |
    | node folder empty, absolute, `..`, trailing `/` | `node folder "<v>" must be a relative folder without ".." or a leading or trailing "/"` |
    | node folder repeated | `node folder "<v>" is listed twice` |
    | two folders, one scope | `node folders "<a>" and "<b>" share the scope "<name>"` |
    | scope `repo` | `node folder "<v>" has the reserved scope name "repo"` |
    | `claudeMd` value | `"instruction-files.claudeMd" must be "none", "import" or "symlink", not "<v>"` |
    | `legacy` key `CLAUDE.md` | `legacy pattern "CLAUDE.md" is not allowed; claudeMd decides CLAUDE.md` |
    | `legacy` key matching `root.path` | `legacy pattern "<p>" matches the root file "<root.path>"` |
    | `legacy` value empty | `legacy pattern "<p>" needs a non-empty hint` |
    | `rules.dir` bad | `"instruction-files.rules.dir" must be a relative folder without ".." or a trailing "/", not "<v>"` |
    | `alwaysOn` entry bad | `always-on rule "<v>" must be a file name "repo-<topic>.md"` |
    | `moved` key bad | `moved rule "<k>" must be a "<scope>-<topic>.md" name of a configured scope` |
    | `moved` value bad | `moved rule "<k>" must point to a relative path without "..", not "<v>"` |
    | `links.rules` without `rules` | `"instruction-files.links.rules" needs a "rules" section` |

  - One assertion per row, each checking the exact message, e.g. `parseSettings({root:{cap:40, colour:1}}).errors` deep-equals `['unknown key "colour" in "instruction-files.root"']`; top level `unknown key "x" in "instruction-files"`; `cap: 0` → `"instruction-files.root.cap" must be a positive integer`; `root.path` `'a/AGENTS.md'`, `''`, `'CLAUDE.md'`; node folder `'/abs'`, `'a/../b'`, `'a/'`, `''`, duplicate `['a','a']`; `['x/host','y/host']` → `node folders "x/host" and "y/host" share the scope "host"`; `['repo']`; `claudeMd: 'both'`; `legacy: {'CLAUDE.md': 'x'}`; `legacy: {'AGENTS.md': 'x'}` (matches `root.path`); `legacy: {'a': ''}`; `rules.dir` `''`, `'/r'`, `'../r'`, `'r/'`; `rules.alwaysOn: ['other.md']`; `rules.moved: {'bad.md': 'x'}` (no known scope), `{'repo-a.md': '../x'}`; `links: {rules: true}` without `rules`.
  - Any error → `settings === null`.
  - `readSettings` on a temp folder without `.agents/harness.json` → `{settings:null, errors:[NO_SECTION], missing:true}`; with `{"other-tool": {"x":1}}` → same; with `{"instruction-files": {}, "other-tool": {"x":1}}` → no errors; with text `{` → one error containing `is not valid JSON`. (Temp folders via `mkdtempSync`; no git.)
- [ ] **Step 2:** Run `node scripts/unit-tests.mts src/instruction-files/lib/settings.test.mts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `parseSettings` as one small validator per key (`rootSettings`, `nodeSettings`, `legacySettings`, `rulesSettings`, `linksSettings`) pushing messages into a shared `errors: string[]`; the scope check uses `scopeName(folder) = folder.split('/').at(-1)`. Keep each function under the Biome limits.
- [ ] **Step 4:** Run the same command. Expected: PASS. Run `pnpm run typecheck` and `pnpm run lint`. Expected: exit 0.
- [ ] **Step 5:** Commit: `feat(instruction-files): parse the instruction-files config section`.

### Task 3: install, update and check commands (tasks.md 1.3)

**Files:**
- Create: `src/instruction-files/cli.mts`, `cli.types.mts`, `cli.test.mts`

**Interfaces:**
- Consumes: `readSettings`, `TOOL`, `NO_SECTION` (Task 2); `installTool`, `checkTool`, `ensureSection`, `requireNode24` (`shared/lib/install.mts`); `isWorkTree`, `showToplevel` (`shared/lib/state.mts`).
- Produces: `export async function main(argv: string[], io?: {out?: (s: string) => unknown; err?: (s: string) => unknown}): Promise<number>`; usage `usage: node cli.mjs install|update|check|lint [--repo DIR]` (exit 2 on an unknown command, 1 on an unknown argument).

- [ ] **Step 1: Write the failing tests** in `cli.test.mts` on temp folders made git-like with a `.git` folder (the unit preload already installs `fsGitLookup()` for `isWorkTree`, `tests/support/unit-preload.mts:47`):
  - `main(['check', '--repo', dir])` where `.agents/harness.json` lacks the section → exit 1, stderr contains `instruction-files: .agents/harness.json: no "instruction-files" section; run install`.
  - section `{"root": {"colour": 1}}` → `check` stderr contains `instruction-files: .agents/harness.json: unknown key "colour" in "instruction-files.root"`.
  - `main(['frobnicate'])` → 2; `main(['check', '--bogus'])` → 1 with `unknown argument --bogus`.
- [ ] **Step 2:** Run `node scripts/unit-tests.mts src/instruction-files/cli.test.mts`. Expected: FAIL.
- [ ] **Step 3:** Implement `install(repoRoot, mode, io)`: `requireNode24()` (refuse with its message), `isWorkTree` (refuse `<repo> is not a git work tree`), `readSettings` (refuse with `.agents/harness.json: <error>` lines when `!missing && errors.length`, a `ConfigError` included); all refusals before any write; then `installTool({sourceDir: HERE, repoRoot, mode})`, then `ensureSection(repoRoot, TOOL, {})` with the message `added "instruction-files": {} to .agents/harness.json`. Implement `check(repoRoot, io)`: `checkTool` issues plus `readSettings` errors, each line `instruction-files: <issue>` (section errors as `.agents/harness.json: <error>`), success `instruction-files: ok`. `defaultRepo()` copied from `src/hooked-rules/cli.mts`. The `isScript` block as in hooked-rules.
- [ ] **Step 4:** Run the tests, `pnpm run build`, `pnpm run typecheck`, `pnpm run lint`. Expected: PASS / exit 0; `skills/agent-harness-instruction-files/assets/instruction-files/cli.mjs` exists.
- [ ] **Step 5:** Commit: `feat(instruction-files): add install, update and check`.

### Task 4: Register the tool in the passing lists (tasks.md 1.4)

**Files:**
- Modify: `tests/support/assets.mts`, `tests/integrations/build/no-tests-shipped.test.mts:21`, `scripts/skills/pages.test.mts:713`, `.agents/hooked-rules/repo-harness-tools.md:3`

- [ ] **Step 1:** Add `instructionFiles: join(root, 'skills', 'agent-harness-instruction-files', 'assets', 'instruction-files')` to `ASSETS`; add `'agent-harness-instruction-files'` to `assetRoots` and to the `pages.test.mts` skill list; add `"agent-harness-instruction-files"` and `"agent-harness-instruction-files:agent-harness-instruction-files"` to the rule's `skills:` list.
- [ ] **Step 2:** Run `node .agents/harness/hooked-rules/cli.mjs check` and `node .agents/harness/hooked-rules/cli.mjs pointers --check` (run `pointers` without `--check` if it reports stale), then `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/build/no-tests-shipped.test.mts` and `node scripts/unit-tests.mts scripts/skills/pages.test.mts`. Expected: all pass.
- [ ] **Step 3:** Commit: `chore(harness): register the instruction-files tool in test lists and rule triggers`.

### Task 5: Snapshot and in-memory snapshot (tasks.md 2.1)

**Files:**
- Create: `src/instruction-files/lib/snapshot.mts`, `lib/snapshot.types.mts`, `tests/support/instruction-snapshot.mts`, `tests/support/instruction-snapshot.test.mts`

**Interfaces:**
- Produces: `export class GitError extends Error`; `export function execGit(repoRoot: string): GitRunner` (message `git <args> failed in <repoRoot>: <stderr whitespace-collapsed>`); `export function gitSnapshot(repoRoot: string, run?: GitRunner, platform?: string): Snapshot`; `export function normalizeText(text: string): string` (CRLF and lone CR → LF).
- Produces (test support): `export function memorySnapshot(spec: { files?: Record<string, string>; untracked?: string[]; links?: Record<string, string>; untrackedLinks?: Record<string, string>; committedLinks?: Record<string, string>; standIns?: Record<string, string>; dirs?: string[]; unreadable?: string[]; platform?: string }): Snapshot` —
  - `files`: tracked regular files (mode `100644`); `untracked`: keys of `files` that are not in `index`;
  - `links`: tracked links present in the worktree (mode `120000`); `untrackedLinks`: worktree links not in `index`;
  - `committedLinks`: index-only links absent from the worktree (`blob` returns the target); `standIns: Record<string, {content: string; target: string}>`: worktree regular files whose index entry is a link with `target`;
  - `dirs`: real directories; `unreadable`: listed paths whose `read` returns `null`.
  - Every index path is in `files` (sorted), including committed links absent from the worktree, as `git ls-files -c` lists them; untracked entries are in `files` too. `links` holds the paths of `links`, `untrackedLinks`, `committedLinks` and `standIns`.
  - `readlink(p) !== null` is the link test (`requiredLink` uses it); `lexists` is true for every worktree entry, links included.

- [ ] **Step 1: Write the failing test** `instruction-snapshot.test.mts`: a `memorySnapshot` with each kind answers `files` (sorted), `index`, `links`, `read` (CRLF normalised), `size` (UTF-8 byte length), `readlink`, `blob`, `lexists`, `isDir` as described. Unit test `normalizeText('a\r\nb\rc')` → `'a\nb\nc'`.
- [ ] **Step 2:** Run `node scripts/unit-tests.mts tests/support/instruction-snapshot.test.mts`. Expected: FAIL.
- [ ] **Step 3:** Implement both. `gitSnapshot` runs `ls-files -z -co --exclude-standard` and `ls-files -s -z` once each, builds `links` as veles `list_links`, reads with `readFileSync(path).toString('utf8')` then `normalizeText`, `null` on any read error; `blob` runs `cat-file -p <sha>`.
- [ ] **Step 4:** Run the test, typecheck, lint. Expected: PASS. (The git-backed builder is tested in Task 14.)
- [ ] **Step 5:** Commit: `feat(instruction-files): add the repository snapshot`.

### Task 6: Required link judgement (tasks.md 2.2)

**Files:** Create `src/instruction-files/lib/required-link.mts`, `required-link.test.mts`

**Interfaces:** Produces `export function requiredLink(snap: Snapshot, path: string, expected: string): Finding[]`, porting `_check_required_link` and `_link_standin` with veles messages (`is missing; expected a symlink to \`<expected>\``, `is a real directory, not a symlink to …`, `points to \`<a>\`; expected \`<e>\``, `is committed as a regular file, not a symlink to …`, `is missing from the worktree; expected a symlink to …`, and the stand-in text; stand-in `warning` when `snap.platform === 'win32'`, else `error`).

- [ ] **Step 1:** Tests, one per state, on `memorySnapshot`: missing; untracked link right; untracked link wrong; untracked real dir; untracked regular file (stand-in, error on `linux`, warning on `win32`); tracked as regular file (mode `100644`); tracked link right; tracked link wrong; tracked link absent from worktree; tracked link stand-in with right committed target (one stand-in finding); with wrong committed target (stand-in plus `points to`).
- [ ] **Step 2:** Run; expect FAIL. **Step 3:** Implement with one helper per branch (untracked, tracked). **Step 4:** Run, typecheck, lint; expect PASS.
- [ ] **Step 5:** Commit: `feat(instruction-files): judge a required symlink`.

### Task 7: Legacy paths (tasks.md 3.1)

**Files:** Create `src/instruction-files/lib/legacy.mts`, `legacy.test.mts`

**Interfaces:** Produces `export function legacyFindings(s: Settings, snap: Snapshot): Finding[]` — for each file in `snap.files` (sorted) whose basename is not `CLAUDE.md`, the first matching pattern in config order gives `error <path>: is a legacy path; <hint>`.

- [ ] **Step 1:** Tests: `veles: test_claude_local_and_dot_claude_md_fail` (the `CLAUDE.local.md` part, with `legacy: {'CLAUDE.local.md': '…'}`), `veles: test_contribution_md_fails` (`{'CONTRIBUTION.md': 'is a legacy misspelling of CONTRIBUTING.md'}`), `veles: test_opencode_dir_and_claude_commands_fail` (`.opencode/`, `.claude/commands/`); basename in a subfolder; exact path `docs/old.md` matches only that path; `CLAUDE.md` never reported even under a matching folder prefix; empty `legacy` → none.
- [ ] **Step 2–4:** fail, implement, pass (+ typecheck, lint).
- [ ] **Step 5:** Commit: `feat(instruction-files): report legacy paths`.

### Task 8: Root, nodes and node map (tasks.md 3.2)

**Files:** Create `src/instruction-files/lib/text.mts`, `text.test.mts`, `lib/files.mts`, `files.test.mts`

**Interfaces:**
- Produces: `export function lineCount(text: string): number` (D5: normalised text, drop one trailing `\n`, count `split('\n')`, `''` → 0); `export function hasLine(text: string, line: string): boolean` (some `l.trim() === line.trim()`).
- Produces: `export function nestedFiles(s: Settings, snap: Snapshot): string[]` (sorted union of `<p>/<root.path>` for `nodes.paths` and tracked `*/<root.path>` other than the root); `export function fileFindings(s: Settings, snap: Snapshot): Finding[]` (root, then nodes, then node map; messages per the D5 table).

- [ ] **Step 1:** `text.test.mts`: `lineCount('a\nb\n') === 2`, `lineCount('a\nb') === 2`, `lineCount('') === 0`, `lineCount('a\n\n') === 2`; `hasLine('x\n  ## Rules  \n', '## Rules')`; `!hasLine('prefix ## Rules', '## Rules')`.
- [ ] **Step 2:** `files.test.mts`, settings carrying the veles notices (`root.lines: [NOTICE_ROOT]`, `nodes.lines: [NOTICE_NESTED, '## Rules']`, `nodes.paths` the twelve veles node folders, caps 40), ports: `veles: test_agents_line_boundaries` (40 passes, 41 fails with `has 41 lines; the cap is 40 lines`, for the root and a node), `veles: test_nested_missing_rules_section_fails` (`is missing the required line "## Rules"`), `veles: test_crlf_agents_md_notice_still_matches`, `veles: test_missing_notice_fails`, `veles: test_missing_node_file_fails` (`is a required AGENTS.md and is missing`), `veles: test_unlisted_nested_agents_md_fails`, `veles: test_extra_nested_agents_md_without_notice_or_rules_fails`, `veles: test_listed_missing_file_fails`; plus: missing root → `is missing`; a lone-CR file `a\rb\r` counts 2 lines; a required node folder absent from the snapshot is one finding (Review Focus); map line ``- `docs/ä b/` — x`` is not matched (no spaces in the regex, as veles).
- [ ] **Step 3–4:** fail, implement, pass. The map regex is `` /^-\s+`([^`\s]+)\/`\s+—/ ``; strip leading and trailing `/` from the match and skip an empty name, as veles (`check.py:544-546`).
- [ ] **Step 5:** Commit: `feat(instruction-files): check the root file, node files and node map`.

### Task 9: CLAUDE.md mode (tasks.md 4.1)

**Files:** Create `src/instruction-files/lib/claude-md.mts`, `claude-md.test.mts`

**Interfaces:** Consumes `nestedFiles` (Task 8), `requiredLink` (Task 6). Produces `export function claudeMdFindings(s: Settings, snap: Snapshot): Finding[]` (D6: places are the folders of the root and nested files present in `snap.files`; places' findings by sorted path, then strays by sorted path).

- [ ] **Step 1:** Tests: `veles: test_nested_claude_md_fails` and the `CLAUDE.md` / `.claude/CLAUDE.md` part of `veles: test_claude_local_and_dot_claude_md_fail` under `none` (`must not exist; claudeMd is "none"`); `import`: `@AGENTS.md`, `@AGENTS.md\n`, `@AGENTS.md\r\n` pass; `@AGENTS.md\nmore` → `must be exactly "@AGENTS.md"`; missing → `is missing; expected the one-line import "@AGENTS.md"`; a symlink → `must be a regular file holding "@AGENTS.md", not a symlink`; a present node `android/AGENTS.md` needs `android/CLAUDE.md`; a missing required node needs none; `misc/CLAUDE.md` → `is not next to a checked AGENTS.md`; `symlink`: correct link passes, target `README.md` → `points to \`README.md\`; expected \`AGENTS.md\``, regular file, missing, stray. With `root.path` `GUIDE.md`, `import` expects `@GUIDE.md`.
- [ ] **Step 2–4:** fail, implement, pass.
- [ ] **Step 5:** Commit: `feat(instruction-files): check CLAUDE.md by mode`.

### Task 10: Frontmatter parser (tasks.md 5.1)

**Files:** Create `src/instruction-files/lib/py-repr.mts`, `py-repr.test.mts`, `lib/frontmatter.mts`, `frontmatter.test.mts`

**Interfaces:** Produces `export function pyRepr(value: string): string` (D7), ported from `scripts/skills/pyformat.mts` (read it; copy its quote choice and escaping into `lib/py-repr.mts`; the tool cannot import `scripts/`); `export class FrontmatterError extends Error`; `export function parseFrontmatter(text: string): Record<string, string | string[]>` with the veles messages (`%r` → `pyRepr`), allowed keys `trigger`, `globs`, `paths`.

- [ ] **Step 1:** `pyRepr("a") === "'a'"`, `pyRepr("it's") === "\"it's\""`, `pyRepr("a'\"b") === "'a\\'\"b'"`, `pyRepr("t\tx") === "'t\\tx'"`, `pyRepr("\u2028") === "'\\u2028'"`. Frontmatter ports: `veles: test_frontmatter_parses_supported_forms`, `veles: test_frontmatter_decodes_quoted_escapes`, `veles: test_frontmatter_rejects_unsupported_yaml` (each rejected input asserts the exact veles message text), `veles: test_frontmatter_strips_bom`, `veles: test_crlf_rule_parses`.
- [ ] **Step 2–4:** fail, implement as a line loop with a `block_key` state like veles, split into small helpers, pass.
- [ ] **Step 5:** Commit: `feat(instruction-files): parse the restricted rule frontmatter`.

### Task 11: Scoped rules (tasks.md 5.2)

**Files:** Create `src/instruction-files/lib/scopes.mts`, `scopes.test.mts`, `lib/rules.mts`, `rules.test.mts`

**Interfaces:**
- Produces: `export interface Scope { name: string; folder: string | null; agents: string }` (in `scopes.types.mts`); `export function scopes(s: Settings): Scope[]` (`repo` → `{folder: null, agents: root.path}`; each node → `{name: last segment, folder, agents: '<folder>/<root.path>'}`); `export function scopeFor(name: string, all: Scope[]): Scope | null` (longest `name.startsWith(scope + '-')`); `export function ruleReferences(s: Settings, snap: Snapshot): Map<string, Set<string>>` (scope file → rule paths, regex with `rules.dir` escaped).
- Produces: `export function ruleFindings(s: Settings, snap: Snapshot): Finding[]` (`[]` when `s.rules === null`); messages per veles `check_rules` with `.agents/rules/` replaced by `<rules.dir>/`; moved names skipped from the per-file checks and from "referenced but does not exist".

- [ ] **Step 1:** `scopes.test.mts`: `veles: test_scopes_map_is_exact` (the twelve veles node folders give exactly veles's `SCOPES` names and patterns), `scopeFor` longest-prefix cases. `rules.test.mts` ports, each on `memorySnapshot`: `test_rule_in_subdirectory_fails`, `test_unknown_scope_name_fails`, `test_scope_resolved_by_longest_known_prefix`, `test_rule_size_caps`, `test_unknown_frontmatter_key_fails`, `test_repo_rule_with_globs_fails`, `test_repo_rule_must_be_always_on`, `test_node_rule_globs_must_be_list`, `test_node_rule_scalar_paths_fails`, `test_node_rule_globs_paths_must_match`, `test_node_rule_pattern_must_be_inside_scope`, `test_node_rule_accepts_multiple_patterns_inside_scope`, `test_scripts_rule_scope` (fixture: a `scripts` rule with `globs: ["scripts/verify-commands.json"]`), `test_node_rule_rejects_parent_directory_traversal`, `test_node_rule_rejects_pattern_outside_scope`, `test_brace_expansion_fails`, `test_node_rule_requires_trigger_glob`, `test_rule_not_listed_by_scope_agents_md_fails`, `test_repo_rules_listed_by_root`, `test_listed_rule_file_missing_fails`, `test_reference_must_match_whole_rule_path`, `test_reference_prefix_does_not_fail_as_missing`, `test_empty_topic_fails`, `test_oversized_rule_skips_content_parsing` (assert `read` is never called for it), each titled `veles: <name>`; plus `rules` null → `[]` with a badly named file present; `rules: {}` with no `.agents/rules` folder → `[]`; a custom `rules.dir` `docs/rules` appears in messages.
- [ ] **Step 2–4:** fail, implement (size from `snap.size` before `read`), pass.
- [ ] **Step 5:** Commit: `feat(instruction-files): check scoped rules`.

### Task 12: Always-on and moved rules (tasks.md 5.3)

**Files:** Create `src/instruction-files/lib/rule-sets.mts`, `rule-sets.test.mts`

**Interfaces:** Consumes `scopeFor`, `ruleReferences` (Task 11). Produces `export function alwaysOnFindings(s: Settings, snap: Snapshot): Finding[]` (`[]` unless `rules?.alwaysOn`), `export function movedFindings(s: Settings, snap: Snapshot): Finding[]` (`[]` unless `rules?.moved`); messages per veles with "the three" → "the" and `.agents/rules/` → `<rules.dir>/`.

- [ ] **Step 1:** Ports: `veles: test_extra_repo_rule_rejected` (a moved `repo-*` rule present is not also reported as an extra always-on rule, as veles `check.py:827`), `veles: test_missing_always_on_listing_rejected`, `veles: test_root_lists_the_three_always_on_repo_rules` (fixture: `alwaysOn` of three names, root lists all three → none), `veles: test_old_rule_present`, `veles: test_old_rule_listed`, `veles: test_old_rule_listed_by_a_node`, `veles: test_old_rule_present_and_listed`, `veles: test_moved_rule_left_behind`, `veles: test_moved_rule_target_missing`; each set absent → `[]`.
- [ ] **Step 2–4:** fail, implement, pass.
- [ ] **Step 5:** Commit: `feat(instruction-files): check always-on and moved rules`.

### Task 13: .claude links (tasks.md 6.1)

**Files:** Create `src/instruction-files/lib/links.mts`, `links.test.mts`

**Interfaces:** Consumes `requiredLink` (Task 6). Produces `export function linkFindings(s: Settings, snap: Snapshot): Finding[]` (`[]` when `s.links === null`; rules link `.claude/rules` → `../<rules.dir>`; skills from `.agents/skills/<name>/…` except `.openspec-target`, links `../../.agents/skills/<name>`, then orphans under `.claude/skills/`).

- [ ] **Step 1:** Ports titled `veles: …`: `test_missing_rules_symlink_fails`, `test_rules_regular_file_fails_on_linux_warns_on_windows`, `test_wrong_symlink_target_fails`, `test_skill_without_link_fails`, `test_untracked_skill_with_link_is_not_a_false_positive`, `test_orphan_claude_skill_link_fails`, `test_tracked_ghost_skill_directory_fails`, `test_untracked_ghost_skill_directory_fails`, `test_regular_file_replacing_skill_link_fails`, `test_wrong_skill_link_target_fails`, `test_openspec_target_marker_excluded`, `test_dot_claude_skill_marker_directory_fails`; plus `links` null → `[]`; `links.skills` only → no `.claude/rules` finding.
- [ ] **Step 2–4:** fail, implement, pass.
- [ ] **Step 5:** Commit: `feat(instruction-files): check .claude rules and skills links`.

### Task 14: lint command and its integration tests (tasks.md 7.1, 7.2)

**Files:**
- Create: `src/instruction-files/lib/lint.mts`, `lint.test.mts`, `tests/integrations/instruction-files/lint.test.mts`
- Modify: `src/instruction-files/cli.mts`, `package.json` (`test:tools`)

**Interfaces:**
- Produces: `export const GROUPS: ReadonlyArray<(s: Settings, snap: Snapshot) => Finding[]>` in D4 order (legacy, root+nodes+map, CLAUDE.md, rules, always-on, moved, links); `export function lint(s: Settings, snap: Snapshot): Finding[]`; `export function formatFinding(f: Finding): string` (`${severity} ${path}: ${message}`); `export function exitCode(fs: Finding[]): 0 | 1`.
- Produces: `export function runLint(repoRoot: string, out: (s: string) => unknown, run?: GitRunner, workTree?: (dir: string) => boolean): number` in `lib/lint.mts`, called by the CLI `lint` with the defaults `execGit(repoRoot)` and `isWorkTree`: `workTree` false → `error <repo>: <repo> is not a git work tree`; build `gitSnapshot(repoRoot, run)` (a `GitError` → `error <repo>: <message>`); `readSettings` errors → `error .agents/harness.json: <e>` each; findings; no finding → `instruction-files: ok`. All lines go to `out` (stdout).

- [ ] **Step 1: Unit tests** (`lint.test.mts`): `veles: test_clean_fixture_passes` (on platform `linux` and `win32`) and `veles: test_clean_fixture_has_no_findings` on a full clean `memorySnapshot` with root, nodes, `claudeMd: 'none'`, `legacy`, `rules` (alwaysOn, moved) and `links` set → `[]`; group order on a snapshot with one finding per group; `formatFinding`; `exitCode` 0 for warnings only; `runLint(dir, out, run, () => true)` with a `run` that throws `new GitError('git ls-files -z -co --exclude-standard failed in <dir>: fatal: bad index')` prints exactly `error <dir>: git ls-files -z -co --exclude-standard failed in <dir>: fatal: bad index` and returns 1; `runLint(dir, out, run, () => false)` prints one `error <dir>: <dir> is not a git work tree` line. (`veles: test_main_reports_findings` needs git, so it is ported in Step 2.) A `blob` that throws `GitError` inside a group (a stand-in judged by `requiredLink`) also gives one `error <dir>: <message>` line and 1: `runLint` wraps both `gitSnapshot` and `lint(s, snap)`.
- [ ] **Step 2: Integration tests** (`tests/integrations/instruction-files/lint.test.mts`, built CLI `join(ASSETS.instructionFiles, 'cli.mjs')`, `tempRepo()` fixtures written by the test): clean → stdout `instruction-files: ok`, exit 0; one fixture each for the first acceptance criterion's items (over cap, missing node file, map entry without file, file without entry, missing notice, `CLAUDE.md` broken under `none`, `import`, `symlink`, legacy path) asserting the exact line and exit 1; `veles: test_main_reports_findings`; `veles: test_invalid_root_reports_environment_failure` (the missing-folder half: `--repo` a plain temp folder → one line `error <folder>: …`, exit 1; the broken-`.git` half is the Step 1 unit test with a throwing runner, since `isWorkTree` answers first in Node); `veles: test_list_files_ignores_ignored_and_keeps_untracked`, `veles: test_list_files_drops_nested_worktree_directory_entry` and `veles: test_untracked_symlink_is_reported_as_link` (these import the built `lib/snapshot.mjs` with `importAsset(join(ASSETS.instructionFiles, 'lib', 'snapshot.mjs'))` and assert on `gitSnapshot(dir).files` and `.links`); `core.symlinks=false` checkout of a committed `.claude/rules` link → stand-in error on Linux; a rules-and-links fixture with one bad rule and one bad link; missing section, missing file, unparsable and unreadable (`chmod 000`, skipped when running as root) `.agents/harness.json`, each one line, exit 1; a tracked `docs/ä b/AGENTS.md` listed as unlisted (path printed raw); the installed copy run without `--repo` from the repo root finds the repo; a tracked `AGENTS.md` holding the bytes `ff fe 41` plus 70 lines gives the cap finding, not a crash.
- [ ] **Step 3:** Add `\"tests/integrations/instruction-files/**/*.test.mts\"` to the integration part of `test:tools`.
- [ ] **Step 4:** Implement; `pnpm run build`; run `node scripts/unit-tests.mts src/instruction-files/lib/lint.test.mts` and `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/instruction-files/lint.test.mts`. Expected: PASS. Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/build/suites.test.mts`. Expected: PASS (the new glob matches a file).
- [ ] **Step 5:** Commit: `feat(instruction-files): add the lint command`.

### Task 15: install/update/check integration tests (tasks.md 7.3)

**Files:** Create `tests/integrations/instruction-files/cli.test.mts`

- [ ] **Step 1:** Tests modelled on `tests/integrations/hooked-rules/cli.test.mts`: fresh install in a `tempRepo()` with a 10-line `AGENTS.md` (folder, lock entry with version `0.1.0`, `"instruction-files": {}` added, `check` and `lint` exit 0, no `.claude/settings.json` or `opencode.json` created, telemetry file created under the isolated home); repeated install → exit 0 and `git status --porcelain` empty after committing the first; update from an older version (rewrite the copy's `tool.json` version to `0.0.1` and the lock entry's version and hash, remove one file from both, then `update` → folder equals the assets, lock `0.1.0`); edited copy → `update` exit 1 naming the file, nothing changed; tampered, missing and extra copied file → `check` exit 1 naming it; install outside a git work tree refused; unknown key → `install` refuses with no file changed, `check` fails naming it; `"other-tool": {"x": 1}` ignored.
- [ ] **Step 2:** Run it. Expected: PASS (the commands exist since Task 3; fix the CLI if a case fails).
- [ ] **Step 3:** Commit: `test(instruction-files): cover install, update and check`.

### Task 16: Skill content (tasks.md 8.1)

**Files:** Create `scripts/skill-tests/agent-harness-instruction-files.test.mts`; Modify `skills/agent-harness-instruction-files/SKILL.md`

- [ ] **Step 1: Test and skill together** (the gate runs the new test on each edit, so write the SKILL.md in the same step): the test reads the SKILL.md; asserts headings `## Onboard`, `## Update`, `## Remove`, `## Config`, `## Lint output` exist and the text contains `untrusted` and names `.agents/harness.json` and `.agents/harness/`. 
- [ ] **Step 2:** Write the SKILL.md: what it checks; Config (the D3 table and each group's settings, with the veles-style example and this repo's example); Lint output (format, exit codes, warning case, config and environment lines); Onboard (install with `--repo`, choose cap, nodes, lines, `claudeMd`, `legacy`, optional `rules`/`links`; add `check` and `lint` to CI; run `lint`); Update (run `update`, review the diff, run `check` and `lint`; source repo note on `src/instruction-files/` and the `tool.json` bump); Remove (folder, lock entry, config key, CI steps, local verify references); the untrusted-checkout warning. Keep under 500 lines.
- [ ] **Step 3:** Run the test, `node scripts/skills.mts validate`, `claude plugin validate .`. Expected: pass.
- [ ] **Step 4:** Commit: `docs(instruction-files): write the skill`.

### Task 17: Onboard this repository (tasks.md 9.1)

**Files:** Modify `tests/integrations/build/vendored.test.mts:9-13`, `package.json` (`harness:update`), `.agents/harness.json`, `.agents/harness/lock.json`; Create `.agents/harness/instruction-files/**` (by install)

- [ ] **Step 1:** Run `pnpm run build` and `node skills/agent-harness-instruction-files/assets/instruction-files/cli.mjs install`. Then set the section to `{"root": {"cap": 60}, "claudeMd": "import", "legacy": {"CLAUDE.local.md": "personal instructions are not shared; put shared guidance in AGENTS.md"}}`.
- [ ] **Step 2:** Only now add `['instruction-files', 'agent-harness-instruction-files']` to `TOOLS` and append `&& node skills/agent-harness-instruction-files/assets/instruction-files/cli.mjs update` to `harness:update`.
- [ ] **Step 3:** Run `node .agents/harness/instruction-files/cli.mjs check` and `node .agents/harness/instruction-files/cli.mjs lint`. Expected: `instruction-files: ok` from both, exit 0. Run the vendored test; expected PASS. Run `pnpm run harness:update` then `git status --porcelain`; expected only the files of this task.
- [ ] **Step 4:** Commit: `chore(harness): install the instruction-file check in this repository`.

### Task 18: CI and the verify command (tasks.md 9.2)

**Files:** Modify `.github/workflows/validate.yml` (after the pointer-block step), `scripts/affected.mts`, `scripts/affected.test.mts`, `scripts/verify.mts:41,139-150`, `scripts/verify.test.mts`, `scripts/verify-phases.mts` (comment), `scripts/verify-phases.test.mts`

**Interfaces:** Produces `export const LINT: string[] = ['node', '.agents/harness/instruction-files/cli.mjs', 'lint']` in `scripts/affected.mts`; `INSTALL_CHECKS` gains `['node', '.agents/harness/instruction-files/cli.mjs', 'check']`; `isInstructionPath(file: string): boolean` (basename `AGENTS.md`, `CLAUDE.md` or `CLAUDE.local.md`; or `.agents/harness.json`; or prefix `.agents/harness/instruction-files/`, `.agents/rules/`, `.claude/`).

- [ ] **Step 1: Failing tests:** `affected.test.mts`: `planChecks(['AGENTS.md'], 'full')` and `'edit'` include `POINTERS` and `LINT`; `['docs/CLAUDE.md']` → contains `LINT`, no test; `['.agents/rules/repo-x.md']` → contains `LINT`; `['README.md']` → `[]` (unchanged); `['openspec/specs/x/spec.md']` → `[]`. `verify.test.mts`: `FULL_CHECKS` deep-equals the old list with the instruction-files `check` after the hooked-rules check and `LINT` after `POINTER_CHECK`; `fullUnits(planner)` contains `LINT` right after `POINTERS`. `verify-phases.test.mts`: `phaseOf(LINT) === 'other'`. Update only the existing assertions these lists change, and list them for the PR: the `AGENTS.md` plans in `affected.test.mts`, `FULL_CHECKS` (`verify.test.mts:105-113`) and `editChecks('AGENTS.md')` in the test "edit of a rule file or AGENTS.md runs the pointer check" (`verify.test.mts:116-118`, now `[POINTER_CHECK, LINT]`).
- [ ] **Step 2:** Run `node scripts/unit-tests.mts scripts/affected.test.mts scripts/verify.test.mts scripts/verify-phases.test.mts`; expect FAIL.
- [ ] **Step 3:** Implement: `staticChecks` adds `LINT` right after `POINTERS` when `paths.some(isInstructionPath)`; `FULL_CHECKS` and `fullUnits()` add `LINT` after `POINTERS`; the `phaseOf` comment names the instruction-file check under `other`. In `validate.yml` add steps `Check the instruction-files install` (`node .agents/harness/instruction-files/cli.mjs check`) and `Check the instruction files` (`node .agents/harness/instruction-files/cli.mjs lint`).
- [ ] **Step 4:** Run the tests and `node .agents/harness/verify-gate/cli.mjs run`; expect PASS. Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/verify.test.mts`; expect PASS (docs-only turn end still runs nothing).
- [ ] **Step 5:** Commit: `ci(instruction-files): run check and lint in CI and the verify command`.

### Task 19: Seeded cap breach (tasks.md 9.3)

**Files:** Create `tests/integrations/instruction-files/seeded.test.mts`

- [ ] **Step 1:** Test: read this repo's `.agents/harness.json`, `AGENTS.md` and `CLAUDE.md`; in a `tempRepo()` write the config, `CLAUDE.md`, and `AGENTS.md` padded with blank-free lines to `cap + 1` lines (`cap` from the config's `instruction-files.root.cap`); run the built `lint`; expect exit 1 and the line `error AGENTS.md: has <cap+1> lines; the cap is <cap> lines`. Also the unpadded copy exits 0.
- [ ] **Step 2:** Run it; expect PASS. Then the seeded run by hand in a scratch folder outside the worktree:
  ```bash
  d=$(mktemp -d); git -C "$d" init -q; mkdir -p "$d/.agents"
  cp .agents/harness.json "$d/.agents/"; cp CLAUDE.md AGENTS.md "$d/"
  n=$(( 61 - $(wc -l < "$d/AGENTS.md") )); for i in $(seq 1 $n); do echo "padding line $i" >> "$d/AGENTS.md"; done   # pad to 61 lines
  git -C "$d" add -A
  node .agents/harness/instruction-files/cli.mjs lint --repo "$d"; echo "exit=$?"
  ```
  Expected: `error AGENTS.md: has 61 lines; the cap is 60 lines` and `exit=1`. Save the command and output to `$(git rev-parse --git-dir)/instruction-files-seeded-run.txt` (outside the worktree); copy it into the apply receipt and the PR description at the end.
- [ ] **Step 3:** Commit: `test(instruction-files): fail lint on a seeded AGENTS.md over the cap`.

### Task 20: Full checks (tasks.md 9.4)

- [ ] **Step 1:** Run `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`, `pnpm run harness:update` then `git status --porcelain` (expect empty), `node .agents/harness/instruction-files/cli.mjs check`, `node .agents/harness/instruction-files/cli.mjs lint`, and `node --run test:tools` (on Node 24.0.0 if available, else in CI). Expected: all exit 0.
- [ ] **Step 2:** Fix anything that fails in the code that caused it; never edit an existing test to pass except the planned assertions of Task 18.
- [ ] **Step 3:** Commit any fixes: `fix(instruction-files): …`.

After Task 20: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says, including the seeded run output and the planned test-assertion changes of Task 18.
