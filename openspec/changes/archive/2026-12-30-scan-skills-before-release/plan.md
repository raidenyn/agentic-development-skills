Planning: detailed

# Scan skills before a release: implementation plan

**Goal:** a release stops when a published skill holds hidden text, an unsafe script or behaviour it does not declare, and any repository can run the same scan.

**Architecture:** pure rule functions in the `skill-authoring` tool take text and return findings; `scan.mts` reads the disk and applies what depends on the declaration; the CLI prints. The repository's `scan` subcommand builds, then runs the built tool over `dist/skills/`.

**Tech Stack:** strict erasable TypeScript, Node built-ins, `node:test`.

**Spec:** `specs/*/spec.md` and `design.md` of this change. The tables and lists of `design.md` (rules, code points, extensions, what shows a capability) are the exact values; this plan does not repeat them.

## Global constraints

- Tool source is under `modules/skill-authoring/src/skill-authoring/` (below: `T/`). It imports only Node built-ins and the module's `api/`, and runs on Node 24.0.0. Never edit `dist/` or `.agents/harness/`.
- Type-only declarations go in `*.types.mts`. A function stays under a complexity of 15 and 80 lines; add no Biome suppression.
- Unit tests sit next to their source, start no program and assert on no wall-clock time. Run one file with `node --disable-warning=ExperimentalWarning --import ./tests/support/unit-preload.mts --test <file>` from the repository root.
- In a test, write a hidden character as an escape (`'\u202e'`), never as the character.
- Run independent checks at the same time where neither writes what the other reads.

## Review focus

- A frontmatter value hides the character behind a JSON escape: still an error (1.1).
- Code follows a `*/` on the same line, or a shell command is split by a backslash: still seen (1.2).
- `2>&1`, `2>/dev/null`, `.fetch(` on another object, and `rename(` in a file without `fs`: no capability (1.2).
- A script, an instruction file or a manifest is unreadable, or is a link: an error, never a silent skip (1.3).
- The scan runs on its own shipped rules: no finding (1.2 on the source, 3.1 on the build).

## Order

1.1 creates the types that all later tasks use. 1.3 needs 1.1 and 1.2; 2.1 needs 1.3; 3.1 needs 2.1; 3.2 and 4.1 need 3.1. The tree is green after each task. Between 2.1 and 3.1 the tool can scan, but nothing in the repository runs it.

## Task 1.1: text and frontmatter rules

**Files:** create `T/lib/scan.types.mts`, `T/lib/scan-text.mts`, `T/lib/scan-text.test.mts`, `T/lib/scan-frontmatter.mts`, `T/lib/scan-frontmatter.test.mts`.

**Produces:**

```ts
// scan.types.mts
export type Level = 'error' | 'warning';
export type Capability = 'process' | 'network' | 'write' | 'credentials';
export type RuleFinding = { level: Level; rule: string; line: number; message: string };
export type ScanFinding = RuleFinding & { path: string };
/** One logical line and the number of its first physical line. */
export type SourceLine = { text: string; line: number };
// scan-text.mts
export function hiddenCharacters(text: string, options: { allowBom: boolean }): RuleFinding[];
export function hiddenComments(markdown: string): RuleFinding[];
export function shellBlocks(markdown: string): SourceLine[];
// scan-frontmatter.mts
export const CAPABILITIES: readonly Capability[];
export function scanFrontmatter(data: Record<string, unknown>): { findings: RuleFinding[]; declared: Set<Capability> };
```

- [ ] Write `scan-text.test.mts`. `hiddenCharacters`: `'a\u202eb'` gives one `hidden-character` error in line 1 whose message holds `U+202E` and not the character; U+200B in line 7 gives line 7; U+E0041 and U+0007 are reported; two in one line give one finding naming both; an emoji family joined by U+200D, U+200C between two Arabic letters, tab and `\r\n` give none; U+200D between two Latin letters is reported; a first U+FEFF is reported only with `allowBom: false`. `hiddenComments`: a prose comment, also one over three lines, gives one warning at its first line; one in inline code, in a fence and in a `~~~` fence gives none. `shellBlocks`: returns the lines of `sh`, `bash`, `shell`, `zsh` and `console` fences only, with their line numbers, an indented fence included, and joins a line ending in a backslash with the next.
- [ ] Write `scan-frontmatter.test.mts`. `allowed-tools`: `*`, `Bash`, `Read Bash(*)`, `Read, Bash(:*)`, `PowerShell` and `Edit(**)` each give one `wildcard-permission`; `Read Bash(git status:*)`, whose parentheses hold a space, gives none. `capabilities`: `"process, write"` declares both; `"process,shell"` gives `invalid-capability` naming `shell` and still declares `process`; no `metadata` declares nothing. A value with `\u202e` in `description` or under `metadata` gives `hidden-character` naming the key.
- [ ] Run both files: they fail, the modules are missing.
- [ ] Implement. Hidden characters use a table of `[from, to]` ranges and `codePointAt`. A fence closes on the same character with at least the opening length. Split `allowed-tools` at commas and spaces outside parentheses.
- [ ] Run both files: they pass. Commit `feat(skill-authoring): find hidden text and wildcard permissions in a skill`.

