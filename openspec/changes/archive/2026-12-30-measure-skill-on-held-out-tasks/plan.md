Planning: detailed

# Held-out Skill Eval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (Execution: direct). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `skill-authoring` tells an agent how to measure a skill on held-out tasks before a release, and the repository holds a first such result.

**Architecture:** One reference file in the skill carries the procedure; `SKILL.md` links it. The eval's own files live in `agent-evals/skills/<skill>/`, outside every published skill. A pilot on `skill-authoring` follows the finished text and corrects it where it cannot be followed.

**Tech Stack:** Markdown; a Node 26 `.mts` unit test; Claude Code headless (`claude -p`) for the pilot only.

**Spec:** `openspec/changes/measure-skill-on-held-out-tasks/specs/skill-authoring/spec.md`, with `design.md` and `brainstorm.md` beside it.

## Global Constraints

- No file of the skill contains `modules/` or `scripts/`.
- The description starts with "Use when", has at most 1024 characters and no `<` or `>`.
- `tool.json` keeps its version: no tool source changes.
- Unit tests start no outside program.
- No private repository's content in `agent-evals/`.
- The pilot has 9 counted runs. A run that is not counted (see Task 4) may be repeated once; more than 3 repeats in total is an Ask, because the owner agreed to 9 runs.

## Review Focus

- A skill that was never released: the reader measures two arms and leaves the previous columns out. Pinned in Task 1's test (`no previous release`).
- One negative bucket under a positive total: it still blocks. Pinned in Task 1's test (`any bucket`).
- The writer reads the results file for the last delta: it shows no task's prompt or check, only its id. Checked in Task 4, Step 5.
- A run that never loaded the skill in an arm that has it: it counts, and the entry shows it as not loaded. Pinned in Task 1's test (`loaded`).
- A user-level copy of the skill on the machine that runs the none arm: the reader is told to switch it off or check the run's list of skills. Pinned in Task 1's test (`user-level`).

## Order and intermediate states

Task 1 → 2 → 3 → 4 → 5, strictly. After Task 2 the skill's text is final for the pilot, and its commit is the one measured. Task 3 commits the set before any run, which is the proof that no task was chosen by its result. Task 5 may edit the reference; `tasks.md` items 1.1, 1.2, 2.1, 2.2 and 2.3 are Tasks 1 to 5.

---

### Task 1: The reference and its link

**Files:**
- Create: `modules/skill-authoring/skills/skill-authoring/references/held-out-eval.md`
- Modify: `modules/skill-authoring/skills/skill-authoring/SKILL.md` ("When to use", and a new section before "Keeping a skill small")
- Test: `modules/skill-authoring/tests/unit/skill-authoring.test.mts`

**Interfaces:**
- Produces: the forms of `tasks.md` and `results.md` below, which Tasks 3 and 4 fill in.

- [ ] **Step 1: Write the failing tests**

```ts
const evalPath = join(SKILL, 'references', 'held-out-eval.md');

test('SKILL.md links the held-out eval', () => {
  assert.match(skillMd, /\]\(references\/held-out-eval\.md\)/);
});

test('the held-out eval names its arms, its files and its rules', () => {
  const text = readFileSync(evalPath, 'utf8');
  for (const phrase of [
    'new skill', 'previous release', 'no skill', 'no previous release',
    'agent-evals/skills/<skill>/tasks.md', 'agent-evals/skills/<skill>/results.md',
    'new − previous', 'new − none', 'percentage points', 'any bucket',
    'verify command', 'reviewer', 'loaded', 'user-level', 'blocks the release',
    'accepted by the owner', 'Retired tasks',
  ]) assert.ok(text.includes(phrase), `held-out-eval.md does not say "${phrase}"`);
});
```

- [ ] **Step 2: Run them and see both fail**

Run: `node scripts/unit-tests.mts "modules/skill-authoring/tests/unit/skill-authoring.test.mts"`
Expected: 2 failures, the missing link and `ENOENT` for the reference.

- [ ] **Step 3: Write `references/held-out-eval.md`**

About 100 to 130 lines, second person, with these sections and decisions:

