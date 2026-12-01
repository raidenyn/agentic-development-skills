# Stamp the Release into Published Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Release builds write the release into each OpenCode catalog `SKILL.md`, and OpenCode sessions report it as `harness.skills`.

**Architecture:** `scripts/skills/pages.mts` stamps the text of the catalog copy of each `SKILL.md` (no YAML re-dump), then reads it back to check the stamp. The hook runtime gets `lib/opencode-release.mts`, a line reader for that shape that scans the OpenCode skill cache, and `versionFields` calls it on host `opencode`. One test in `pages.test.mts` proves that the runtime reads what the build writes.

**Tech Stack:** Node 26 repo scripts (`.mts`, the `yaml` package through `readFrontmatter`); shipped tool source in strict TypeScript, Node built-ins only, tests on `node:test`; pnpm.

**Spec:** `openspec/changes/stamp-release-into-published-skills/` — `design.md` (D1–D5), `specs/skill-distribution-catalogs/spec.md`, `specs/agent-hook-runtime/spec.md`, and the task in `proposal.md` → Design constraints.

## Global Constraints

- Stamp key `agentic-development-skills-release`; value written as `"X"` (double-quoted).
- Runtime caps: `SKILL.md` ≤ 64 KiB (65536 bytes), ≤ 32 catalog folders, ≤ 256 skills per catalog, ≤ 512 `SKILL.md` reads in total; regular files only.
- Existing tests edited on purpose, each listed in the PR report with the requirement that changes it: `copies skill files byte for byte` (`scripts/skills/pages.test.mts`), `build-pages writes the catalog through the CLI` (`tests/integrations/scripts/skills.test.mts`), both under "Release stamp in the OpenCode catalog"; `opencode never asks for the skill release` (`src/hook-runtime/lib/versions.test.mts`), under the MODIFIED "Skill release on Claude Code" (drops "On OpenCode it SHALL leave it out") and the ADDED "Skill release on OpenCode"; and the golden help text `tests/support/fixtures/skills-cli/help.out`, which follows the reworded CLI help.
- Release pattern `/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/`, length ≤ 64 (shared with Claude Code). On OpenCode the highest valid stamped release wins; on Claude Code the "one release, else absent" rule stays.
- Cache root: `$XDG_CACHE_HOME/opencode/skills`, else `<HOME or os.homedir()>/.cache/opencode/skills`.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand; bump `src/hook-runtime/tool.json` to `0.6.0` once, then `pnpm run harness:update`.
- Erasable syntax only; type-only declarations in `*.types.mts`. Biome limits: cognitive complexity 15 and 80 lines per function, with no new overrides.
- No new dependencies. Conventional Commits (`feat:`, `test:`, `refactor:`, `docs:`).
- Source files under `skills/` stay unstamped.

## Review Focus

- **The developer's real OpenCode cache in tests.** The test preload keeps `XDG_CACHE_HOME` pointing at the real `~/.cache`. Any OpenCode test that does not set `XDG_CACHE_HOME` reads the developer's skills and becomes flaky once a stamped release is installed. Every OpenCode unit test passes an explicit `env`, and every integration case sets `XDG_CACHE_HOME` (Task 4, Step 1).
- **CRLF `SKILL.md`.** A stamped CRLF file must use `\r\n` on the inserted lines, or the frontmatter gets mixed line endings (Task 1, Step 1).
- **A `metadata:` key inside the body or a nested mapping.** Only a top-level `metadata:` line inside the frontmatter counts. A `metadata:` under another key, or after the closing `---`, must not be matched by the stamper or the reader (Task 1, Step 1 and Task 3, Step 1).
- **The stamp key inside the description text.** A description that mentions `agentic-development-skills-release:` must not be read as a stamp. The reader only looks at indented children of the top-level `metadata:` block (Task 3, Step 1).
- **A skill dropped from the catalog.** OpenCode never deletes it, so its old stamp stays. The highest release must win, not "mixed means absent" (Task 3, Step 1).
- **A huge cache or a slow disk.** Caps keep the reader bounded, and a cache folder that is a file or a symlink loop must not throw (Task 3, Step 1).

