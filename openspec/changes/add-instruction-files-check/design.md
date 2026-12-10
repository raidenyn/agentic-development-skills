## Context

veles-android's `docs/checks/check_agent_files.py` (branch `master`) checks agent instruction files with
veles constants (`NODE_FILES`, `SCOPES`, `NOTICE_*`, `AGENTS_LINE_MAX = 40`, `ALWAYS_ON_REPO_RULES`,
`MOVED_RULES`, the `.claude/` link targets) and veles-only groups (component overrides, the verify
table, `opencode.json`, CODEOWNERS, hook wiring, the rule engine). Task
`agent-harness/m3-instruction-files-and-commits/1` moves the generic groups into a shipped Node tool
whose settings come from `.agents/harness.json`, by the frozen Vendored tool layout and Skill names
contracts.

This repository already ships three tools the same way (`hook-runtime`, `verify-gate`,
`hooked-rules`): source in `src/<tool>/`, shared files from `src/shared/lib/` listed in
`src/build.json`, `scripts/build.mts` writes `skills/<skill>/assets/<tool>/`, `installTool`/`checkTool`/
`ensureSection` in `src/shared/lib/install.mts` copy and verify, `loadSection`/`readHarnessConfig` in
`src/shared/lib/config.mts` read the section. Unit tests (`*.test.mts` beside the source) run under
`tests/support/unit-preload.mts`, which throws on any child process; integration tests in
`tests/integrations/<tool>/` spawn the built CLI against `tempRepo()` git repos and load built files
through `tests/support/assets.mts` (`ASSETS`). Biome fails a function over cognitive complexity 15 or
80 lines.

This repo today: `AGENTS.md` is 46 lines with no run-from-root notice and a generated hooked-rules
block; `CLAUDE.md` is the single line `@AGENTS.md`; no nested `AGENTS.md`, `.agents/rules/` or
`.claude/rules` exists.

## Goals / Non-Goals

**Goals:**
- One `lint` command that reports the in-scope veles groups as `<severity> <path>: <message>` lines,
  each group driven by settings, exit 1 on any error.
- `install`, `update`, `check` with the same behaviour and messages as the other tools.
- The veles cases for the in-scope groups, ported to Node tests.
- This repository onboarded and checked in CI and in its verify command.

**Non-Goals:**
- The veles-only groups (component overrides, verify table, `opencode.json` and its plugin pin,
  CODEOWNERS, plugin mentions, `.claude/settings.json` link ban, the documented OpenSpec skill list),
  and everything that needs a rule engine (hooked-rule parsing, pointer block, stop predicates, budget,
  hook entries).
- Any host hook config; any change to other tools or their config keys; any new dependency.
- The commit validator (task `/2`) and the veles and line-mcp onboardings (`/3`, `/4`).

## Decisions

### D1. Tool shape and registration
`src/instruction-files/` with `tool.json` `{"name": "instruction-files", "version": "0.1.0",
"handler": false}`, `cli.mts` and `lib/`. `src/build.json` lists it with skill
`agent-harness-instruction-files` and shared files `lib/config.mts`, `lib/state.mts`,
`lib/install.mts`, `lib/telemetry.mts` (install's telemetry-file creation needs the last; `state.mts`
gives `isWorkTree`/`showToplevel`). `install` requires no other tool (it is not a handler, unlike
`hooked-rules`), refuses before writing anything on an error inside an existing section (a missing section is not a
refusal: install creates it), then `installTool` and
`ensureSection(repoRoot, 'instruction-files', {})`. `update` is `install` in update mode. `check` runs
`checkTool` and validates the section (Decision D3), prefixing each issue with `instruction-files: `
as `hooked-rules` does; it does not run the lint itself.
Alternative: make `check` also lint. Rejected: the task contract keeps the instruction-file check a
separate command, and `check` must stay the cheap integrity check every tool has.

### D2. Snapshot core, git at the edge
`lib/snapshot.mts` builds a `Snapshot` once: `files` (from `git ls-files -z -co --exclude-standard`,
dropping entries ending in `/`), `index` (path → `{mode, sha}` from `git ls-files -s -z`), `links`
(tracked mode `120000`, or `lstat` for untracked), `read(path)` (UTF-8 text with CRLF → LF, `null`
when unreadable), `size(path)`, `readlink(path)`, `blob(sha)` (for a committed link's target when the
worktree has a stand-in), `lexists`, `isDir`, and `platform`. Git runs through one injectable runner
(`execFileSync('git', …)`); every check group is a pure function `(settings, snapshot) → Finding[]`.
Unit tests use an in-memory snapshot builder in `tests/support/instruction-snapshot.mts` (the build
ships every non-test `.mts` under `src/<tool>/`, so test helpers stay out of `src/`; unit tests under
`src/` already import `tests/support/`). Integration tests cover the git-dependent cases (ignored files, nested worktree entries,
untracked links, committed-link stand-ins via `core.symlinks=false`).
Alternative: per-check git calls as in veles. Rejected: unit tests could not run under the preload and
the suite would be slow (brainstorm, Alternative B).