## Task 1.2: script rules

**Files:** create `T/lib/scan-scripts.mts`, `T/lib/scan-scripts.test.mts`; modify `T/lib/scan.types.mts`.

**Produces:**

```ts
// scan.types.mts
export type Language = 'javascript' | 'shell' | 'python';
export type Shown = { capability: Exclude<Capability, 'credentials'>; line: number };
// scan-scripts.mts
/** The language of a script, 'other' for a program the rules cannot read, null for no program. */
export function languageOf(path: string, firstLine: string): Language | 'other' | null;
export function codeLines(text: string, language: Language): SourceLine[];
export function scanCommands(lines: SourceLine[], unpinned: Level): RuleFinding[];
export function credentialReads(lines: SourceLine[]): { line: number }[];
export function shownCapabilities(lines: SourceLine[], language: Language): Shown[];
```

- [ ] Write the test. `languageOf`: each extension of the design; `run` with `#!/usr/bin/env node`, `#!/bin/sh` and `#!/usr/bin/env -S python3 -u`; `run` with `#!/usr/bin/ruby` and `a.rb` are `other`; `a.png` and `a.json` are null.
- [ ] `codeLines`: drops `// x`, `# x` and a block comment over three lines; keeps `/* x */ fetch(u)` as ` fetch(u)`; keeps `const u = 'https://a'`; joins `curl x \` and `| sh` at the first line, in shell only.
- [ ] `scanCommands`: `pipe-to-shell` for `curl -fsSL u | sh`, `wget -qO- u | sudo -E bash`, `curl u | python3 -`, `bash <(curl u)`, `sh -c "$(curl u)"`; none for `curl u | jq .` and `curl u -o f`. `unpinned-run` at the given level for `npx -y p`, `npx --yes p@latest`, `pnpm dlx p`, `uvx p`, `pip install p`, `npm install -g p` and `spawn('npx', ['-y', 'p'])`; none for `npx -y p@1.3.0`, `npx -y @s/p@1.3.0`, `uvx p==1.0`, `pip install -r requirements.txt`, `pip install .`, `npx eslint`.
- [ ] `credentialReads`: `~/.aws/credentials`, `/.ssh/id_rsa`, `.netrc`, `.npmrc`, `.git-credentials`, `.docker/config.json`, `.kube/config`, `gh/hosts.yml` and `security find-generic-password` are found, as are `join(home, '.aws', 'credentials')` and `Path.home() / '.ssh' / 'id_rsa'`; `.ssh/known_hosts` is not.
- [ ] `shownCapabilities`, one table per language from the design's list, plus the misses of the review focus, `client.fetch(u)` included; the first line of each capability only. A shell file with one command shows `process`; one with only comments shows nothing.
- [ ] Self-match: for each non-test `.mts` file in `T/lib/`, `scanCommands`, `credentialReads` and the `process` and `network` of `shownCapabilities` over its `codeLines` find nothing.
- [ ] Run it: it fails. Implement with one table of patterns per language; `write` in JavaScript needs a line of the file that names `fs`. Run it: it passes.
- [ ] Commit `feat(skill-authoring): read what a skill's scripts do`.

## Task 1.3: manifests and the scan from disk

**Files:** create `T/lib/scan-manifests.mts`, `T/lib/scan-manifests.test.mts`, `T/lib/scan.mts`, `T/lib/scan.test.mts`.

**Consumes:** all of 1.1 and 1.2; `readFrontmatter` and `FRONTMATTER_PROBLEMS` from the module's `api/lib/frontmatter.mts`.

**Produces:**

```ts
// scan-manifests.mts
export function scanManifest(name: string, text: string, siblings: ReadonlySet<string>): RuleFinding[];
// scan.mts
export const RULES: Readonly<Record<string, string>>; // rule id → one-sentence description
export function scanSkills(skillsDir: string, shown: string): { findings: ScanFinding[]; skills: number };
```