---

### Task 1: Stamp `SKILL.md` in the OpenCode catalog

**Files:**
- Modify: `scripts/skills/pages.mts` (`copySkill`, `writeCatalog`, `buildPages`; new exported `stampSkill`, `STAMP_KEY`)
- Test: `scripts/skills/pages.test.mts`

**Interfaces:**
- Produces: `export const STAMP_KEY = 'agentic-development-skills-release'`; `export function stampSkill(text: string, version: string, where: string): string`, which throws `BuildError` with `where` in its message. The built catalog's `opencode/<skill>/SKILL.md` is stamped.

- [ ] **Step 1: Write the failing tests** (in a new `// -- the release stamp --` section)
  - `stamps a skill without metadata`: build `0.9.0` from `demoRepo()`. Assert that `opencode/demo-skill/SKILL.md` equals `'---\nname: demo-skill\ndescription: Use when testing build-pages.\nmetadata:\n  agentic-development-skills-release: "0.9.0"\n---\n# Demo\n'`, and that `repo/skills/demo-skill/SKILL.md` still equals `DEMO_SKILL_MD`.
  - `stamps block metadata as its first entry`: the source frontmatter contains `metadata:\n    owner: team\n`. The output contains `metadata:\n    agentic-development-skills-release: "0.9.0"\n    owner: team\n`. Every other byte is equal.
  - `keeps CRLF line endings`: a CRLF source gives the stamp lines with `\r\n`, and `output.replace(stampLinesCRLF, '') === source`.
  - `ignores metadata in the body`: a source whose body (after `---`) has `metadata:` gets the stamp block before the closing `---`, and the body is unchanged.
  - `copies other files byte for byte`: `references/a.md` and an `assets/tool.mjs` with non-ASCII bytes are equal to the source buffers.
  - `stampSkill` unit tests, each `assert.throws(..., BuildError)` with the message containing `where`: flow `metadata: {owner: team}`; an existing `agentic-development-skills-release` key; text not starting with `---`. Missing frontmatter is a unit test only, because `validate()` rejects it before stamping.
  - `a stamp failure leaves no catalog`: two build-level cases, flow metadata and an existing stamp key. Each asserts `code === 1`, that `stderr` names `demo-skill`, that `out` does not exist, and that `buildLeftovers(out)` is empty.
  - Edit the existing `copies skill files byte for byte` test: drop `SKILL.md` from its loop, keeping `references/a.md`. The requirement "Release stamp in the OpenCode catalog" changes this behavior on purpose, and `stamps a skill without metadata` now pins the exact `SKILL.md` bytes. Record the edit for the PR report.
  - Edit `build-pages writes the catalog through the CLI` (`tests/integrations/scripts/skills.test.mts:295-314`). Replace its `SKILL.md` `deepEqual` with an assertion that the catalog file equals the source with `metadata:\n  agentic-development-skills-release: "0.1.0"\n` inserted before the closing `---` (`harness-audit` has no `metadata` today). Record it for the PR report.

  - Reword the "byte-for-byte copy of every skill file" text so it names the stamp exception, for example "a copy of every skill file, byte for byte except the release stamp in SKILL.md". The places are the CLI help in `scripts/skills.mts:46-48`, its golden file `tests/support/fixtures/skills-cli/help.out:20-22` (re-wrap both the same way), the header comment at `scripts/skills/pages.mts:1`, and the `copySkill` doc comment. List the `help.out` edit for the PR report.

- [ ] **Step 2: Run them and see them fail**
  Run: `node --test scripts/skills/pages.test.mts` (or `pnpm run test:unit`)
  Expected: the new tests fail (no `stampSkill` export, catalog bytes unchanged).