### D3. Config section and settings
Section `instruction-files`; every key optional, unknown keys rejected by name, other tools' keys
ignored. Parsed by `lib/settings.mts` into a typed `Settings` with all defaults filled, or a list of
errors (any error means nothing runs):

| Key | Type | Default | Meaning |
|---|---|---|---|
| `root.path` | file name, no `/` | `AGENTS.md` | root instruction file; nested files are `<dir>/<same name>` |
| `root.cap` | positive integer | `40` | line cap of the root file |
| `root.lines` | string[] | `[]` | lines the root file must contain |
| `nodes.paths` | folder[] (relative, no `..`, no trailing `/`, unique) | `[]` | required node folders |
| `nodes.cap` | positive integer | `root.cap` | line cap of every nested file |
| `nodes.lines` | string[] | `[]` | lines every nested file must contain |
| `claudeMd` | `none` \| `import` \| `symlink` | `none` | `CLAUDE.md` mode (D6) |
| `legacy` | object pattern → hint | `{}` | legacy paths (D5) |
| `rules` | object, or absent | absent | scoped rules (D7); absent: not checked |
| `rules.dir` | relative folder | `.agents/rules` | |
| `rules.cap` / `rules.repoCap` | positive integer bytes | `24000` / `4096` | |
| `rules.alwaysOn` | file name[] | absent | exact always-on `repo-*` set; absent: not checked |
| `rules.moved` | object name → new path | absent | moved rules; absent: not checked |
| `links` | object, or absent | absent | `.claude/` links (D8); absent: not checked |
| `links.rules` / `links.skills` | boolean | `false` | which links to check |

Also config errors: `root.path` equal to `CLAUDE.md`; a `legacy` key equal to or matching `root.path`; a `rules.moved` key that is not a valid `<scope>-<topic>.md` name for the configured scopes. `check`
fails on a missing section too, printing `instruction-files: .agents/harness.json: no
"instruction-files" section; run install` (the `check` prefix in place of `error `).
Nested objects reject unknown keys too (`unknown key "x" in "instruction-files.root"`). `links.rules`
without `rules` is a config error, and so is a `legacy` key `CLAUDE.md` (D6 owns that name). Two node folders with the same last segment, or a last segment of
`repo`, is a config error (scopes, D7). `readHarnessConfig` returns `{}` for a missing
`.agents/harness.json`, so a missing file and a missing section give the same one error; an unreadable
or unparsable file is its `ConfigError`. Exact lines `lint` prints (and `check` prints with its
`instruction-files: ` prefix in place of `error `):
- missing file or section: `error .agents/harness.json: no "instruction-files" section; run install`
- unreadable or unparsable file: `error .agents/harness.json: <ConfigError message>` (the message
  names the absolute file; it is printed as is)
- each section error: `error .agents/harness.json: <message>`, e.g. `unknown key "colour" in
  "instruction-files.root"`; the messages carry no `.agents/harness.json` prefix of their own.
A cap is
per kind (root, nodes), not per file: no repo has needed a per-file cap, and it keeps the schema flat.

### D4. Lint output and exit code
`lint [--repo DIR]` prints findings to stdout as `<severity> <path>: <message>`, in group order
(legacy, root, nodes, node map, `CLAUDE.md`, rules, always-on, moved, links) and, within a group,
veles's emission order (for example a file's required lines before its cap, rule files before listing
findings); the file list is sorted first, as veles sorts it. Exit 1 when any finding is `error`, else 0; with no finding it prints
`instruction-files: ok`. Config errors print as `error .agents/harness.json: <message>` and exit 1.
The work-tree check runs before the config is read. An environment failure (not a work tree, git
fails) prints `error <repo>: <message>`, `<repo>` the resolved path, and exits 1, as veles's `main`
does; a failing git query's message is `git <args> failed in <repo>: <stderr>`, whitespace collapsed,
as veles words it. `warning` exists only for D8's Windows stand-in. The CLI default repo follows the
other tools (`defaultRepo()`: three levels up from the copied folder, else the git top level).

