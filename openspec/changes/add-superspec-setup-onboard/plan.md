# superspec-setup onboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship an instruction-only `superspec-setup` skill whose onboard mode installs the fork's Superspec v6 with an install stamp, a decision policy file and the Superspec reminder.

**Architecture:** `skills/superspec-setup/SKILL.md` gives the agent shell steps with stop conditions; two whole-file templates in `references/` are copied as they are. An integration test runs the real hooked-rules CLI against the reminder template. The onboard flow itself is proved by recorded scratch runs attached to the PR.

**Tech Stack:** Markdown skill, OpenSpec CLI 2.2.0, git, the repo's hooked-rules and hook-runtime assets, Node 26 `node:test` (strict `.mts`).

**Spec:** `openspec/changes/add-superspec-setup-onboard/design.md` (D1-D6) and `specs/superspec-onboarding/spec.md`.

## Global Constraints

- Fork source: `https://github.com/raidenyn/superspec`, default branch `main`; schema folder `openspec/schemas/superspec/` copied unchanged.
- Stamp: `openspec/schemas/superspec/.superspec-source.yaml`, keys `source`, `ref`, `commit` (40-hex), `installed` (YYYY-MM-DD), two leading comment lines (design D3).
- Policy path: `openspec/decision-policy.md`. Reminder rule path: `.agents/hooked-rules/superspec-reminder.md`.
- Tested OpenSpec 2.2.0: major ≠ 2 stops; other 2.x warns.
- Skill frontmatter: only `name` and `description`; description starts "Use when", ≤1024 chars, no `<`/`>`.
- `SKILL.md` under ~300 lines; no shipped tool, no new dependency; never edit `skills/*/assets/` or `.agents/harness/`.
- Reminder and policy never restate a schema step (Single source).
- Conventional Commits; commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Re-running onboard in an already onboarded repo: must change nothing (Task 4 run 2, `git status` clean).
2. `openspec/config.yaml` with no `schema:` line, or with one: the other keys survive (Task 4 run 1 diff of config).
3. A repo with the harness where `hooked-rules.stops` already holds `superspec-finalize-pending`: no duplicate, `check` still passes (Task 1 test `stop merge adds no duplicate`).
4. An `AGENTS.md` that already has the reminder line: no second line (Task 4 run 2).
5. A Superpowers name missing: onboard stops before policy and reminder (Task 4 run 4).

---

### Task 1: Reminder and policy templates with their test

**Files:**
- Create (scaffold): `skills/superspec-setup/SKILL.md` stub, marketplace entry in `.claude-plugin/marketplace.json`
- Create: `tests/integrations/superspec-setup/reminder.test.mts`
- Create: `skills/superspec-setup/references/superspec-reminder.md`
- Create: `skills/superspec-setup/references/decision-policy.md`

**Interfaces:**
- Consumes: `ASSETS.hookRuntime`, `ASSETS.hookedRules` (`tests/support/assets.mts`), `runNode` (`tests/support/process.mts`), `tempRepo` (`tests/support/temp.mts`), as in `tests/integrations/hooked-rules/cli.test.mts`.
- Produces: the two template paths that `SKILL.md` (Task 2) tells the agent to `cp`.