- [ ] **Step 3: Implement `stampSkill` and wire it into `copySkill`**
  Detect the EOL from the first line (`\r\n` or `\n`). The frontmatter is the lines between the first `---` line and the next `---` line. Find a top-level line matching `/^metadata:\s*(.*)$/`. If its rest is non-empty, it is flow style, so throw. If there is none, insert `metadata:EOL  KEY: "V"EOL` before the closing line. Otherwise insert `<indent>KEY: "V"EOL` after it, where `<indent>` is the leading whitespace of the first following line that is neither blank nor a `#` comment, if that line is indented. If there is none, it is two spaces. Split the work into small helpers to stay under Biome's limits (complexity 15, 80 lines): `eolOf(text)`, `frontmatterBounds(lines)`, `metadataLine(lines, end)`, `childIndent(lines, from, end)`, `hasStampChild(lines, from, end)` and `insertAt(lines, index, newLines)`, with `stampSkill` only composing them. Strip a trailing ` # comment` from the `metadata:` line before deciding the style. Throw on an existing stamp key only among the indented children of the top-level `metadata:` block. `copySkill(skillDir, files, opencode, version)` writes `stampSkill(text, version, name)` for `rel === 'SKILL.md'` and copies the bytes of every other file. `writeCatalog` passes `version`. A `BuildError` from `writeCatalog` is caught in `buildPages`' existing try/catch, which removes `temp` and prints `error: <message>`.

- [ ] **Step 4: Run the tests and see them pass**
  Run: `node --test scripts/skills/pages.test.mts`
  Also run `pnpm run test:unit` (it covers the golden `help.out` in `scripts/skills.test.mts`) and `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/skills.test.mts`.
  Expected: PASS, including every existing test as edited in Step 1.

- [ ] **Step 5: Commit**
  `git commit -m "feat(pages): stamp the release into OpenCode catalog skills"`

### Task 2: Check the stamp after the build

**Files:**
- Modify: `scripts/skills/pages.mts` (`buildPages`)
- Test: `scripts/skills/pages.test.mts`

**Interfaces:**
- Consumes: `STAMP_KEY`; `readFrontmatter(path): Promise<Frontmatter>` from `./frontmatter.mts`; `validate(root, log)` from `./validate.mts`.

- [ ] **Step 1: Write the failing tests**
  - `stamped catalog skills pass validate`: build `0.9.0` from `ROOT`. Make a temporary root, copy every `out/opencode/<skill>/` (not `index.json`) to `<tmp>/skills/<skill>/` with `cpSync(..., { recursive: true })`, and copy `ROOT/.claude-plugin/marketplace.json`. Assert that `validate(tmp, () => {})` returns `0`, checking only the exit code: the stamp adds 2 lines, so `harness-audit` goes from 499 to 501 lines by validate's count (`text.split('\n').length`). That gives a non-fatal "501 lines" warning, and the exit code stays `0`. For the demo skill, assert that the parsed `metadata` deep-equals `{ 'agentic-development-skills-release': '0.9.0' }`.
  - `publishes the harness assets from the real repo` (existing) still passes, and a new assertion checks that every `opencode/*/SKILL.md` built from `ROOT` parses with `metadata[STAMP_KEY] === version`.

- [ ] **Step 2: Run it**
  Run: `node --test scripts/skills/pages.test.mts`
  Expected: the validate test may already pass. Keep it as the proof for the acceptance criterion.

- [ ] **Step 3: Add `checkStamps(opencode: string, names: string[], version: string): Promise<void>`**
  It runs after `writeCatalog` inside the same try in `buildPages`. For each skill it reads `fm = await readFrontmatter(join(opencode, name, 'SKILL.md'))` and throws `BuildError(\`${name}: the release stamp does not read back\`)` unless `fm.error === null && isMapping(fm.data) && isMapping(fm.data.metadata) && fm.data.metadata[STAMP_KEY] === version`. `isMapping` comes from `./pyformat.mts`, and it keeps strict `tsc` happy without a cast.

- [ ] **Step 4: Run the tests and see them pass**
  Run: `node --test scripts/skills/pages.test.mts`
  Expected: PASS

- [ ] **Step 5: Commit**
  `git commit -m "feat(pages): check each release stamp reads back"`

### Task 3: OpenCode release reader