### D5. Generic groups ported from veles
- **Legacy** (`_check_legacy`): for each listed or untracked-unignored file, the first matching
  `legacy` pattern gives `is a legacy path; <hint>`. Pattern ending in `/`: folder prefix; no `/`:
  basename anywhere; otherwise exact path. Files named `CLAUDE.md` are skipped here (D6 owns them).
- **Root** (`_check_root`): missing → `is missing`; each `root.lines` entry absent as a whole trimmed
  line → `is missing the required line "<line>"`; over the cap → `has <n> lines; the cap is <cap>
  lines`. Line count: normalise CRLF and lone CR to LF, drop one trailing `\n`, then count
  `split('\n')` (0 for an empty file). This matches veles on the files it reads; Python's extra
  separators (`\v`, `\f`, U+2028 …) are not treated as line breaks, a deliberate simplification.
- **Nodes** (`_check_nested_files`): the union of `nodes.paths` files and tracked nested files named
  `root.path`. A required one missing → `is a required <name> and is missing`; each present one gets
  the `nodes.lines` and `nodes.cap` checks.
- **Node map** (`_node_map`, `_check_node_map`): lines matching ``^-\s+`([^`\s]+)/`\s+—`` in the root
  file name nested files; listed but not tracked → `is listed in the root node map but is not a
  tracked <name>`; tracked but not listed → `is not listed in the root node map`. It runs always (with
  no nested files and no map lines it finds nothing).
Required lines are whole trimmed lines, a deliberate difference from veles's substring match of its
notices. Message mapping from veles (ported tests assert the new text):

| veles | Node |
|---|---|
| `has N lines; the AGENTS.md cap is 40 lines` | `has N lines; the cap is <cap> lines` |
| `is missing the run-from-root notice` / `the nested run-from-root notice` | `is missing the required line "<line>"` |
| `is missing a \`## Rules\` section` | `is missing the required line "## Rules"` |
| `is a legacy agent file; …`, `is a legacy misspelling …`, `is under a legacy agent tooling path; remove it` | `is a legacy path; <hint>` (hint from the setting) |
| `CLAUDE.md`: `is a legacy agent file; agent guidance lives in AGENTS.md` | `must not exist; claudeMd is "none"` (`CLAUDE.md` group, mode `none`) |
| `is a required AGENTS.md and is missing` | `is a required <root.path> and is missing` |
| always-on messages naming "the three always-on" rules | the same text with "the always-on" (no count) |
| any message naming `.agents/rules/` | the same text naming `<rules.dir>/` |

Every other ported message is kept verbatim. veles's `## Rules` section check is a `nodes.lines` entry (`## Rules`), and its notices are
`root.lines` / `nodes.lines` entries; the whole-line match covers both.

### D6. `CLAUDE.md` mode
Places: next to the root file and next to every checked nested file (D5's node set).
- `none`: every `CLAUDE.md` in the file list → `must not exist; claudeMd is "none"`.
- `import`: each place must hold a `CLAUDE.md` that is a regular file whose LF-normalised text, after
  removing one trailing newline, is exactly `@<root.path>`; missing → `is missing; expected the
  one-line import "@<root.path>"`, else `must be exactly "@<root.path>"`.
- `symlink`: each place must hold a symlink whose target is `<root.path>`, with veles's link logic
  (D8) for committed links and stand-ins.
In `import` and `symlink`, a `CLAUDE.md` outside those places → `is not next to a checked <name>`.
For `none`, `import` and strays, presence comes from the snapshot's file list (tracked plus
untracked-unignored), so an ignored `CLAUDE.md` counts as absent; in `symlink` mode each place is judged
by the required-link logic (D8), which reads the index and the worktree. Order within this group (veles has none): the places' findings by
sorted path, then the strays by sorted path. In `none` and `import` there is at most one finding per
path; `symlink` follows D8's link findings, so one path may carry a stand-in and a wrong committed target.
A place whose own instruction file is missing (a required node file D5 already reports) is not a
place: only folders whose root or node file exists need a `CLAUDE.md`. In `import`, a `CLAUDE.md`
that is a symlink → `must be a regular file holding "@<root.path>", not a symlink`. A `legacy` key
`CLAUDE.md` is a config error (D3), so a file never gets both a legacy and a mode finding.
`CLAUDE.local.md` and other legacy names are `legacy` entries, not part of the mode.

