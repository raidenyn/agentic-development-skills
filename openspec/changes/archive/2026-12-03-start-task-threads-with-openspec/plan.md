# Start Task Threads With OpenSpec Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The conductor's start and apply instructions invoke `openspec-ff-change` / `openspec-apply-change` as their leading command with the host's command character, and `task-run` shrinks to the conductor protocol, with Reconcile and plan-gate stops asking the owner.

**Architecture:** Docs and skills only. The instruction texts in `skills/project-conductor/references/run-github.md` › Instructions change their first line and gain one sentence; `skills/task-run/SKILL.md` is rewritten to about 76 lines, with the run mark, Ask the owner and follow-up command sequences moved unchanged into `skills/task-run/references/`. One decision-policy row is added in this repo and in the `superspec-setup` template.

**Tech Stack:** Markdown skills, OpenSpec, T3 tools for the probes, `node scripts/skills.mts`, `pnpm run check`.

**Spec:** `openspec/changes/start-task-threads-with-openspec/design.md`, `brainstorm.md`, and the deltas `specs/conductor-wake/spec.md`, `specs/task-run-thread/spec.md`, `specs/board-onboarding/spec.md`. Tasks: `tasks.md`.

## Global Constraints

- Leading lines, verbatim: Start `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.`; Apply `<c>openspec-apply-change <change> within <c>task-run`.
- Body sentence, verbatim, in both: `Load the task-run skill before the first write: it checks the worktree and writes the run mark.`
- Command character: `claudeAgent` → `/`, `opencode` → `$`, any other instance → `/`, reported as ``Instance `<id>` has no known command character: sent `/`.``
- `Launch key:` and `Head:` lines unchanged; every field line unchanged; the report line and wake sentence unchanged.
- `skills/task-run/SKILL.md` at most 85 lines (`wc -l`); description starts with "Use when", no `<` or `>`, at most 1024 characters.
- Commits follow Conventional Commits; no `version` in `.claude-plugin/marketplace.json`; no shipped tool changes, so no `tool.json` bump.
- The pull request says `Refs #134`, not `Closes`.

## Review Focus

- A thread that loads only the OpenSpec skill: the body sentence must be in both instructions, as its own paragraph (Task 2 grep).
- Switch's half-done lookup after the text change: `Launch key:` / `Head:` lines byte-identical (Task 2 diff check).
- A Reconcile stop before the change folder exists: `ask-owner-github.md` must keep "write the entry right after the change is created" (Task 3 grep).
- Broken anchors after moving text into `references/` (Task 4 link check).
- The policy copy and its template drifting apart (Task 5 `cmp`).

---

### Task 1: Probe the command character on each host

**tasks.md:** tick 1.0-1.3 when this task is done.

**Files:**
- Modify: `openspec/changes/start-task-threads-with-openspec/brainstorm.md` (append `## Probe results`)

**Interfaces:**
- Produces: a go / stop decision for Tasks 2-6.