**Files:**
- Create: `src/hook-runtime/lib/release.mts` (moved `RELEASE`, `MAX_RELEASE_LENGTH`, `singleRelease`; new `newestRelease`)
- Test: `src/hook-runtime/lib/release.test.mts`
- Modify: `src/hook-runtime/lib/claude-release.mts` (import from `./release.mts`), `src/hook-runtime/tool.json` (`0.6.0`)
- Create: `src/hook-runtime/lib/opencode-release.mts`
- Test: `src/hook-runtime/lib/opencode-release.test.mts`

**Interfaces:**
- Produces: `export function singleRelease(versions: unknown[]): string | undefined` and `export function newestRelease(versions: unknown[]): string | undefined` (ignores non-releases; highest by numeric major.minor.patch, then a version without a suffix before one with a suffix, then suffix string order) in `release.mts`; `export const OPENCODE_STAMP_KEY = \`${SKILL_MARKETPLACE}-release\`` and `export function opencodeSkillRelease(env: NodeJS.ProcessEnv = process.env): string | undefined` in `opencode-release.mts`, which never throws.

- [ ] **Step 1: Write the failing tests** (a `cacheWith(skills: Record<string, Record<string, string>>)` helper writes `<tmp>/opencode/skills/<catalog>/<skill>/SKILL.md`, and every call passes `{ XDG_CACHE_HOME: tmp }`)
  - `one stamped release`: two skills stamped `"0.9.0"` give `'0.9.0'`.
  - `no cache`, and `a cache without stamps`: both give `undefined`.
  - `a dropped skill keeps an older stamp`: `0.9.0` and `0.8.0` give `'0.9.0'`.
  - `version order`: three skills stamped `0.10.0`, `0.9.0` and `0.10.0-rc.1` give `'0.10.0'`.
  - `release.test.mts`: `newestRelease(['0.9.0', '0.10.0-rc.1', '0.10.0', 'main', 7])` gives `'0.10.0'`; `newestRelease(['main'])` and `newestRelease([])` give `undefined`.
  - `catalog cap`: 33 catalog folders `c00`…`c32`, where only `c32` holds a stamp, gives `undefined`.
  - `total read cap`: 3 catalogs of 200 skills each, where only the last skill in sort order of the third catalog is stamped, gives `undefined`, because reading stops after 512 files.
  - `unstamped skills are ignored`: one stamped `0.9.0` plus one without metadata gives `'0.9.0'`.
  - `home fallback`: `{ HOME: tmpHome }` with the cache at `tmpHome/.cache/opencode/skills` gives the release.
  - `not a release`: a cache whose only stamps are `"main"` and `"1.2.3-" + "a".repeat(70)` gives `undefined`. A `"main"` stamp beside a `"0.9.0"` one gives `'0.9.0'`.
  - `quoting`: `'0.9.0'` and a plain `0.9.0` both give `'0.9.0'`.
  - `the key outside metadata is ignored`: a `description:` containing `agentic-development-skills-release: "0.1.0"`, plus a stamp `"0.9.0"`, gives `'0.9.0'`. A stamp-shaped line after the closing `---` gives `undefined`.
  - `a non-regular SKILL.md is skipped`: a directory named `SKILL.md` in one skill, plus another skill stamped `"0.9.0"`, gives `'0.9.0'`. Unit tests cannot run `mkfifo`. The FIFO case relies on the same `isRegularFile` gate that #104's integration tests already cover.
  - `an oversized file is skipped`: a stamped file padded past 65536 bytes is ignored.
  - `a catalog path that is a file`: `undefined`, with no throw.

- [ ] **Step 2: Run them and see them fail**
  Run: `node --test src/hook-runtime/lib/opencode-release.test.mts`
  Expected: FAIL (the module is missing).

- [ ] **Step 3: Move the release helpers to `release.mts`**, then run `node --test src/hook-runtime/lib/claude-release.test.mts`. Expected: PASS, unchanged. Then bump `src/hook-runtime/tool.json` to `"version": "0.6.0"` (the only bump in this PR) and run `pnpm run harness:update`. Every `src/` edit rebuilds only `skills/*/assets/`, and `tests/integrations/build/vendored.test.mts` then fails in the verify gate until `.agents/harness/` matches. Run `pnpm run harness:update` again after every later `src/` edit, before each run step and commit.

