# Port Repo Scripts to TypeScript Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `scripts/skills.py`, `scripts/pages_release.py` and their Python tests with strict TypeScript that behaves the same, then remove Python from the repository's toolchain.

**Architecture:** `scripts/skills.mts` is a thin `parseArgs` CLI with an argparse-compatible layer, over responsibility modules in `scripts/skills/`. Code that runs git takes an injectable `run`, so the unit suite (which blocks child processes) can test it with fakes. Real git, spawned `node` and fake-binary cases live under `tests/integrations/scripts/`. The remaining callers switch only after the TypeScript output matches a recorded Python baseline.

**Tech Stack:** Node 26 (type stripping), TypeScript 7 strict with erasable syntax only, Biome, `node:test`, `yaml@2.9.1`.

**Spec:** `openspec/changes/port-repo-scripts-to-typescript/`: `design.md` D1–D10, `specs/repo-script-tooling/spec.md`, and the deltas. The Python sources are the reference for every message string; copy the strings verbatim.

## Global Constraints

- Strings, exit codes, stdout and stderr order are identical to `scripts/skills.py` and `scripts/pages_release.py`. The one exception is the exception text that ends some messages (design D4): tests assert the prefix only. Argument errors exit 2 with `usage: skills.mts …` followed by `skills.mts <cmd>: error: …`. Help exits 0. Option abbreviations are dropped on purpose.
- `yaml@2.9.1`, exact pin, loaded only by `await import('yaml')` inside the frontmatter reader. Parse with `parseDocument(text, { version: '1.1', uniqueKeys: false, logLevel: 'error', customTags })`. `customTags` is the function form that drops the built-in `tag:yaml.org,2002:bool` and `tag:yaml.org,2002:float` and prepends PyYAML's (design D2); an array form does not override them. Any document error or warning, and any non-scalar map key, becomes the "not valid YAML" error.
- A missing `yaml` gives `yaml is required: pnpm install --frozen-lockfile`, exit 1.
- Lengths are counted in code points (`[...s].length`). Non-string values in messages go through `pyStr` and `pyRepr`.
- File reads turn `\r\n` and `\r` into `\n`. Commit files are decoded with `new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`.
- Entry points use `if (import.meta.main)`.
- Biome limits: cognitive complexity 15 and 80 lines per function. No override, no `biome-ignore`. Erasable syntax only. Type-only declarations go in `*.types.mts`.
- Unit tests start no outside program. Integration tests set `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1` and a test identity on `process.env`.
- JSON output is `JSON.stringify(v, null, 2) + '\n'`. HTML escaping is `&amp; &lt; &gt; &quot; &#x27;`. Skill files are copied as bytes, without their mode. JSON where Python used `ensure_ascii=True` goes through `asciiJson`.
- Commits follow Conventional Commits, for example `refactor: …` and `test: …`.

## Review Focus

1. **An existing empty `--out` directory**: `renameSync` replaces it, as `os.replace` did. Task 5 test: `existing empty out is used`.
2. **`--text=-x` vs `--text -x`**: the first reaches the checker (exit 1), the second exits 2 with `expected one argument`. Task 7.
3. **A SKILL.md with Windows line endings**: it parses as if it had LF endings, because Python's `read_text` normalized them. Task 2 test: `CRLF file parses`.
4. **YAML scalars that 1.1 mode reads differently**: `y`, `n`, `1e3` and `1.0e3` stay strings, `.inf` is Infinity, and `!foo` and `? [a, b]` are errors. Task 2.
5. **A failing `git` in the release picker**: exit 1 and nothing written, never `tag=`. Task 8, and Task 9 with fake binaries.

---

### Task 1: Baseline and dependency

**Files:** Modify `package.json`, `pnpm-lock.yaml`. Create `tests/support/fixtures/skills-cli/*`.