1. **What it answers.** Does the skill change what an agent does on tasks it was not written for? When to run it: before a release that changes what a skill tells an agent. It costs agent runs, so ask the person who pays before starting, with the number of runs (tasks × arms × runs per arm).
2. **The files.** `agent-evals/skills/<skill>/tasks.md` and `results.md` at the repository's root, never in the skill's folder. The skill's writer reads `results.md` and leaves `tasks.md` closed until the skill's text is final.
3. **Pick the held-out set.** 3 to 10 tasks in buckets, one bucket per situation the skill's description names. Taken from the history of real repositories: the starting commit is the one before the work was done. When the history has no task for a bucket, one written for a real starting commit will do, and its source line says so. Picked by a person or separate agent that did not write the skill and gets its description and this section, not its changes. Out of the set: the task that motivated the skill or the change, the skill's examples, and any task its text was tried on. Each task has a check written before any run, which fails on the untouched starting copy and asks only for what the prompt or the repository states, never for a convention only the skill teaches. Commit the set before the first run. A task from a private repository never goes into a public one.
4. **Run the arms.** Three arms, alike but for the skill: the new skill as it will be published, the previous release as it was published, no skill. With no previous release, two arms. Same host, model, effort, permissions and prompt; the prompt does not name the skill. One fresh copy per run: the files of the starting commit with a new history, no remote, no eval files, no source of the skill, in a folder whose path names neither the repository, the skill nor the arm. Each copy can run the repository's verify command before the agent starts: install what it needs and run it once on the untouched copy, or every arm is scored on a broken copy. Set a time and a cost limit before the first run, the same in every arm. Switch off or check for a user-level or plugin copy of the skill: the host's list of loaded skills must show it in the two arms that have it and not in the third. Read each run's transcript: one that read the skill, the eval files or the original checkout from outside its copy, or that a fault outside the task ended, such as an API or host error, is not counted and is run again once, and the entry says so. A run that failed its task, or reached the time or cost limit, is counted as failed.
   Then a short "On Claude Code" example, marked as one host's way: the skill in the copy's `.claude/skills/`, `claude -p "<prompt>" --setting-sources project --strict-mcp-config --output-format stream-json --verbose`, whose first event lists the skills.
5. **Score.** Passed or failed, by the repository's own verify command where the check can be one, run by you after the agent has ended; else by a reviewer that gets the prompt, the check and the outcome with the arm's name removed. Note for each run whether the skill was loaded: a skill that never loads fails by its description, not its text.
6. **Report.** Score of a bucket in an arm = passed runs ÷ counted runs. Two differences in percentage points: `new − previous` (did this version get better?) and `new − none` (is the skill worth loading?). The form of an entry (below). Fewer than 3 runs per task and arm: "an indication, not a measurement". All arms equal: write that the set could not tell them apart.
7. **When a difference is negative.** In any bucket, in either comparison, it blocks the release, also under a positive total. Remedies: more runs of the whole set in every arm, reported together with the first ones; drop the change; edit the skill; or the owner accepts it, with their words and the date. After an edit made because of a task, that task has become one the skill was written for: move it to "Retired tasks", have a fresh one picked for its bucket, and measure again as a new entry. Never remove, replace or rerun one task to change a result, and never rewrite an entry's result. An edit that changes what the skill tells an agent makes the entry outdated; a corrected typo does not.

The two forms, given in the reference as code blocks:

```markdown
# Held-out tasks: <skill>

Picked by <who>, <date>. The writer of the skill does not read this file before its text is final.

## <task id>

- Bucket: <situation from the description>
- Source: <repository>, starting commit <sha>, from <pull request or issue, or "written for this set">
- Prompt: "<the exact prompt>"
- Check: <command and its expected result, or what a reviewer looks for>

## Retired tasks

- <task id>, <date>: <why>
```