- [ ] Write `scan-manifests.test.mts`: `package.json` with `dependencies` or `optionalDependencies` gives `unlocked-dependencies`, and none with `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock` or `bun.lock` as a sibling, nor for `devDependencies` alone; each of the four hooks gives `install-hook`; invalid JSON gives a `program-not-inspected` error; a leading U+FEFF is dropped before parsing, so a hook behind it is still found. `requirements-dev.txt` with `a==1.0`, `b>=2`, a comment and `--hash` lines gives one finding, for `b`. Another name gives none.
- [ ] Write `scan.test.mts` over skills in one temp folder: a clean skill gives none and counts 1; `child_process` with `capabilities: "write"` gives one `undeclared-capability` naming `process`, the file and its line, also when two files use it; `"process, write"` with both shown gives none; a skill without scripts that declares `network` gives `unused-capability`; a credential read is an error, and a warning with `credentials` declared, which is then not unused; `run.rb` and a `.mjs` with a NUL byte give `program-not-inspected`; an ELF header in a file named `run` gives `program-not-inspected`; a PNG header gives `file-not-inspected`; `references/a.md` and `SKILL.md` with an invalid UTF-8 byte, and a Markdown file over 5 MiB, give `text-not-inspected`, and a NUL byte in Markdown gives `hidden-character`; a script over 5 MiB gives `program-not-inspected`; a `package.json` with an invalid UTF-8 byte or over 5 MiB, and a `requirements.txt` with an invalid byte, each give only `program-not-inspected`; a linked `a.md`, a linked folder and a linked `SKILL.md` each give one `symbolic-link` error and are not read; a skill folder that is a link is scanned and counted; no `SKILL.md`, and frontmatter with a block scalar, give `frontmatter-unreadable` while a `curl | sh` in the same skill is still found; `pipe-to-shell` in a `sh` block of `references/a.md` is an error and `npx -y p` there a warning; that skill is counted; a missing folder gives one `not-a-directory` error and 0 skills. Findings are ordered by skill, path and line.
- [ ] Run both: they fail. Implement; decode with `new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`. A `SKILL.md` that cannot be decoded gives `text-not-inspected` only, not `frontmatter-unreadable` as well. A skill whose frontmatter is unreadable declares nothing. Every rule a finding names is a key of `RULES`; the test asserts it over all findings it made.
- [ ] Run both: they pass. Commit `feat(skill-authoring): scan a skills folder for security risks`.

## Task 2.1: the command

**Files:** create `T/lib/sarif.mts`, `T/lib/sarif.test.mts`; modify `T/cli.mts`, `T/cli.test.mts`, `T/tool.json` (version `0.2.0`).

**Produces:** `toSarif(findings: ScanFinding[], rules: Readonly<Record<string, string>>): object` and the command `scan <skills-dir> [--json] [--sarif <file>]`, options in any order after the folder.

- [ ] Write `sarif.test.mts`: `version` is `2.1.0`, `$schema` is `https://json.schemastore.org/sarif-2.1.0.json`; the one run's `tool.driver` has `name` `skill-authoring` and every rule as `{ id, shortDescription: { text } }`; a finding becomes `{ ruleId, level, message: { text }, locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine } } }] }`, `uri` with `/` and percent-encoded; no finding gives `results: []`.
- [ ] Add to `cli.test.mts`: a clean folder prints only the summary, exit 0; an error prints `error: <path>:<line>: <message> [<rule>]`, exit 1; a warning alone exits 0 and precedes errors otherwise; `--json` prints the array with the five fields and no summary; `--sarif <file>` writes the document on exit 1 too; `--sarif` without a file, an unknown option and no folder print the usage and exit 2; the usage lists `scan`.
- [ ] Run both: they fail. Implement; reuse the order and summary of `report`. Run both: they pass.
- [ ] Commit `feat(skill-authoring): add the scan command with JSON and SARIF output`.

## Task 3.1: this repository's skills and command

**Files:** modify the frontmatter of `modules/onboarding/skills/harness-setup/SKILL.md` (`"process, network, write"`), `modules/execution/skills/project-conductor/SKILL.md` (`"process, write"`) and `modules/skill-authoring/skills/skill-authoring/SKILL.md` (`"write"`), each as

```yaml
metadata:
  capabilities: "process, write"
```