- [x] **Step 1:** Run `pnpm install --frozen-lockfile && pip install -r requirements-dev.txt`.
- [x] **Step 2:** Run `B=$(mktemp -d); python3 scripts/skills.py validate > $B/validate.txt; GITHUB_REPOSITORY=raidenyn/agentic-development-skills python3 scripts/skills.py build-pages --version 0.0.0-dev --out $B/site`, and write `$B` into `apply.md`.
- [x] **Step 2b: argparse golden files.** Run `cp scripts/skills.py $B/skills.mts`, then replace the copy's module docstring with the Node text from design D3. For each case below, run `env -u FORCE_COLOR -u COLUMNS NO_COLOR=1 PYTHON_COLORS=0 python3 $B/skills.mts <argv>` from the repo root and save four files to `tests/support/fixtures/skills-cli/`:
  - `<case>.args`: the argv as a JSON array;
  - `<case>.out` and `<case>.err`: stdout and stderr;
  - `<case>.code`: the exit code.

  The cases:

  | case | argv |
  |---|---|
  | `help` | `["--help"]` |
  | `validate-help` | `["validate", "-h"]` |
  | `no-subcommand` | `[]` |
  | `unknown-subcommand` | `["bogus"]` |
  | `new-one-positional` | `["new", "x"]` |
  | `build-pages-no-out` | `["build-pages", "--version", "1.0.0"]` |
  | `text-dash` | `["check-commit-msg", "--text", "-x"]` |
  | `text-no-value` | `["check-commit-msg", "--text"]` |
  | `text-negative-number` | `["check-commit-msg", "--text", "-1"]` |
  | `text-negative-like` | `["check-commit-msg", "--text", "-1abc"]` |
  | `text-equals-help` | `["check-commit-msg", "--text=--help"]` |
  | `extras-ab` | `["check-commit-msg", "a", "b"]` |
  | `validate-x` | `["validate", "x"]` |
  | `unknown-option` | `["check-commit-msg", "--bogus"]` |
  | `validate-bogus-x-y` | `["validate", "--bogus", "x", "y"]` |
  | `force-value` | `["install-hooks", "--force=1"]` |
- [x] **Step 3:** Run `pnpm add -D -E yaml@2.9.1`. Expected: `"yaml": "2.9.1"`.
- [x] **Step 4:** Commit `build: add yaml and the argparse golden files for the TypeScript port`.

### Task 2: Python formatting helpers and the frontmatter reader

**Files:** Create `scripts/skills/pyformat.mts`, `scripts/skills/frontmatter.mts`, and tests next to them.

**Interfaces — Produces:**
- `class PyFloat`, with a declared `readonly value: number` field set in the constructor (no parameter property, to keep erasable syntax): what the YAML float tag resolves to.
- `isMapping(v: unknown): v is Record<string, unknown>`: true only for plain objects (`Object.getPrototypeOf(v) === Object.prototype`).
- `pyStr(v: unknown): string`: `None`/`True`/`False`; arrays and plain objects through `pyRepr`; a `PyFloat` in Python `repr` form (design D4: shortest digits; exponent form when the decimal exponent is below −4 or at least 16, with a signed exponent of at least two digits; otherwise fixed with `.0` when integral; `inf`, `-inf`, `nan`); a `Date` as `YYYY-MM-DD`; otherwise `String(v)`.
- `asciiJson(json: string): string`: replaces every UTF-16 unit from 0x7f up with `\uXXXX` (lowercase hex, as Python).
- `pyRepr(v: unknown): string`: a string in double quotes when it contains `'` and no `"`, otherwise in single quotes with `'` escaped as `\'`. It escapes `\\`, `\n`, `\r` and `\t`. Every other code point matching `/[\p{C}\p{Z}]/u`, except the plain space, becomes lowercase `\xNN` below 0x100, `\uXXXX` below 0x10000, or `\UXXXXXXXX` above. Arrays as `['a', 'b']`, plain objects as `{'k': v}` with nested values through `pyRepr`, everything else through `pyStr`.
- `type Frontmatter = { data: Record<string, unknown> | null; text: string; error: string | null }`, `readFrontmatter(path: string): Promise<Frontmatter>`. `text` is the normalized text.
- `class MissingYamlError extends Error`.