- [ ] **Step 1: Load tools and find the project.** Find by keyword search (ToolSearch or the host's equivalent) the T3 tools `t3_project_list`, `t3_thread_launch`, `t3_thread_send`, `t3_thread_read`, `t3_thread_organize` (archives threads) and `orchestrator_capabilities`. If any is missing, stop and ask the owner to run the probes. Take `projectId` whose repository is `raidenyn/agentic-development-skills`.
- [ ] **Step 2: Claude Code probe.** Resolve `claudeAgent/claude-sonnet-5-5#low` as `run-github.md` › Models does. `t3_thread_launch` with no `workspaceStrategy` and `message`:

  ```text
  /openspec-apply-change no-such-change within /task-run
  Probe only: load what the first line names, say which skills you loaded and with what input, then stop; write nothing.
  ```

  Wait for the turn with `t3_thread_read`. Then `t3_thread_send` the same text, and then `/openspec-ff-change within /task-run: probe only, say which skills you loaded, write nothing.`; read each answer.
  Expected: `openspec-apply-change` loaded with input `no-such-change` in both forms; `openspec-ff-change` loaded; note whether `task-run` loaded.
- [ ] **Step 3: OpenCode probe.** The same with an `opencode` model the host lists (prefer `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`) and `$` for `/`.
- [ ] **Step 4: Record and decide.** Append `## Probe results` to `brainstorm.md`: per host and per form (launch, send, ff), which skills loaded. Archive both probe threads with `t3_thread_organize`. If any form did not load the leading OpenSpec skill, stop and ask the owner.
- [ ] **Step 5: Commit**

  ```bash
  git add openspec/changes/start-task-threads-with-openspec/brainstorm.md
  git commit -m "docs(openspec): record command-character probes for #134"
  ```

### Task 2: Conductor instruction texts, report line and install check

**tasks.md:** tick 2.1-2.5 when this task is done.

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (Instructions ~1195-1243, Claim step 6 ~818-825, Switch step 3 ~1087-1093)
- Modify: `skills/project-conductor/SKILL.md` (install check ~184 and ~222; report template `### Started` ~373, `### Report answers` ~379, rules list below the template)
- Modify: `skills/project-conductor/references/onboarding-github.md` only if it repeats the install check (`grep -n "account level"`)

**Interfaces:**
- Produces: the instruction texts that `task-run` (Task 4) names in its description and fields table.

- [ ] **Step 1: Failing check.** Run `grep -c "Use the task-run skill" skills/project-conductor/references/run-github.md`. Expected now: `2`; after the task: `0`.
- [ ] **Step 2: Start text.** Replace its first line with the Start leading line (Global Constraints). Insert the body sentence as its own paragraph between `Review rounds: <reviewRounds>` and "This worktree is on the branch <branch>…".
- [ ] **Step 3: Apply text.** Replace its first line with the Apply leading line. Insert the body sentence as its own paragraph between `Change folder: openspec/changes/<change>/` and "Start from these files…". In the last paragraph replace "implement it by the repository's own process through to its pull request" with "implement it with the skill on the first line through to its pull request".
- [ ] **Step 4: Command character.** Add under `## Instructions`, before `### Start`, a paragraph "Command character" and a three-row table (`claudeAgent` `/`; `opencode` `$`; any other `/`), saying `<c>` comes from the provider instance of `.model.plan` for Start and `.model.implement` for Apply, split as in Models step 1, and that an other instance adds the report line. Add `<c>` and `<change>` to the intro's placeholder sentence.
- [ ] **Step 5: Claim and Switch.** In Claim step 6, after "The start instruction is in [Instructions](#instructions).", add "`<c>` is the plan model's command character." In Switch step 3, after "The apply instruction is in [Instructions](#instructions)", add "`<c>` is the implement model's command character."
- [ ] **Step 6: Report template.** In `skills/project-conductor/SKILL.md`, add under `### Started` and under `### Report answers` the sub-bullet ``  - Instance `<id>` has no known command character: sent `/`.`` and a rule bullet: "The instance line is printed under a started item or an `act` answer only when its model's instance is neither `claudeAgent` nor `opencode`."
- [ ] **Step 7: Install check.** Reword both sentences to: confirm that `project-conductor` and `task-run` are installed at account level, and `openspec-ff-change` and `openspec-apply-change` at account level or in each repository's project skills, for every provider instance the models name.
- [ ] **Step 8: Verify.**

  ```bash
  grep -c "Use the task-run skill" skills/project-conductor/references/run-github.md        # 0
  grep -c "Load the task-run skill before the first write" skills/project-conductor/references/run-github.md  # 2
  git diff -U0 skills/project-conductor/references/run-github.md | grep -E '^[-+](Launch key|Head):'  # nothing
  ```
- [ ] **Step 9: Commit** `feat(project-conductor): start task threads with the OpenSpec skill`

### Task 3: Move `task-run` command sequences to references

**tasks.md:** tick 3.0, 3.1 when this task is done.

**Files:**
- Create: `skills/task-run/references/run-mark.md` (from `SKILL.md` 49-79)
- Create: `skills/task-run/references/ask-owner-github.md` (from `SKILL.md` 89-170: placeholder paragraph, `### Ask`, `### Answer`)
- Modify: `skills/task-run/references/follow-up-github.md` (insert `## Order` with `SKILL.md` 35-43 after the intro paragraphs, before `## 1. Read the keys`)

**Interfaces:**
- Produces: anchors `references/run-mark.md`, `references/ask-owner-github.md#ask`, `#answer`, `references/follow-up-github.md#order`, linked from Task 4.

- [ ] **Step 1: Move** each block word for word, each file starting with `# <Title>` and one intro line. Fix links: `#ask-the-owner` → `../SKILL.md#ask-the-owner`; `../project-conductor/references/run-github.md#the-label-blocked` → `../../project-conductor/references/run-github.md#the-label-blocked`.
- [ ] **Step 2: Verify** the moves are verbatim and the reconcile case survived:

  ```bash
  for p in "gh label create blocked" "Answer from the task thread." "Question from the task thread." "startswith(\"(not posted to the issue) \")"; do grep -qF "$p" skills/task-run/references/ask-owner-github.md || echo "missing: $p"; done   # nothing
  grep -c "right after the change is created" skills/task-run/references/ask-owner-github.md   # >= 1
  grep -c 'capture("attempt' skills/task-run/references/run-mark.md                            # 1
  ```
- [ ] **Step 3: Commit** together with Task 4 (the moves leave `SKILL.md` duplicated until then).

### Task 4: Rewrite `task-run` SKILL.md, marketplace and README

**tasks.md:** tick 3.2-3.4, 4.2 when this task is done.

**Files:**
- Modify: `skills/task-run/SKILL.md` (full rewrite)
- Modify: `.claude-plugin/marketplace.json` (`task-run` entry description, ~line 107)
- Modify: `README.md` (`task-run` row, line 21)

**Interfaces:**
- Consumes: Task 2's instruction texts; Task 3's reference anchors.

- [ ] **Step 1: Failing check.** `wc -l skills/task-run/SKILL.md` prints 214.
- [ ] **Step 2: Write `SKILL.md`** with these sections, in this order (budget in brackets):
  - Frontmatter [4]: `name: task-run`; description, verbatim: "Use when a message invokes openspec-ff-change or openspec-apply-change within task-run (the project-conductor's start instruction, or its apply instruction after the model switch): the conductor protocol around that OpenSpec skill - run mark, hand-offs, phase report, asking the owner, one pull request and follow-up tasks."
  - `# Task run` intro [5]: the thread runs one board task; the leading OpenSpec skill plans or implements by the schema and `openspec/decision-policy.md`; in a conductor run the task file is brainstorming's design approval; this skill is only the protocol around it; the instruction texts are in [Instructions](../project-conductor/references/run-github.md#instructions).
  - Fields table [15]: the current table, unchanged.
  - `## Rules` [12]: One branch; Trusted input; One task, one pull request; Work that does not fit (one line: create the follow-up before the pull request by [follow-up-github.md](references/follow-up-github.md), in its Order); Only the report line, the follow-up and the question; English by default. No "The schema decides".
  - `## Run mark` [8]: path, only this skill writes it, written at each instruction after the worktree check, `handoff` values `null` / `plan-reported` / `pr-armed` / `waiting`, a hand-started session writes none; fields and commands in [run-mark.md](references/run-mark.md).
  - `## Ask the owner` [6]: when the decision policy says ask, or a stop of Hand-offs › Stops waits for the owner; the `test -f` mark check; without a mark ask plainly; the steps are in [ask-owner-github.md](references/ask-owner-github.md).
  - `## Phase report` [12]: current Start steps 6-8 content as prose plus the push-check block and the JSON, unchanged.
  - `## Hand-offs` [15]: **Start:** `git branch --show-current` prints `Branch`, else plain stop; write the mark with phase `plan`; read the issue (`gh issue view <url> --comments`); the OpenSpec skill reconciles by the task's Start section (the branch of `Branch` replaces Start step 3's fresh branch) and plans; when it reaches the schema's plan step: commit and push with the push check (Phase report), no background command, send the phase report once, record `plan-reported`, end the turn. **Apply:** also `git merge-base --is-ancestor <Head> HEAD`; write the mark with phase `implement`; rely only on the files; the OpenSpec skill implements through the ship flow; when auto-merge is armed or the flow reports it cannot, record `pr-armed` and end the turn; no phase report. **Stops:** a stop that waits for the owner's decision, from Reconcile or a gate in the plan, asks by Ask the owner; plain stops (tell the owner, no hand-off) only for a failed worktree check, a failed follow-up write, and anything before the mark is written for the phase.