```markdown
# Held-out results: <skill>

## <date>: <commit measured> against <previous release>

- Host and model: <host version, model, effort>
- Set: <commit of tasks.md>, <n> tasks, <n> run(s) per task and arm
- Last entry: <its differences, or "none">

| Bucket | New | Previous | None | new − previous | new − none |
| ------ | --- | -------- | ---- | -------------- | ---------- |

| Task | Arm | Passed | Skill loaded | Scored by |
| ---- | --- | ------ | ------------ | --------- |

Runs not counted: <none, or which and why>
Decision: <none needed | blocks the release | accepted by the owner, <date>: "<words>">
```

- [ ] **Step 4: Link it from `SKILL.md`**

"When to use" gets: `- A skill is about to be released and it is not known whether it helps: measure it on held-out tasks, see below.` A new section `## Measure a skill before a release` says in at most 8 lines: the task that motivated a skill cannot show that it helps on others; run a few held-out tasks with the new skill, its previous release and no skill; a negative difference blocks the release or goes to the owner; read [references/held-out-eval.md](references/held-out-eval.md) before picking a task or starting a run. The lead paragraph keeps saying what the tool does; the eval needs no tool.

- [ ] **Step 5: Run the test file and the skill check**

Run: the command of Step 2, then `node modules/skill-authoring/src/skill-authoring/cli.mts check modules/skill-authoring/skills`
Expected: all tests pass; `1 skill(s), 0 error(s), 0 warning(s)`.

- [ ] **Step 6: Commit** — `feat(skill-authoring): describe an eval of a skill on held-out tasks`

### Task 2: Description, catalog and README

**Files:**
- Modify: `modules/skill-authoring/skills/skill-authoring/SKILL.md` (frontmatter), `.claude-plugin/marketplace.json`, `modules/skill-authoring/module.json`, `README.md`; generated: `AGENTS.md`, `modules/skill-authoring/AGENTS.md`
- Test: `modules/skill-authoring/tests/unit/skill-authoring.test.mts`

- [ ] **Step 1: Write the failing test**

```ts
test('the description names measuring a skill', () => {
  assert.match(skillMd, /^description: .*measuring whether a skill helps/m);
});
```

- [ ] **Step 2: Run it and see it fail** (command of Task 1, Step 2).

- [ ] **Step 3: Set the texts**

- Description, the same in `SKILL.md` and `marketplace.json`: `Use when creating a new Agent Skill, when checking existing skills against the conventions (name, frontmatter keys, description, size and structure), or when measuring whether a skill helps before it is released: scaffolding a skill folder from the template, reviewing a skills folder before publishing, explaining a convention finding, or comparing a skill with its previous release and with no skill on held-out tasks.`
- `module.json` description: `Creates skills from a template, checks skill folders against the Agent Skills conventions and describes how to measure a skill on held-out tasks, in any repository.` Then `node scripts/modules.mts map`.
- README row of `skill-authoring`: append `, and measure whether a skill helps before a release` to the sentence.
- README "Repository layout": a row for `agent-evals/`: what each measured skill did on tasks it was not written for, so the next release can be compared with the last; never published.
- README "Running a release", a new step 2 between the two steps: read the newest entry in `agent-evals/skills/<skill>/results.md` of each skill that changed; one whose decision is "blocks the release" stops the release until it is settled; no check does this for you, and whether to measure a changed skill is your call, since it costs agent runs.

- [ ] **Step 4: Verify**

Run together: the test file; `node scripts/skills.mts validate`; `node scripts/modules.mts check`; `claude plugin validate .`; `pnpm run lint`.
Expected: all exit 0.

- [ ] **Step 5: Commit** — `docs(skill-authoring): name the held-out eval in the catalog and the release steps`. This commit is the one the pilot measures.

### Task 3: The held-out set

**Files:**
- Create: `agent-evals/skills/skill-authoring/tasks.md`

