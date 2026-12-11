## Design Summary

Input: task `agent-harness/m3-instruction-files-and-commits/1`,
[issue #19](https://github.com/raidenyn/agentic-development-skills/issues/19). The task file is the
design approval; what it leaves open is decided below by `openspec/decision-policy.md`.

A new shipped tool `instruction-files` (TypeScript under `src/instruction-files/`, built to
`skills/agent-harness-instruction-files/assets/instruction-files/`) checks a repository's agent
instruction files against the settings in the `instruction-files` section of `.agents/harness.json`.
It ports the generic part of veles-android's `docs/checks/check_agent_files.py` (default branch
`master`, not `main` as the task says): legacy paths, the root file, the required node files, the
root node map both ways, the `CLAUDE.md` mode, the optional scoped rules in `.agents/rules/` and the
optional `.claude/` links. Every veles constant becomes a setting. The tool is not a hook handler and
writes no host config.

Commands, as the other tools have them: `install` and `update` (from the skill folder), `check`
(copied files against the lock, plus the config section), and `lint`, which runs the instruction-file
check and prints one `error <path>: <message>` line per finding, exiting 1 on any error.

This repository onboards it: install, a config with a 60-line cap on `AGENTS.md`, no nodes and
`CLAUDE.md` as the one-line `@AGENTS.md` import; CI runs `check` and `lint`; the tool is registered in
`src/build.json`, `harness:update`, `test:tools`, `README.md`, the marketplace and the verify command's
check lists.

## Alternatives Considered

### Alternative A: Pure check core over a repo snapshot, git only at the edge
- **Approach**: one module reads the repo once (git file list, index modes and link blobs, a file
  reader) into a snapshot object; each check group is a pure function of (settings, snapshot) returning
  findings. Unit tests build snapshots in memory; integration tests run `lint` against throwaway git
  repos.
- **Pros**: unit tests start no outside program, as the repo's unit-test preload requires; each group
  stays small enough for Biome's complexity and length limits; veles cases port one-to-one onto
  in-memory fixtures.
- **Cons**: a snapshot type to design; the few git-specific cases (ignored files, nested worktree
  entries, untracked links) live in integration tests instead of unit tests.
- **Why not chosen**: chosen.

### Alternative B: Straight port that calls git inside each check
- **Approach**: mirror the Python structure: each check function runs its own `git ls-files` calls.
- **Pros**: closest to the source, fastest to write.
- **Cons**: every unit test would need a real git repo, which the unit preload blocks, so nearly all
  tests become slow integration tests; repeated git calls per group.
- **Why not chosen**: breaks the repo's unit/integration split and makes the ported suite slow.

### Alternative C: Extend `hooked-rules` with a `files` command
- **Approach**: put the check into the existing hooked-rules tool, which already parses rule files.
- **Pros**: no new skill, tool or registration.
- **Cons**: contradicts the frozen Skill names contract (`agent-harness-instruction-files` is its own
  skill) and the Separate skills decision; a repo would have to install a hook handler to lint files.
- **Why not chosen**: violates a frozen contract.

## Agreed Approach

Alternative A. It is the only one that keeps the frozen skill name and layout and the repo's rule that
unit tests start no outside program, and its small pure groups fit the lint limits.

## Key Decisions

- **Command name:** `lint` (`node .agents/harness/instruction-files/cli.mjs lint [--repo DIR]`).
  `check` is taken by the install check every tool has; `lint` says it inspects content.
- **Finding format:** `<severity> <path>: <message>` on stdout, one line per finding, sorted by group
  then path as veles does; exit 1 when any finding is an error, else 0; on success with no finding,
  print `instruction-files: ok`. A config or environment failure (no `.agents/harness.json` section,
  unreadable file, not a git work tree) is one `error <path>: <message>` line, never a stack trace.
- **Warning severity:** exists, for one case only, as in veles: a committed symlink checked out as a
  regular file on Windows (`warning`). Warnings never change the exit code. Elsewhere that case is an
  error.
- **Config keys** (section `instruction-files`; unknown keys rejected by name, other tools' keys
  ignored; every key optional, so the `{}` that `install` writes is valid):
  - `root`: `{ "path": "AGENTS.md", "cap": 40, "lines": [] }` — the root file name (a bare file name
    at the repo root), its line cap and its required lines (notice lines and headings, each matched as
    a whole trimmed line, CRLF tolerated).
  - `nodes`: `{ "paths": [], "cap": <root cap>, "lines": [] }` — the required node folders (each
    `<dir>/<root file name>` must exist), and the cap and required lines for every nested file, listed
    or not. The cap is per kind (root, nodes), not per file.
  - `claudeMd`: `"none"` (default) | `"import"` | `"symlink"`. `none`: no `CLAUDE.md` anywhere.
    `import`: a `CLAUDE.md` next to the root file and next to every checked nested file, each exactly
    `@<root file name>` (one line; a trailing newline allowed). `symlink`: the same places, each a
    symlink to `<root file name>`. In both modes any other `CLAUDE.md` is an error.
  - `legacy`: an object of pattern to hint. A pattern ending in `/` is a folder prefix, one without `/`
    a basename anywhere, any other an exact path. Message: `is a legacy path; <hint>`.
  - `rules` (absent: scoped-rule checks do not run): `{ "dir": ".agents/rules", "cap": 24000,
    "repoCap": 4096, "alwaysOn": [...], "moved": {"<name>.md": "<new path>"} }`. Scopes come from the
    node list: `repo` for the root, the last path segment of each node folder for that node (two nodes
    with the same last segment is a config error). Names, sizes, the restricted frontmatter grammar,
    listing in the scope's file, the always-on set (only when `alwaysOn` is set) and moved rules (only
    when `moved` is set) are checked as in veles.
  - `links` (absent: link checks do not run): `{ "rules": true, "skills": true }` — `.claude/rules`
    → `../<rules.dir>` (needs `rules`), and each `.agents/skills/<name>` → `.claude/skills/<name>` link
    with orphan detection.