### D7. Scoped rules (when `rules` is set)
Ported from `check_rules`, `parse_frontmatter`, `_check_rule_frontmatter`, `check_always_on_rules`,
`check_moved_rules`, with veles messages. Scopes: `repo` (always on, listed by the root file) and, per
node folder, its last segment with pattern `<folder>/**`, listed by `<folder>/<root.path>`; a rule's
scope is the longest scope that prefixes its name followed by `-`. Checks: flat folder, `.md`, known
scope, non-empty topic, size cap (`repoCap` for `repo`, else `cap`; an oversized rule is not parsed),
the restricted frontmatter grammar (keys `trigger`, `globs`, `paths`; plain scalars or double-quoted
lists; BOM and CRLF tolerated; everything else rejected), per-kind frontmatter (repo: `trigger:
always_on`, no `globs`/`paths`; node: `trigger: glob`, `globs` and `paths` equal lists under the
folder, no braces, no `..`), each rule listed by its scope's file (reference regex
`(?<![A-Za-z0-9_./\\~-])<dir>/([A-Za-z0-9._-]+\.md)(?![A-Za-z0-9._-])` with `<dir>` escaped), and a
listed rule that does not exist. With `alwaysOn`: exactly those `repo-*` rules exist and the root file
lists each. With `moved`: a moved name in the folder or listed by a scope's file is an error naming the new
path, and the new path must exist; a moved rule is skipped by the other rule checks, including
"referenced but does not exist". Ported always-on messages drop veles's hard-coded "three" (D5 table).

Python `%r` in veles frontmatter and rule messages is rendered by a `pyRepr` helper ported from
`scripts/skills/pyformat.mts` (the shipped tool cannot import `scripts/`): Python's quote choice, and
every non-printable character escaped as `\xNN`, `\uNNNN` or `\UNNNNNNNN` as Python does; so ported
messages match veles text.

### D8. `.claude/` links (when `links` is set)
An untracked regular file at a required link path is a stand-in as in veles (`warning` on `win32`,
else `error`); a moved rule's old path listed by a scope file gets only the moved-rule finding.
Ported from `_check_required_link`, `_skill_names`, `_claude_skill_entries`, `check_links` without the
settings-file and documented-skills parts. `links.rules`: `.claude/rules` → `../<rules.dir>`.
`links.skills`: each top-level name under `.agents/skills/` other than `.openspec-target` needs
`.claude/skills/<name>` → `../../.agents/skills/<name>`; any other name under `.claude/skills/` is an
orphan. The folders `.agents/skills`, `.claude/skills` and the `.openspec-target` marker stay fixed on
purpose: they are host and OpenSpec conventions, not per-repo choices, so they are not settings.
Link states as veles: missing, real directory, wrong target, committed as a regular file,
missing from the worktree, and a regular-file stand-in for a committed link — `warning` on `win32`,
`error` elsewhere — whose committed target is still compared via `blob(sha)`.

### D9. Tests
- Unit, beside the source: settings parsing (defaults, unknown keys at each level, types, duplicate
  scopes, `links.rules` without `rules`, missing section), the frontmatter parser, and each group on
  in-memory snapshots, one test per ported veles case of the in-scope groups (listed in tasks), plus
  each `CLAUDE.md` mode.
- Integration, `tests/integrations/instruction-files/`: `lint` on throwaway git repos (clean fixture
  exits 0 and prints `instruction-files: ok`; one failing fixture per acceptance-criterion item;
  ignored and untracked files; nested worktree entry; untracked link; `core.symlinks=false` stand-in);
  install/update/check as the hooked-rules tests do (fresh, repeated, update from an older version
  built by rewriting the copy's `tool.json` version and lock, edited copy refused, tampered copy fails
  `check`, unknown key, other tools' keys ignored, missing and unparsable `.agents/harness.json`);
  and the seeded run: the test reads this repository's real `.agents/harness.json`, writes it with
  this repo's `AGENTS.md` padded to `root.cap + 1` lines (the cap read from that config) and its `CLAUDE.md` into a `tempRepo()`, and runs the
  built `lint` there (no install needed, so it runs in the `harness-node24` job).
- Every `lint` fixture is generated inside `tempRepo()` or in memory; no fixture tree holding
  `AGENTS.md`, `CLAUDE.md` or `CLAUDE.local.md` is committed, so this repo's own `lint` never sees one.
- `ASSETS.instructionFiles` added to `tests/support/assets.mts`; the tests run in `test:tools` and on
  Node 24.0.0.

### D10. This repository's onboarding
`pnpm run build`, then `node skills/agent-harness-instruction-files/assets/instruction-files/cli.mjs
install`; section `{"root": {"cap": 60}, "claudeMd": "import", "legacy": {"CLAUDE.local.md":
"personal instructions are not shared; put shared guidance in AGENTS.md"}}`. `harness:update` gains
`&& node skills/agent-harness-instruction-files/assets/instruction-files/cli.mjs update`. `test:tools`
gains `tests/integrations/instruction-files/**/*.test.mts`. `validate.yml` gains steps running
`node .agents/harness/instruction-files/cli.mjs check` and `... lint`. Verify command:
- `scripts/affected.mts`: the `check` joins `INSTALL_CHECKS`; a new exported `LINT`
  (`['node', '.agents/harness/instruction-files/cli.mjs', 'lint']`) is added by `staticChecks`, in both
  modes, when a changed path is an instruction path: a file named `AGENTS.md`, `CLAUDE.md` or
  `CLAUDE.local.md` at any depth, `.agents/harness.json`, `.agents/harness/instruction-files/**`,
  `.agents/rules/**` or `.claude/**`. That is every file `lint` reads with this repo's settings (its
  only `legacy` pattern is `CLAUDE.local.md`), so the pass record never skips `lint` after a change
  that can alter its result, while `README.md` and `openspec/**` docs still select nothing. A later
  `legacy` pattern for another name, or a non-default `rules.dir`, must be added to this set.