- [x] **Step 1: Failing tests:**
  - `pyRepr('..') === "'..'"`, `pyRepr('\\') === "'\\\\'"`, `pyRepr('\0') === "'\\x00'"`, `pyRepr("it's") === '"it\'s"'`, `pyRepr('a\'b"c') === "'a\\'b\"c'"`, `pyRepr('x\u00a0y') === "'x\\xa0y'"`, `pyRepr('k\u200bz') === "'k\\u200bz'"`, `pyRepr('\u{e0001}') === "'\\U000e0001'"`, `pyRepr('😀') === "'😀'"`, `pyRepr(['a\x85']) === "['a\\x85']"`, `pyRepr(['foo', 'x-y']) === "['foo', 'x-y']"`, `pyStr(undefined) === 'None'`, `pyStr(true) === 'True'`, `asciiJson(JSON.stringify('a—😀')) === '"a\\u2014\\ud83d\\ude00"'`, `asciiJson(JSON.stringify('a\x7fb')) === '"a\\u007fb"'`, `pyStr({source: 'github', repo: 'o/r'}) === "{'source': 'github', 'repo': 'o/r'}"`, `pyStr(new PyFloat(1)) === '1.0'`, `pyStr(new PyFloat(-0)) === '-0.0'`, `pyStr(new PyFloat(Infinity)) === 'inf'`, `pyStr(new PyFloat(1e16)) === '1e+16'`, `pyStr(new PyFloat(1e-5)) === '1e-05'`, `pyStr(new PyFloat(123456789012345680)) === '1.2345678901234568e+17'`, `pyStr(new PyFloat(0.0001)) === '0.0001'`, `isMapping({})`, `!isMapping(new Date())`, `!isMapping(new PyFloat(1))`, `!isMapping(new Map())`, `pyStr(['a']) === "['a']"`.
  - Frontmatter: `valid block parses`; `CRLF file parses`, with the same `data` as LF; `missing opening fence` → `SKILL.md must start with a '---' YAML frontmatter block`; `unclosed block` → `frontmatter block is not closed with '---'`; `invalid YAML` → the error starts with `frontmatter is not valid YAML: `; `unknown tag !foo is an error`, with nothing written to stderr; `non-mapping` → `frontmatter must be a YAML mapping`; `collection key is an error` for `? [a, b]\n: x`, with nothing written to stderr; `falsy documents are {}` for an empty block, `false`, `0`, `0.0`, `-0.0`, `.0`, `''`, `[]`, an empty `!!set` and an empty `!!omap`; `top-level 1.5 and a date give the mapping error`; `PyYAML scalars`: `yes`→true, `y`→'y', `n`→'n', `1e3`→'1e3', `1.0e3`→'1.0e3', `1.0e+3`→1000, `1_000.5`→1000.5, `.inf`→Infinity, `-.inf`→-Infinity, `.nan`→NaN, `190:20:30.15`→685230.15, `1.5`→1.5 (values as `PyFloat`); `alias key accepted`: `k: &x a\n*x : 2` → `{ k: 'a', a: 2 }`; `all committed SKILL.md files parse`; `duplicate keys keep the last`.
- [x] **Step 2:** Run `pnpm run test:unit` → FAIL.
- [x] **Step 3:** Implement. Normalize line endings after the read, find the end with `indexOf('\n---', 4)` and slice `[4, end)`. Use PyYAML's bool regex `^(?:yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$` and its float regex `^(?:[-+]?(?:[0-9][0-9_]*)\.[0-9_]*(?:[eE][-+][0-9]+)?|\.[0-9_]+(?:[eE][-+][0-9]+)?|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$`, as scalar tags with `default: true`, passed as `customTags: tags => [boolTag, floatTag, ...tags.filter(t => t.tag !== 'tag:yaml.org,2002:bool' && t.tag !== 'tag:yaml.org,2002:float')]`. The float `resolve` strips `_`, maps `.inf`/`.nan`, and folds `:`-separated parts in base 60. Check keys with `visit(doc, { Pair: (_, p) => … })`, resolving `isAlias(p.key) ? p.key.resolve(doc) : p.key` before `isScalar`. The float `resolve` returns `new PyFloat(n)`.
- [x] **Step 4:** Run → PASS.
- [x] **Step 5:** Commit `refactor: port the SKILL.md frontmatter reader to TypeScript`.

### Task 3: validate

**Files:** Create `scripts/skills/validate.mts`, `scripts/skills/validate.test.mts`, `tests/support/skills-repo.mts` (shared by both suites, per the node-test-suites spec).