- **Node map grammar:** fixed, veles's ``- `<dir>/` — …`` line form; not a setting.
- **`CLAUDE.md` belongs to `claudeMd`:** `legacy` patterns never report a file named `CLAUDE.md`, and a
  `legacy` key `CLAUDE.md` is a config error, so one file never gets two contradicting findings.
- **Required lines match whole lines:** each `lines` entry must equal a trimmed line of the file. veles
  matches its notices as substrings; this is a deliberate difference, and ported notice cases are
  written against whole lines.
- **Defaults:** root cap 40 (the veles cap), nodes cap = root cap. This repo sets 60.
- **Section missing:** `lint` and `check` report one error, `.agents/harness.json: no "instruction-files"
  section; run install`; an unreadable or invalid file is one error naming it.
- **Not ported (veles-only, out of scope by the task):** component overrides, the verify table,
  `opencode.json`, CODEOWNERS, plugin mentions, hooked-rule parsing, pointer block, stop predicates,
  rule budget, hook entries, the `.claude/settings.json`-is-not-a-link check and the documented
  OpenSpec skill list in `check_links`. Their test cases are not ported.
- **Install needs no other tool:** `instruction-files` is not a handler, so it does not require
  `hook-runtime` (unlike `hooked-rules`). `tool.json`: `{"name": "instruction-files", "version":
  "0.1.0", "handler": false}`.
- **This repo's verify command runs `lint`:** in full mode, and in edit mode when an instruction file,
  `.agents/harness.json`, `.agents/rules/` or `.claude/` changes, next to the other install checks in
  `scripts/affected.mts`.
- **Seeded over-cap run:** shown in the PR from a local run of `lint` on a throwaway copy of this repo
  with `AGENTS.md` padded past the cap, plus an integration test that does the same against this repo's
  real config. No failing commit is pushed to the PR branch.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — a new `instruction-file-check` capability and modified
  `harness-tool-install` and `code-quality-checks` (the last added at the proposal review)
- No breaking spec change: holds — additive only; existing tools unchanged
- No migration: holds — a new tool and config section; nothing existing moves
- Small work (8 or fewer checkboxes): fails — a new tool, ported test suite, skill and onboarding need
  well over 8 tasks
- No sensitive area: holds — read-only check; no new dependency; no Ask or Stop row applies

## Decided without you

- Reviewer: claudeAgent/claude-opus-5-5#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-5#medium for review.")
- Review mode: per-artifact (criteria; Small work fails).
- Task facts filled in (also for the PR description): veles-android's default branch is `master`, not `main` as the task says; the check lives at
  `docs/checks/check_agent_files.py` there. This repo's `AGENTS.md` has 46 lines and no run-from-root
  notice; `CLAUDE.md` is `@AGENTS.md`; no nested `AGENTS.md` is tracked.
- Open choices from the task, decided by the policy's "open design choice" row: command `lint`; config
  keys as in Key Decisions, cap per kind (root, nodes), not per file; finding format and `ok` line;
  a `warning` severity for the Windows link stand-in only; this repo's verify command runs `lint`; this
  repo's cap is 60 lines.

- Review fixes that widen the plan: the verify command runs `lint` in `FULL_CHECKS` and `fullUnits()`
  and on a changed `AGENTS.md`, `CLAUDE.md` or `CLAUDE.local.md` at any depth, `.agents/harness.json`,
  `.agents/harness/instruction-files/**`, `.agents/rules/**` or `.claude/**` (other Markdown still runs nothing); existing exact-list assertions
  in `scripts/affected.test.mts` and `scripts/verify.test.mts` change on purpose with the planned check
  lists; `code-quality-checks` phase names gain the instruction-file check under `other`, and its "Markdown
  and skill files" requirement adds that instruction files run `lint`.

- Planning reviews (claudeAgent/claude-opus-5-5#medium): proposal 5 rounds, clean (last round low
  only); design 2 rounds, clean; specs 2 rounds, clean; tasks 2 rounds, clean; plan 2 rounds, clean. Low findings of the last rounds were fixed.

- Reviewer for task 7: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 7:30pm (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017. Claude Code's account limit hit during the apply reviews; the Review rule's fallback ran the rest of that review on the session's own model.

- Head review (claudeAgent/claude-opus-5-5#medium, round 1): `0 critical, 0 high, 4 low`, ready to merge.
  Deferred as follow-ups at the head (none affects this repository):
  - a symlink target written with `\` by Git for Windows would be compared against `/` targets and could
    turn the intended warning into an error (matters before veles is onboarded);
  - an ignored root `AGENTS.md` is read from disk while `CLAUDE.md` places come from git's list, which
    contradicts the skill's "an ignored file counts as absent" sentence for that one case;
  - empty or whitespace-only `root.lines` / `nodes.lines` entries are accepted;
  - `--repo` without a value reports `unknown argument --repo`, and a non-string `legacy` hint repeats a
    generic line without naming the pattern.

## Open Questions

None.
- Head review round 2 (claudeAgent/claude-opus-5-5#medium), after the branch was rebased onto `main`
  (`#176`, `#177`) so the strict up-to-date rule could pass: `0 critical, 0 high, 1 low` — the same
  git-ignored-root-file inconsistency already deferred, ready to merge.