- [ ] **Step 0: Scaffold first** (so the skill folder is valid at every commit): `node scripts/skills.mts new superspec-setup "Use when setting up spec-driven development in a repository with OpenSpec and the Superspec schema: onboarding a repository that has no openspec/ directory or no Superspec schema, installing the schema from the raidenyn/superspec fork with its decision policy and reminder, or when asked how to install or enable superspec or openspec in a repo."` Keep `category: development`; `tags` are optional and the scaffold writes none, so leave them out.
- [ ] **Step 1: Write the failing tests** in `reminder.test.mts`:
  - `reminder template passes hooked-rules check and pointers --check`: `tempRepo({ files: { 'AGENTS.md': '' } })` (onboard creates an empty one; `pointers` exits 1 without it); `hook-runtime/cli.mjs install --repo`; `hooked-rules/cli.mjs install --repo`; copy the template to `.agents/hooked-rules/superspec-reminder.md`; set `.agents/harness.json` `["hooked-rules"].stops = ["superspec-finalize-pending"]`; run installed `cli.mjs pointers` (code 0), `check` (code 0), `pointers --check` (code 0); assert `AGENTS.md` contains `.agents/hooked-rules/superspec-reminder.md`.
  - `stop merge adds no duplicate`: start with `stops: ["superspec-finalize-pending"]` already set, apply the merge SKILL.md describes (add if absent); assert the list is still `['superspec-finalize-pending']` and `check` exits 0.
  - `reminder only points`: body includes `openspec instructions <step> --change <name>`, `finalize`, `openspec/schemas/superspec/schema.yaml`, `openspec/decision-policy.md`; frontmatter lists `openspec-apply-change`, a gate matching `gh pr create` and `gh pr ready`, a command matching `git push`, and `stops: ["superspec-finalize-pending"]` (test the regexes by compiling them with `u` and matching sample commands).
  - `policy template has the required rows`: contains `No row fits`, `Any other new dependency`, `every option completes the change`, and contains neither `change/<change-name>` nor `finalize copies` (Single source: those live in the schema).
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --test tests/integrations/superspec-setup/reminder.test.mts`. Expected: FAIL, template files missing.
- [ ] **Step 3: Write `superspec-reminder.md`** per design D4 (frontmatter keys `pointer`, `skills`, `gates`, `commands`, `stops`; flow lists of double-quoted strings, regex backslashes doubled). Gates: `\\bgh\\s+pr\\s+(?:create|ready)\\b`; commands: `\\bgit\\b[^;&|\\n]*?\\spush\\b`. Body ≤ 6 lines, pointers only.
- [ ] **Step 4: Write `decision-policy.md`** per design D5: title, 3-5 line header (single home for decide/ask/stop; edit to fit; how to ask: question, options with consequences, recommendation, wait; "list in the PR" = record the call where the schema step says), the 10-row table.
- [ ] **Step 5: Run** the test file. Expected: PASS (4 tests).
- [ ] **Step 6: Commit** `feat(superspec-setup): add the reminder and decision policy templates` with the scaffold, marketplace entry, test and both templates.

### Task 2: The skill, marketplace and README

**Files:**
- Modify: `skills/superspec-setup/SKILL.md` (the Task 1 stub)
- Modify: `.claude-plugin/marketplace.json` (the entry's `description`, written like the neighbours')
- Modify: `README.md` Skills table (row between `rfc-breakdown` and `task-publishing`)

**Interfaces:**
- Consumes: Task 1 template paths, relative to the skill folder: `references/superspec-reminder.md`, `references/decision-policy.md`.

- [ ] **Step 2: Write SKILL.md** sections, in order: purpose (2-3 lines, fork, v6, replaces `superspec-init`); When to use; Modes (Onboard; migrate and update not yet: keep an existing schema and say so); Before you start (trust: the schema steers the agent, review its diff); Onboard steps 1-8 exactly as design D2 (including `mkdir -p openspec/schemas` before the schema `cp`), each with commands and a **Stop if** line; Install stamp (D3 block); Reminder (D4, both branches, with the `.agents/harness.json` merge and the three CLI calls); Do not (no upstream global setup script, which deletes `~/.config/openspec`; no overwrite of an existing schema, policy or reminder; no global OpenSpec config change without the user; no commit before reviewing the diff); Workflow cheat sheet (v6: `openspec-ff-change`/`openspec-new-change` start with brainstorm; `openspec-continue-change`; `openspec-apply-change`; `openspec-verify-change`; finalize does merge back, sync, archive, draft PR and monitoring to merge, so no separate archive step; the policy file decides after brainstorm; Superpowers 7.0.2 and `gh` required).
- [ ] **Step 3: Marketplace and README**: fill the entry's description and add the README row ("Onboard a repository to OpenSpec with the Superspec schema from the `raidenyn/superspec` fork: install stamp, decision policy file and reminder; migrate and update come later.").
- [ ] **Step 4: Inventory check**: confirm each RFC onboard-inventory item is in SKILL.md: openspec installed and git root; `openspec init --tools` default `claude,opencode`, custom profile; schema install keeping an existing one; `schema: superspec` keeping other keys; `openspec schemas` and `openspec validate --all`; commit `openspec/` and skill folders; review the diff; never run upstream's global setup script; the cheat sheet. Write the checklist into the PR summary in `<scratchpad>/runs/summary.md`.
- [ ] **Step 5: Run** `node scripts/skills.mts validate` and `claude plugin validate .`. Expected: both pass, no warnings for `superspec-setup`.
- [ ] **Step 6: Commit** `feat(superspec-setup): add onboard mode` with the skill, marketplace and README.

### Task 3: Full checks

- [ ] **Step 1: Run** `pnpm run check`. Expected: exit 0 (build check, typecheck, lint, unit and integration tests, including Task 1's).
- [ ] **Step 2:** Fix anything it reports in the files of Tasks 1-2 and commit as `fix(superspec-setup): ...` if needed.

### Task 4: Recorded runs (PR evidence)

Work in `<scratchpad>/runs/`; record every command and its output to `<scratchpad>/runs/runN.log`.

- [ ] **Step 1:** `ln -s "$PWD/skills/superspec-setup" ~/.claude/skills/superspec-setup` (remove after Step 6).
- [ ] **Step 2: Run 1** (empty repo, no harness): `git init run1`, follow SKILL.md onboard (with `--scope project`). Record the `grep -ohE 'superpowers:[a-z0-9-]+' … | sort -u` output (seven names expected). Check: `diff -r <fresh fork clone>/openspec/schemas/superspec run1/openspec/schemas/superspec` shows only the stamp; stamp `commit` equals `git ls-remote https://github.com/raidenyn/superspec main`; `grep '^schema: superspec' openspec/config.yaml`; `cmp openspec/decision-policy.md <skill>/references/decision-policy.md`; `openspec schemas` lists `superspec`; `.agents/skills/` and `.claude/skills/` hold the OpenSpec skills; `AGENTS.md` has one reminder line. Commit in run1.
- [ ] **Step 3: Run 2** (same folder): follow onboard again. Expected: reports schema, policy and reminder kept; `git status --short` empty.
- [ ] **Step 4: Run 3** (harness, no `AGENTS.md`): `git init run3`; install hook runtime and hooked-rules from this checkout's `skills/*/assets/` with `--repo`; follow onboard (it creates `AGENTS.md`). Record `node .agents/harness/hooked-rules/cli.mjs check` and `pointers --check` (exit 0), the rule file and the `AGENTS.md` block.
- [ ] **Step 5: Run 4** (broken name, skill as written): clone the fork locally, `sed -i 's/superpowers:writing-plans/superpowers:writing-planz/'` in its `schema.yaml`, `git init run4`, copy that schema folder to `run4/openspec/schemas/superspec/` and commit it before onboard (an existing schema, which onboard keeps and still checks). Follow onboard. Expected: stops naming `superpowers:writing-planz`, the message lists only the files onboard wrote (not the committed schema); no `openspec/decision-policy.md`, no reminder.
- [ ] **Step 6:** Remove the link; summarize runs 1-4 (commands, key output, files written) for the PR body.