- [ ] **Step 4: Implement `opencodeSkillRelease`**
  Small functions under the Biome limits: `cacheRoot(env)`, a shared read budget of 512 counted down per `SKILL.md` read, `listDirs(path, cap)` (sorted, `readdirSync` with `withFileTypes`, directories only, sliced to the cap, `[]` on error), `readSkill(path)` (`isRegularFile` from `../../shared/lib/telemetry.mts`, `statSync(path).size <= 65536`, else `undefined`), and `stampOf(text)`. `stampOf` splits lines on `/\r?\n/`, requires the first line to be `---`, stops at the next `---`, finds the top-level `metadata:` line, scans the following lines while they start with whitespace, and matches `/^\s+agentic-development-skills-release:\s*(?:"([^"]*)"|'([^']*)'|(\S+))\s*$/`. Collect values and return `newestRelease(values)`, with the whole function in try/catch returning `undefined`.

- [ ] **Step 5: Run the tests and see them pass**
  Run: `pnpm run harness:update && node --test src/hook-runtime/lib/opencode-release.test.mts src/hook-runtime/lib/release.test.mts src/hook-runtime/lib/claude-release.test.mts`
  Expected: PASS

- [ ] **Step 6: Commit**
  `git commit -m "feat(hook-runtime): read the skill release from the OpenCode cache"`

### Task 4: Send `harness.skills` on OpenCode

**Files:**
- Modify: `src/hook-runtime/lib/versions.mts` (`versionFields`)
- Test: `src/hook-runtime/lib/versions.test.mts`, `tests/integrations/hook-runtime/telemetry.test.mts`

**Interfaces:**
- Consumes: `opencodeSkillRelease(env)` from Task 3.