- [ ] **Step 3: Marketplace and README.** Set the `task-run` description in `marketplace.json` to the same text as the frontmatter. README row: "The conductor protocol around the OpenSpec skill a task thread starts with: run mark, hand-offs, phase report, asking the owner, one pull request per task, and follow-up tasks."
- [ ] **Step 4: Verify.**

  ```bash
  wc -l skills/task-run/SKILL.md                                                   # <= 85
  grep -nE "every owner stop|Plan by the schema|Implement by the schema|^[0-9]+\. \*\*" skills/task-run/SKILL.md  # nothing
  grep -c "phase report" skills/task-run/SKILL.md                                  # >= 1
  for p in openspec-ff-change openspec-apply-change openspec/decision-policy.md "design approval"; do grep -qF "$p" skills/task-run/SKILL.md || echo "missing: $p"; done   # nothing
  node scripts/skills.mts validate
  ```

  Then check every `](#…)` and `](…md#…)` link under `skills/task-run/` against the target file's headings (GitHub slug rules).
- [ ] **Step 5: Commit** Task 3 and Task 4 files: `feat(task-run): shrink to the conductor protocol`

### Task 5: Decision policy row

**tasks.md:** tick 4.1 when this task is done.

**Files:**
- Modify: `openspec/decision-policy.md`, `skills/superspec-setup/references/decision-policy.md`

- [ ] **Step 1:** In both, after the row starting `| In a conductor run: a row's action is Ask`, add:

  ```text
  | In a conductor run: the task's Start section or a gate in the plan stops for the owner's decision | Ask in the task's T3 thread as `task-run` says |
  ```
- [ ] **Step 2: Verify** `cmp openspec/decision-policy.md skills/superspec-setup/references/decision-policy.md` prints nothing; `pnpm run test:unit` passes.
- [ ] **Step 3: Commit** `docs(superspec-setup): ask the owner on conductor Start and plan-gate stops`

### Task 6: Checks and tracking

**tasks.md:** tick 5.1-5.3 when this task is done.

- [ ] **Step 1:** Run `openspec validate start-task-threads-with-openspec --strict`, `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`. Expected: all pass.
- [ ] **Step 2:** Comment on #134 with the post-merge checklist: a conductor run with a `claudeAgent` plan model and an `opencode` implement model loads both OpenSpec skills from the new instructions; one task runs from claim to armed pull request. The pull request body says `Refs #134`.
- [ ] **Step 3:** Note for sync (tasks 5.3): reword the `task-run-thread` Purpose to "the OpenSpec skill drives each phase; `task-run` is the conductor protocol around it".
- [ ] **Step 4:** After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