**Interfaces — Consumes:** `readFrontmatter`, `pyStr`, `pyRepr`. **Produces:** `checkName(name: unknown, where: string, errors: string[]): void`; `validate(root: string, log?: (line: string) => void): Promise<number>`, with every line on stdout; `makeRepo(dir: string, skills: Record<string, Record<string, string>>): Promise<string>`, a port of `make_repo`; and the constants `SPEC_KEYS`, `RESERVED_PREFIXES`, `RESERVED_NAMES`, `MAX_SKILL_LINES = 500` and `NAME_RE`.

- [x] **Step 1: Failing tests.** One test per message, each asserting the exact line and the summary `N skill(s), E error(s), W warning(s)`. The cases:
  - missing SKILL.md;
  - name missing (`name 'None' must match its directory 'a'`);
  - a name of 65 code points; bad characters; a reserved prefix;
  - description missing; a description of 1025 code points that contains emoji (Python counts code points); a description with `<`;
  - `metadata: { version: 1 }`, and `metadata: 2024-01-01`, both giving the metadata error (`isMapping`);
  - the non-spec-key warning with `['foo', 'x-y']`; more than 500 lines;
  - an unreadable marketplace (assert the prefix `error: .claude-plugin/marketplace.json: cannot read: `; the rest is Node's text); a wrong source, and an object source (`found '{'source': 'github', 'repo': 'o/r'}'`); an entry with no folder;
  - a duplicate entry, and a duplicate entry without a name (`plugin 'None' is listed 2 times`);
  - an unlisted skill, where the hint now names `node scripts/skills.mts new`;
  - a symlinked skill folder is validated like a real one (`statSync`).
- [x] **Step 2–4:** Run → FAIL, implement it in small helpers in Python's print order (warnings, then errors, then the summary), run → PASS, and `pnpm run lint` is clean.
- [x] **Step 5:** Commit `refactor: port skills validate to TypeScript`.

### Task 4: new

**Files:** Create `scripts/skills/new.mts` and its test.

**Interfaces — Produces:** `newSkill(name: string, description: string, category: string, root: string, log?: (line: string) => void): Promise<number>`. Errors go to stdout as `error: …`.

- [x] **Step 1: Failing tests:**
  - `scaffolds and lists`: `{{description}}` is replaced by `asciiJson(JSON.stringify(description))`, so `—` becomes `\u2014`; the marketplace entry is `{ name, source, description, category }`; the entries stay sorted; the file ends with a newline; stdout is `Created skills/<n>/SKILL.md and added it to .claude-plugin/marketplace.json`.
  - `existing folder` → `error: skills/<n> already exists`, exit 1.
  - `bad name` together with `description containing '<'` → both errors, exit 1, nothing written.
- [x] **Step 2–4:** Run → FAIL, implement, run → PASS.
- [x] **Step 5:** Commit `refactor: port skills new to TypeScript`.

### Task 5: build-pages

**Files:** Create `scripts/skills/pages.mts` and its test.

**Interfaces — Consumes:** `validate`, `pyRepr`. **Produces:** `class BuildError extends Error`; `checkPublishPath(rel: string): void`; `skillFiles(skillDir: string): string[]`; `claudeMarketplace(market: any, version: string, slug: string): any`; `indexPage(market: any, version: string, slug: string): string`; `htmlEscape(s: string): string`; `buildPages(version: string, out: string, slug: string, root: string): Promise<number>`, with errors on stderr.

- [x] **Step 1: Failing tests.** Port every `BuildPagesTests` case except the CLI and `npx` ones, which go to Task 9. Add:
  - `existing empty out is used`;
  - `failure leaves no catalog`: a skill file with `chmod 0` → exit 1, `out` absent, and no `.build-*` sibling (skipped when `process.getuid?.() === 0`);
  - `non-ASCII is escaped like Python`: a description with `—` appears as `\u2014` in both JSON files and in the HTML snippet;
  - `output directory is world readable`: mode `0o755`;
  - `copied files do not keep the executable bit`: a 0755 source gives an output file without `0o111`;
  - `segment messages use repr`: `path segment '..' is not allowed` and `'\\\\' is not allowed in a published path`;
  - `htmlEscape("<a href='x'>&\"")` → `&lt;a href=&#x27;x&#x27;&gt;&amp;&quot;`;
  - `invalid version` → `error: invalid version '1.0' (expected X.Y.Z)`;
  - `hidden symlink fails`: `skills/a/.env -> ../x` → exit 1 naming `.env`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Implement. `skillFiles` walks with `readdirSync` and runs `lstatSync` on every entry, hidden ones and `__pycache__` included, rejecting symlinks *before* it skips `.`-prefixed names and `__pycache__`. It returns the paths sorted. `buildPages` follows D5: `mkdtempSync(join(dirname(out), '.build-'))`, `writeFileSync(target, readFileSync(src))`, `chmodSync(temp, 0o755)`, then `renameSync(temp, out)`, which replaces an empty directory, and `rmSync(temp, { recursive: true, force: true })` on failure. The version regex is `^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$`.
- [x] **Step 4:** Run → PASS.
- [x] **Step 5:** Commit `refactor: port skills build-pages to TypeScript`.

### Task 6: Commit-message check and install-hooks

**Files:** Create `scripts/skills/git.types.mts`, `scripts/skills/git.mts`, `scripts/skills/commit-msg.mts`, `scripts/skills/hooks.mts`, and tests next to them.

**Interfaces — Produces:**
- `git.types.mts`: `type Run = (cmd: string, args: string[], opts: { cwd: string }) => { status: number | null; stdout: string; error?: Error }`.
- `git.mts`: `realRun: Run`, a `spawnSync` with `encoding: 'utf8'`.
- `commit-msg.mts`: `checkHeader(header: string, limit: number): string | null`, where the length is in code points; `checkCommitMsg(text: string, mode: 'file' | 'title', commentChar?: string): string | null`; `gitCommentChar(cwd: string, run?: Run): string`; `readCommitFile(path: string): string`, which throws on invalid UTF-8, keeps a BOM and normalizes line endings; `checkCommitMsgCli(path: string | undefined, text: string | undefined, run?: Run): number`.
- `hooks.mts`: `NOT_A_CHECKOUT`; `gitToplevel(cwd: string, run?: Run): string | null`; `installHooks(repo: string, force: boolean, run?: Run): number`; `installHooksCli(force: boolean, run?: Run): number`.
- The constants `HEADER_LIMIT = 100`, `TITLE_LIMIT = 92`, `COMMIT_PASS_PREFIXES` and `SCISSORS_TAIL`, copied from Python.

- [x] **Step 1: Failing tests:**
  - Port the pure `CommitMsgTests` cases.
  - `92 code points with emoji are accepted` and `93 are rejected`.
  - `gitCommentChar` with a fake `Run`: `core.commentString` wins, `auto` gives `#`, a missing key falls through, and a spawn error gives `#`.
  - `installHooks` with fakes: already set → `core.hooksPath already .githooks`, exit 0; another value → the refusal, exit 1; `--force` sets it; a git error → `not a git checkout (or git not found)`, exit 1.
  - `invalid UTF-8 → error: cannot read <path>:`; `a BOM before the header fails the check`; `a CRLF file passes`.
- [x] **Step 2–4:** Run → FAIL, implement, run → PASS.
- [x] **Step 5:** Commit `refactor: port check-commit-msg and install-hooks to TypeScript`.

### Task 7: CLI entry and repo-level tests

**Files:** Create `scripts/skills.mts` and `scripts/skills.test.mts`.

**Interfaces — Produces:** `commands`, an object of the five handlers that `main` dispatches through, so tests can stub them; `main(argv: string[], env?: NodeJS.ProcessEnv): Promise<number>`; `if (import.meta.main) process.exitCode = await main(process.argv.slice(2))`.

- [x] **Step 1: Failing tests:**
  - `--help` and `validate -h`: help on stdout, exit 0.
  - `argparse golden files`: for each `<case>.args` in `tests/support/fixtures/skills-cli/`, `main(JSON.parse(args))` with captured stdout and stderr equals the `.out` and `.err` files, and its exit code equals `.code`. This covers the subcommand errors, `unrecognized arguments: b`, `x`, `--bogus` and `--bogus x y`, `the following arguments are required: cmd`, `argument cmd: invalid choice: 'bogus' (choose from …)` and `argument --force: ignored explicit argument '1'`.
  - `root comes from the script, not the cwd`: `process.chdir(tmp)`, then `main(['validate'])` validates this repo and exits 0.
  - `--text=--help` reaches the checker and exits 1. `--text -x` exits 2 with `argument --text: expected one argument`.
  - `both PATH and --text` and `neither` → `error: pass exactly one of PATH or --text`, exit 1.
  - `GITHUB_REPOSITORY=o/r` → `https://github.com/o/r.git`. Unset → the `raidenyn/agentic-development-skills` slug.
  - A stubbed `commands.validate` that throws `MissingYamlError` → stderr is the hint, exit 1.
  - The ports of `ReadmeInstallTest`, `test_committed_marketplace_is_unchanged` and `test_real_repo_publishes_harness_assets`.
- [x] **Step 2–4:** Run → FAIL, implement, run → PASS. Parse with `parseArgs({ strict: false, allowPositionals: true, tokens: true, options })` and classify the tokens in a helper: options that are unknown, extra positionals, a flag that got an inline value, a value option with no value, or with a next argument that argparse treats as an option (`expected one argument`: starts with `-`, longer than one character, no space, not matching `/^-\.?\d/`), and missing positionals or required options. Pick argparse's message from that. The usage strings are constants copied from the golden files. The repo root is `resolve(import.meta.dirname, '..')`.
- [x] **Step 5:** Commit `refactor: add the skills.mts CLI`.

### Task 8: Pages release picker

**Files:** Create `scripts/pages-release.mts` and `scripts/pages-release.test.mts`.

**Interfaces — Consumes:** `Run` and `realRun`. **Produces:** `selectRelease(tagsOnMain: string[], published: string[]): { tag: string | null; error: string | null }`; `lines(cmd: string, args: string[], run?: Run): string[]`, which throws `Error('<cmd> <args…> failed: …')` on a non-zero status or a spawn error; `main(run?: Run, env?: NodeJS.ProcessEnv): number`.

- [ ] **Step 1: Failing tests.** The 6 `SelectReleaseTests` cases and the 4 CLI cases, all through a fake `Run` and a temp `GITHUB_OUTPUT`:
  - `tag=v0.1.0\nversion=0.1.0\n`;
  - no release → `tag=\n`, with stdout `no published release; nothing to deploy`;
  - orphan → both stderr lines, exit 1, and the output file empty;
  - `v1.10.0` wins over `v1.9.0`.
  Plus `a failing git throws and writes nothing`.
- [ ] **Step 2–4:** Run → FAIL, implement (stable regex `^v(\d+)\.(\d+)\.(\d+)$`, numeric sort), run → PASS. The entry point catches the thrown error, prints it and exits 1.
- [ ] **Step 5:** Commit `refactor: port the Pages release picker to TypeScript`.

### Task 9: Hook switch and integration tests

**Files:** Modify `.githooks/commit-msg`. Create `tests/integrations/scripts/skills.test.mts` and `tests/integrations/scripts/pages-release.test.mts`.

- [ ] **Step 1:** Change the hook to `exec node "$(git rev-parse --show-toplevel)/scripts/skills.mts" check-commit-msg "$1"`. In the same step, delete `test_hook_accepts_conventional_header`, `test_hook_rejects_non_conventional_header` and `test_hook_applies_in_linked_worktree` from `scripts/test_skills.py`: their fixture copies only `skills.py`, so with the switched hook they fail and would block the verify gate (`FULL_CHECKS` still runs the Python suite until 4.1). Their ports are in 3.3. Run `python3 -m unittest discover -s scripts -p 'test_*.py'` → OK.
- [ ] **Step 2: Real-git cases.** The file sets the git isolation variables on `process.env` first. A fixture copies `scripts/` and `.githooks/` into a `tempRepo`, runs `chmodSync('.githooks/commit-msg', 0o755)` on the working file, then `git add` and commits, so the index records 100755. Capture hooks in `.git/hooks` are written with `{ mode: 0o755 }`. Cases:
  - `install-hooks` is idempotent;
  - the hook rejects `update stuff` and accepts `feat: x`;
  - the hook works in a `linkedWorktree`;
  - another hooks path is refused;
  - outside a checkout, the error has no stack trace;
  - real `commit -v` with `#` and with `core.commentChar=;`;
  - `core.commentString` takes precedence over `core.commentChar`;
  - a real merge message;
  - the CLI title and file modes;
  - `build-pages` through the CLI writes the catalog;
  - title through the shell: run `sh -c 'node scripts/skills.mts check-commit-msg --text="$TITLE"'` with `TITLE='feat: $(touch pwned)'`; the file `pwned` does not exist afterwards.
- [ ] **Step 3: No-dependency cases.** The same fixture in a `mkdtemp` that has no `node_modules` above it, plus one skill and its marketplace from `tests/support/skills-repo.mts` `makeRepo`: `check-commit-msg --text "feat: x"` exits 0, `install-hooks` exits 0, and `validate` exits 1 with the hint.
- [ ] **Step 4:** `claude plugin validate`: write the generated `claude/marketplace.json` into a scratch `.claude-plugin/` and run `pnpm dlx @anthropic-ai/claude-code@2.1.330 plugin validate <scratch>`, using `{ skip: !onPath('pnpm') }`.
- [ ] **Step 5: `pages-release.test.mts`.** Write `git` and `gh` shell stubs into a temp `bin` on `PATH`. Each stub prints the file from `FAKE_TAGS` or `FAKE_RELEASES` and appends its argv to a log. Assert the exact argv:
  - `git tag --merged origin/main --list v*`;
  - `gh release list --exclude-drafts --exclude-pre-releases --limit 1000 --json tagName -q .[].tagName`.
  Cases: success, orphan, and `git` exiting 1, which must give exit 1 and an empty `GITHUB_OUTPUT`.
- [ ] **Step 6:** `pnpm run test:integration && pnpm run typecheck && pnpm run lint` → PASS.
- [ ] **Step 7: Parity check.** `node scripts/skills.mts validate | diff - $B/validate.txt` and `GITHUB_REPOSITORY=raidenyn/agentic-development-skills node scripts/skills.mts build-pages --version 0.0.0-dev --out $B/site-ts && diff -r $B/site $B/site-ts` both print nothing.
- [ ] **Step 8:** Commit `test: integration tests for the TypeScript skill tooling`.

### Task 10: Switch the remaining callers, remove Python and update the docs

**Files:** Modify `scripts/affected.mts`, `scripts/affected.test.mts`, `scripts/verify.mts`, `scripts/verify.test.mts`, `tests/integrations/scripts/verify.test.mts`, `.github/workflows/{validate,pr-title,release}.yml`, `.releaserc.json`, `AGENTS.md`, `README.md`, and `openspec/changes/publish-skills-releases/specs/{commit-message-convention,skill-release-pipeline}/spec.md`. Delete `scripts/*.py` and `requirements-dev.txt`.

- [ ] **Step 1a: failing tests (design D8):**
  - `scripts/affected.test.mts`: remove the `scripts/skills.py` and `scripts/test_skills.py` fixture entries and `a Python source selects its test module`. In `a deleted path…`, `scripts/test_gone.py` becomes `scripts/skills/gone.mts` with the same expectation. Add fixtures `scripts/skills.mts` (importing `./skills/pages.mts`), `scripts/skills/pages.mts`, `scripts/skills/pages.test.mts` (importing `./pages.mts`), `scripts/skills.test.mts` (importing `./skills.mts`) and `tests/integrations/scripts/skills.test.mts`, and add `scripts/skills.test.mts` and `scripts/skills/pages.test.mts` to `ALL_UNIT`, and the test `a skill tooling module selects its unit tests and the skills integration test`, which expects `[TYPECHECK, UNIT(['scripts/skills.test.mts', 'scripts/skills/pages.test.mts']), INTEGRATION(['tests/integrations/scripts/skills.test.mts'])]` plus the Biome check for the path. Also add `a .py path runs the full checks`: `planChecks(['scripts/x.py'], 'full', root) === null`.
  - `scripts/verify.test.mts`: `editChecks('scripts/x.py')` → `[]`; `FULL_CHECKS` → `[VALIDATE, ['pnpm', 'run', 'check'], …INSTALL_CHECKS, POINTER_CHECK]` with `VALIDATE` equal to `['node', 'scripts/skills.mts', 'validate']`.
  - `tests/integrations/scripts/verify.test.mts`: delete `a missing PyYAML fails with the install hint`. In `a docs-only turn end starts no check`, replace the `python3` stub with failing `node` and `pnpm` stubs on `PATH`. `runNode` starts the script with `process.execPath`, so only checks would hit the stubs. A `biome` stub on `PATH` would not work, because `BIOME` is a relative path.
- [ ] **Step 1b:** Run `pnpm run test:unit` → the new and changed cases FAIL.
- [ ] **Step 1c:** Implement per D8 in `affected.mts` (delete `PY_ALL`, `pythonEditChecks`, `pythonModules`, `pythonChecks`, the call in `planChecks`, and `requirements-dev\.txt` from `isGlobal`, and make `isKnown` return false for a `.py` path) and in `verify.mts` (drop `PY_ALL` from `FULL_CHECKS`, delete `pyYamlProblem` and its use in `run`, and use `if (import.meta.main)`). Then run `pnpm run test:unit` and `node --test tests/integrations/scripts/verify.test.mts` → PASS.
- [ ] **Step 2: Workflows and `.releaserc.json`, per D9.**
  - `pr-title.yml`: add `actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0` with `node-version-file: .nvmrc`.
  - `release.yml` pages job: setup-node before `Pick`. After the tag checkout, `pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1`, setup-node and `pnpm install --frozen-lockfile`, each with `if: steps.pick.outputs.tag != ''`.
- [ ] **Step 3:** `git rm scripts/skills.py scripts/pages_release.py scripts/test_skills.py scripts/test_pages_release.py requirements-dev.txt && rm -rf scripts/__pycache__`, then add to `scripts/verify.test.mts` the test `no Python toolchain`, which walks the repo root from `import.meta.dirname`, skipping `openspec`, `node_modules`, `.git`, `.venv`, `__pycache__`, `_release-check`, `_site` and `.claude` (ignored local folders that existing clones keep after pulling) and asserts no `*.py` and no `requirements*.txt`, that every `.github/workflows/*.yml` matches none of `/setup-python|\bpython3\b|\bpip install\b/`, and that no `FULL_CHECKS` argv has `argv[0] === 'python3'`. Run `pnpm run test:unit` → PASS.
- [ ] **Step 4: Docs.**
  - `AGENTS.md`: the conventions header and workflow steps 0, 1 and 3.
  - `README.md`: the layout block (`scripts/skills.mts`, `scripts/skills/`, `scripts/pages-release.mts`), every command, the CI line, and the Recovery note from tasks 5.2.
  - Then run `node .agents/harness/hooked-rules/cli.mjs pointers --check`.
- [ ] **Step 5: Pending change deltas, per D10.** In `commit-message-convention`: the `scripts/skills.py` lines, "Python standard library only" and "Without PyYAML". In `skill-release-pipeline`: line 60 (`validate` fails), the pin requirement (drop Python 3.15 and PyYAML 6.0.4, add `yaml` 2.9.1) and its scenario (`pnpm install --frozen-lockfile`), and line 94 `npm test` → `pnpm test`; `commit-message-convention` lines 69–70 `npm ci` → `pnpm install --frozen-lockfile`. Then `openspec validate publish-skills-releases`.
- [ ] **Step 6:** Both of these print nothing: `git ls-files '*.py' ':!openspec'` and `grep -rnE --exclude='*.test.mts' 'python3|setup-python|pip install|requirements-dev' .github scripts .githooks .releaserc.json package.json AGENTS.md README.md`.
- [ ] **Step 7:** `node .agents/harness/verify-gate/cli.mjs run` → exit 0. `pnpm dlx @anthropic-ai/claude-code@2.1.330 plugin validate .` → passes. `openspec validate port-repo-scripts-to-typescript` → valid.
- [ ] **Step 8:** Commit `refactor: run the repo scripts with Node and drop Python`. There is no `!`, because the published skills do not change.