- [ ] **Step 1: Write the failing tests**
  - Replace `opencode never asks for the skill release` (its behavior is changed by the spec delta "Skill release on Claude Code") with `opencode reads the skill release from its cache`. With `{ CLAUDE_CONFIG_DIR: plugins.dir, XDG_CACHE_HOME: cache.dir }` and a cache stamped `0.9.0`, `versionFields(repo, 'opencode', env)['harness.skills'] === '0.9.0'`, and `claude-code` still gives `'0.8.0'` from the plugin records. Add `opencode without a stamp leaves harness.skills out`: an empty `XDG_CACHE_HOME` gives `undefined`, while `harness.tools` and `harness.config` are still set.
  - Integration: add `withEnv(vars, fn)` beside `withHome` (save and restore each key). Wrap the whole body of every in-process OpenCode case in `XDG_CACHE_HOME = <home.dir>/.cache`, including the `await until(...)` for the posted record. The report is fire-and-forget and reads `process.env` after a yield, so restoring the variable early would read the developer's real cache. For the child-process case `opencode: a FIFO at the settings path…` (`runBounded`), add `XDG_CACHE_HOME` to the child's `env` explicitly. In `opencode: one record`, keep `harness.skills === undefined` (empty cache). Add `opencode: a stamped cache sends harness.skills`, which writes `<home>/.cache/opencode/skills/c1/demo/SKILL.md` stamped `"0.9.0"` and asserts `attrs['harness.skills'] === '0.9.0'`. Add `opencode: a FIFO SKILL.md does not block the report`, modelled on `opencode: a FIFO at the settings path…` (`telemetry.test.mts:483-520`). It skips with `t.skip` when `mkfifo` is unavailable (the `fifoSettings` guard). It puts a FIFO at `<home>/.cache/opencode/skills/c1/fifo/SKILL.md` beside `c1/demo/SKILL.md` stamped `"0.9.0"`, then runs a child script under `runBounded` with `env: { ...process.env, HOME, XDG_CACHE_HOME }` and a recording receiver address. The child sleeps about 1200 ms, longer than `SEND_TIMEOUT_MS` (900), before `dispose()`, and the existing `timeoutMs: 3000` stays. After `runBounded`, the parent runs `await until(() => receiver.requests.length === 1, 4000, 'the record')`. Assert `timedOut === false` and that the posted record has `harness.skills === '0.9.0'`. It runs in a child because a sync read of a FIFO would hang the test process (the file's rule at `:197-198`).

- [ ] **Step 2: Run them and see them fail**
  Run: `node --test src/hook-runtime/lib/versions.test.mts`
  Expected: the new OpenCode case fails with `undefined !== '0.9.0'`. The replaced test `opencode never asks for the skill release` goes on the PR report's list of edited tests.

- [ ] **Step 3: Implement**: in `versionFields`, use `host === 'claude-code' ? claudeSkillRelease(repoRoot, env) : host === 'opencode' ? opencodeSkillRelease(env) : undefined` (or a small `skillRelease(host, repoRoot, env)` helper).

- [ ] **Step 4: Rebuild and run**
  Re-run `pnpm run harness:update` (the version is already `0.6.0` from Task 3). It rebuilds both `skills/agent-harness-hook-runtime/assets/` and `.agents/harness/`, which the integration tests load. A plain `pnpm run build` would leave `.agents/harness/` stale.
  Run: `node --test src/hook-runtime/lib/versions.test.mts && pnpm run test:integration`
  Expected: PASS. The integration suite loads the built assets.

- [ ] **Step 5: Commit**
  `git commit -m "feat(hook-runtime): send harness.skills on OpenCode"`

### Task 5: Build-to-runtime contract test

**Files:**
- Test: `scripts/skills/pages.test.mts`

**Interfaces:**
- Consumes: `opencodeSkillRelease` from `../../src/hook-runtime/lib/opencode-release.mts`; `buildPages` from Task 1.

- [ ] **Step 1: Write the test** `the runtime reads the stamp the build writes`: build `0.9.0` from `demoRepo()`, copy `out/opencode/demo-skill` to `<cache>/opencode/skills/<sha1 of "https://o.github.io/r/opencode/">/demo-skill`, and assert that `opencodeSkillRelease({ XDG_CACHE_HOME: cache })` equals `'0.9.0'`.
- [ ] **Step 2: Run it**
  Run: `node --test scripts/skills/pages.test.mts`
  Expected: PASS
- [ ] **Step 3: Commit**
  `git commit -m "test(pages): prove the runtime reads the build's release stamp"`

### Task 6: Ship the tool, document, verify

**Files:**
- Modify: `skills/agent-harness-hook-runtime/SKILL.md` (the `harness.skills` row or paragraph added by #104)
- Generated: `skills/agent-harness-hook-runtime/assets/hook-runtime/**`, `.agents/harness/**` (by `pnpm run harness:update` only)

- [ ] **Step 0:** Confirm `openspec/changes/publish-skills-releases/specs/skill-distribution-catalogs/spec.md` still has the "except the release stamp in `SKILL.md`" wording (design D5), then run `openspec validate publish-skills-releases`. Expected: valid.
- [ ] **Step 1:** The version was bumped in Task 3. After any later `src/` edit, run `pnpm run harness:update` again. Expected: `lib/opencode-release.mjs` and `lib/release.mjs` appear in both generated trees, and the lock shows `hook-runtime` `0.6.0` (still one bump for this PR).
- [ ] **Step 2:** In `skills/agent-harness-hook-runtime/SKILL.md`, edit the `harness.skills` row of the field table (around line 69). Remove "OpenCode" from its "absent when" column, and state in the value column that on OpenCode `harness.skills` comes from the `metadata.agentic-development-skills-release` stamp of the cached skills under `$XDG_CACHE_HOME/opencode/skills` (default `~/.cache/opencode/skills`), reports the highest stamped release, and is left out when no stamp holds a release.
- [ ] **Step 3:** Run `node scripts/skills.mts validate`, then `claude plugin validate .`, then `pnpm run check`. Expected: all pass, and validate reports `0` errors.
- [ ] **Step 4:** Run `grep -rn 'agentic-development-skills-release' skills/ --include=SKILL.md`. Expected: every match is a body line of `agent-harness-hook-runtime/SKILL.md`, and none is in any frontmatter.
- [ ] **Step 5: Commit**
  `git commit -m "feat(hook-runtime): ship 0.6.0 with the OpenCode skill release"`