- The `check` keeps the `INSTALL_CHECKS` trigger (`.agents/harness.json` or `.agents/harness/**`).
- Spec: code-quality-checks "Markdown and skill files" is modified: instruction paths also run the
  instruction-file `lint`; `README.md` and `openspec/**` still run nothing.
- Phase: `phaseOf` already maps the `lint` command to `other` (it is not Biome); the code-quality-checks
  phase-names requirement gains the instruction-file check in its `other` list, with a
  `scripts/verify-phases.test.mts` case.
- `scripts/verify.mts`: `LINT` is added after `POINTERS` in `FULL_CHECKS` and in `fullUnits()`, so a
  full run that falls back to the full list (a global or unknown path, such as `.claude/**`) still lints.
- Tests: `scripts/affected.test.mts` for the trigger paths, `scripts/verify.test.mts` for the exact
  `FULL_CHECKS` and `fullUnits()` lists. Their existing exact-list assertions (for example
  `planChecks(['AGENTS.md'], 'full')` equal to `[POINTERS]`, and the `FULL_CHECKS` list) change on
  purpose because the planned check lists change; the PR says so. This is not editing tests to pass.
- `scripts/skill-tests/agent-harness-instruction-files.test.mts` checks the SKILL.md has the Onboard,
  Update and Remove sections and the untrusted-checkout warning.
Tool lists in tests gain the new tool: `tests/support/assets.mts` (`ASSETS`),
`tests/integrations/build/vendored.test.mts` (`TOOLS`, the Vendored copy parity proof),
`tests/integrations/build/no-tests-shipped.test.mts` (`assetRoots`) and `scripts/skills/pages.test.mts`.
`tests/integrations/build/smoke.test.mts` stays as it is: it installs the handler tools to answer a
host event, and this tool is not a handler. README Skills table row and marketplace entry. `.agents/hooked-rules/repo-harness-tools.md` lists the
harness skills in its `skills:` trigger; it gains `agent-harness-instruction-files` (both entry forms
the file uses), then `pointers` is rerun if its pointer changes. The 60-line cap leaves room for about a dozen
more hooked-rule pointer lines over today's 46.

## Risks / Trade-offs

- [Port drift: a veles case silently behaves differently in Node] → port case by case with the veles
  test name in each test title, and keep veles messages verbatim except the mapped ones (D5).
- [Regex dialect: Python's look-behind and `\s` differ slightly from JS] → JS supports the same
  look-behind; tests include veles's whole-path and prefix reference cases.
- [The in-memory snapshot diverges from the git snapshot] → the snapshot interface is shared; the
  integration suite runs the same groups through real git, including the clean fixture.
- [The `import` mode forces a `CLAUDE.md` next to every nested file] → that is how Claude Code loads
  nested guidance; repos that do not want it choose `none` or keep no nodes.
- [Biome size limits on ported logic] → one module per group, small helpers; no overrides added.
- [Untrusted checkouts: `lint` reads files only and runs only `git`] → still covered by the skill's
  untrusted-checkout warning, since `.agents/harness/` code runs from the checkout.

## Migration Plan

Additive. Merging adds the tool, its config section and CI steps to this repo. Rollback is the skill's
Remove section: delete the tool folder, lock entry, config key, CI steps and the verify command entry.
Per the 2026-11-25 plan amendment, in other repos the M2 and M3 PRs merge one after another and the
second reruns `update` and both milestones' checks; that applies to tasks `/3` and `/4`.

## Open Questions

None.