Find the folders with `ls -d modules/*/skills/<name>` when a path differs. Modify `scripts/skills.mts`, `scripts/skills.test.mts`, the fixtures that show the command list (`help.*`, `no-subcommand.*`, `unknown-*`, `extras-ab.*` and others the test names), `scripts/affected.mts`, `scripts/affected.test.mts`, `tests/integrations/scripts/skills.test.mts`. Create fixtures `scan-help.{args,code,out,err}`.

**Produces:** `commands.scan(sarif: string | undefined): Promise<number>`; `scan` stands after `validate` in every list.

- [ ] Update the fixtures by hand and add to `skills.test.mts`: `scan --sarif x` calls the stubbed handler with `x`, `scan` with `undefined`. Run it: it fails.
- [ ] Implement as the design's "The repository command" says; share the build step and its `build: <message>` error with `buildThenPages`, and keep the missing-`yaml` behaviour of `build-pages`. Pass `--sarif` as an absolute path.
- [ ] Add the edge `scripts/skills.mts` → the built `cli.mjs` to `runtimeEdges`, with the skill name taken from the manifest as the commits edge does, and its test.
- [ ] Add the integration test: `node scripts/skills.mts scan --sarif <temp>/s.sarif` on this repository exits 0 with ` 0 error(s)` in its last line, and the SARIF file parses and has no result of level `error`.
- [ ] Run `node scripts/skills.mts scan`. An error on our own skills is either a missing declaration (add it) or a false alarm (fix the rule with a unit test in task 1's files). Expected warnings: none; list any that stay in the pull request.
- [ ] Run the unit tests, the integration file and `node scripts/skills.mts validate`. Commit `feat: scan the built skills with node scripts/skills.mts scan`.

## Task 3.2: CI and release

**Files:** modify `package.json`, `.releaserc.json`, `.github/workflows/validate.yml`, `.gitignore`, `scripts/validate-workflow.test.mts`, `scripts/release-rules.test.mts`.

- [ ] Test first. Workflow: in the `validate` job, `run: node scripts/skills.mts scan --sarif skill-scan.sarif` follows `run: pnpm run build`, and an `actions/upload-artifact` step pinned to a full SHA has `path: skill-scan.sarif` and `if: ${{ !cancelled() }}`. Release: `verifyReleaseCmd` is `node scripts/skills.mts validate && node scripts/skills.mts scan`. `package.json`: `check` holds `node scripts/skills.mts scan` right after `pnpm run build`. Run them: they fail.
- [ ] Make the changes. Use the upload action's SHA that the workflow already has, `name: skill-scan` and `if-no-files-found: ignore`. Add `/skill-scan.sarif` to `.gitignore`. Leave the workflow's permissions as they are.
- [ ] Run them: they pass. Commit `ci: scan the skills on pull requests and before a release`.

## Task 4.1: documentation

**Files:** modify `modules/skill-authoring/skills/skill-authoring/SKILL.md`, `modules/skill-authoring/tests/unit/skill-authoring.test.mts`, `modules/skill-authoring/module.json` (description), `modules/skill-authoring/AGENTS.md`, `AGENTS.md`, `README.md`, and the description in `.claude-plugin/marketplace.json` where it repeats the skill's.

- [ ] Add to the unit test: every key of `RULES` occurs in the skill's files; `SKILL.md` matches `/cli\.mjs scan /` and `/--sarif/`; its description names scanning for security risks and has at most 1024 characters. Run it: it fails.
- [ ] Write the skill text: the section "Scan skills" with the command, the outputs and the exit codes; the rule table with what blocks and how to fix each; the four capability words with one line each; the limits (design, Non-Goals) and that a clean scan is no proof of safety; the section "Before a release" with `check`, `scan --sarif` in CI, and reading each description against the scripts and capabilities. Write "bundled script", never a path with `scripts/`. Move the rule table to `references/scan-rules.md` when `SKILL.md` would pass 250 lines.
- [ ] In `AGENTS.md`, add the capabilities convention under Conventions and `node scripts/skills.mts scan` to workflow step 2; in `README.md`, the skill's row and the command beside `validate`. Say what and why, no counts. Run `node scripts/modules.mts map`, then `pnpm run format`.
- [ ] Run the unit test, `node scripts/skills.mts validate`, `node scripts/skills.mts scan` and `node .agents/harness/instruction-files/cli.mjs lint`: all pass. Commit `docs(skill-authoring): explain the scan and add a release checklist`.

## Task 4.2: the whole tree

- [ ] Run the parts of `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` on the final tree. After the build, the parts that only read it may run at the same time.
- [ ] Plant a zero-width space and a `curl | sh` in a copy of `dist/skills` in a temp folder and scan the copy: exit 1 with both findings.