- [ ] **Step 1: Have the set picked.** Start one separate agent, unmarked, on `claude-opus-5-6`. It gets the new description, the sections "The files" and "Pick the held-out set" of the reference, the form of `tasks.md`, and these limits: 3 tasks, one per bucket (`create a skill`, `check skills`, `measure a skill`); starting commits from this repository at `eabe990f` or older, which hold no `skill-authoring`; sources unrelated to #205 and #247; each task solvable in one headless session of a few minutes, starting no other agent and using no network; at least two checks that are commands. The `measure a skill` task is written for the set, since the history has none, and asks for a written plan or for the reading of given numbers, never for real runs. The agent does not read the branch's diff, this change's folder or the rest of the skill.
- [ ] **Step 2: Check the form, not the choice.** The three starting commits exist and `git grep skill-authoring <sha>` finds nothing; each command check fails on its untouched copy, prepared as in Task 4, Step 2 without a skill, for the reason the task is about; no check asks for something neither the prompt nor the repository states. Send a fault back to the picker instead of editing its task.
- [ ] **Step 3: Commit** — `test(skill-authoring): add the held-out tasks`. From here the skill's text does not change until Task 4 is done.

### Task 4: The 9 runs and the result

**Files:**
- Create: `agent-evals/skills/skill-authoring/results.md`

- [ ] **Step 1: Prepare the arms.** New: `pnpm run build`, then `dist/skills/skill-authoring/`. Previous: `git fetch origin tag dist-v7.1.1 --no-tags`, then `git archive dist-v7.1.1 skills/skill-authoring`.
- [ ] **Step 2: Prepare 9 copies.** For each task and arm: `d=$(mktemp -d)`, `git archive <starting commit> | tar -x -C "$d"`, remove any `agent-evals/`, run `pnpm install --frozen-lockfile` in it (every copy: the copy's own hooks run its verify command whatever the task's check is), put the arm's skill at `$d/.claude/skills/skill-authoring/` (nothing for none), then `git init`, a neutral local identity (`git config user.name eval`, `git config user.email eval@example.invalid`), one commit of everything, no remote; `git rev-parse HEAD` succeeds. Before any run, `node scripts/verify.mts` exits 0 in one copy per task and arm; where a task starts from a tree that is meant to be broken, it fails for that reason only. Keep the map from folder to task and arm in the scratchpad only.
- [ ] **Step 3: Run**, at most 3 at a time, in the background with a 15 minute limit each: `claude -p "<prompt>" --model claude-opus-5-6 --effort medium --setting-sources project --strict-mcp-config --permission-mode acceptEdits --allowedTools "Bash(node *)" "Bash(pnpm *)" "Bash(git *)" --max-budget-usd 3 --no-session-persistence --output-format stream-json --verbose`, started in the copy without the `CLAUDECODE` variable, output to the scratchpad. A run that reaches the budget or the time limit is counted as failed; an API or host error is a fault outside the task.
- [ ] **Step 4: Check and score.** From each transcript: the init event's skill list fits the arm, whether the `Skill` tool loaded `skill-authoring`, and no read outside the copy of the skill, the eval files or this checkout. Run the command checks; give any reviewer check to a separate agent with the arm's name and the `.claude/` folder removed.
- [ ] **Step 5: Write the entry** in the form of the reference, "Last entry: none", previous release v7.1.1, with the line "One run per task and arm: an indication, not a measurement." It names tasks by id only. A negative difference gets `Decision: blocks the release` and is listed under "Decided without you"; it does not stop this pull request, because users get a skill only from a release. No other remedy is tried here: more runs would exceed the 9 the owner agreed to.
- [ ] **Step 6: Commit** — `test(skill-authoring): record the first held-out result`

### Task 5: Correct the procedure from the pilot

**Files:**
- Modify when needed: `references/held-out-eval.md`; always: this change's `brainstorm.md`

- [ ] **Step 1:** For every step of the reference that could not be followed as written, correct the text. A correction is about how to measure; the skill is not tuned to a task's result. When a correction changes what the skill tells an agent, add to the entry, under its decision: `Outdated by <commit>: <what changed>`.
- [ ] **Step 2:** List each correction, or that none was needed, and the pilot's differences under "Decided without you".
- [ ] **Step 3: Verify.** `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` all exit 0. When it is slow, run the parts of `check` that do not depend on each other at the same time, after the build.
- [ ] **Step 4: Commit** — `docs(skill-authoring): correct the held-out eval after its first run`, when anything changed.
