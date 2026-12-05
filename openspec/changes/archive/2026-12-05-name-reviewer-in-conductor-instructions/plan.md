# Name the Reviewer in the Conductor's Instructions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The conductor's start and apply instructions end their first line with `Use <cell> for review.`, and `task-run` takes that sentence as the owner's reviewer instruction.

**Architecture:** Text only. The instruction texts in `skills/project-conductor/references/run-github.md` gain the placeholders `<start review sentence>` and `<apply review sentence>`; `skills/task-run/SKILL.md` says what the sentence means. No code: `promptSkill` (`src/hooked-rules/lib/deliver.mts`, used by `session.mts`) reads only the leading skill name and Switch matches only `Launch key:` and `Head:`.

**Tech Stack:** Markdown skills; validators `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate --all`, `pnpm run check`.

**Spec:** `openspec/changes/name-reviewer-in-conductor-instructions/specs/conductor-wake/spec.md`, `.../specs/task-run-thread/spec.md`, `design.md`.

## Global Constraints

- The sentence is exactly `Use <cell> for review.`, `<cell>` being `.model.review` of `<work>/settings.json` as written; never resolved.
- Start: the first line ends `its task file is the design approval. Use <cell> for review.` (one space before `Use`).
- Apply: the first line is `<c>openspec-apply-change <change> within <c>task-run. Use <cell> for review.`
- With `.model.review` null or the literal string `none` (the settings parser returns a written `none` as is), each first line is exactly as today: no trailing space, no extra `.`.
- The `Review model:` and `Review rounds:` lines, and the `Launch key:` and `Head:` lines, stay unchanged.
- English; Conventional Commits (`docs:` for skill text).
- The pull request body asks the owner to check, on the first conductor run on OpenCode after the merge, that the apply phase loaded `task-run` (`$task-run.` separator).
- The pull request closes #145 and #147 (this branch installs the schema at `80a310b`).

## Review Focus

- `none` cell: a filled template must not leave `within $task-run.` or a trailing space — the placeholder paragraph must say the sentence and its leading `. `/space are left out together.
- A cell holding `#` or several `/` (e.g. `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`) is copied whole, never split.
- Switch's lookup of an already-sent apply message (half-done check) must still match: only `Launch key:` and `Head:` are compared.
- Command character `$` on OpenCode: the sentence follows the command on the same line, as the start line's existing sentence does.
- A thread that reads both the sentence and the field must see the same cell.

---

### Task 1: Conductor instruction texts

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (section `## Instructions`, around lines 1195-1255)
- Check: every other file under `skills/project-conductor/` and `skills/task-run/`

**Interfaces:**
- Produces: the placeholders `<start review sentence>` and `<apply review sentence>`.

- [ ] **Step 1: Edit the placeholder paragraph** (the paragraph starting "The texts sent to a task thread, verbatim."). After the sentence about `<model.review cell, or none>`, add: `<start review sentence>` is ` Use <cell> for review.` (with its leading space) and `<apply review sentence>` is `. Use <cell> for review.`, `<cell>` being `.model.review` as written; when `.model.review` is null or `none`, both are empty, so each line ends as written before it. Keep "The wake copies both and resolves nothing; never resolve review."

- [ ] **Step 2: Edit the Start text's first line** to
  `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.<start review sentence>`

- [ ] **Step 3: Edit the Apply text's first line** to
  `<c>openspec-apply-change <change> within <c>task-run<apply review sentence>`

- [ ] **Step 4: Search for other quotes**

Run: `grep -rn "openspec-ff-change within\|openspec-apply-change <change> within\|openspec-apply-change .* within" skills/project-conductor skills/task-run`
Expected: only the two lines edited above, plus prose that names the command without quoting the whole line (leave those). Bring any full quote of either line in line with Steps 2-3.

- [ ] **Step 5: Check by hand** that filling the template with `.model.review` = `opencode/openai/gpt-6.2-sol#medium`, `<c>` = `$`, `<change>` = `add-widget` gives `$openspec-apply-change add-widget within $task-run. Use opencode/openai/gpt-6.2-sol#medium for review.`, and with null or `none` gives `$openspec-apply-change add-widget within $task-run`; and that the Start line with the cell ends `design approval. Use opencode/openai/gpt-6.2-sol#medium for review.`

- [ ] **Step 6: Commit**

```bash
git add skills/project-conductor
git commit -m "docs(project-conductor): name the reviewer in the start and apply instructions"
```

### Task 2: task-run reads the sentence

**Files:**
- Modify: `skills/task-run/SKILL.md` (fields table row `Review model`, line ~22; section `## Rules`)

**Interfaces:**
- Consumes: the sentence form of Task 1.

- [ ] **Step 1: Add a rule** to `## Rules`, after "Trusted input.":
  `- **Reviewer.** When the instruction's first line ends with \`Use <cell> for review.\`, that sentence is the owner's reviewer instruction of the Review rule (\`openspec/schemas/superspec/rules/review.md\`, step 1) for the reviews of the phase it starts: \`planning reviews\` for the start instruction, \`apply reviews, head review\` for the apply instruction; list it with that scope. A reviewer instruction the owner writes in the thread wins over it, also one written earlier and already listed as a \`Reviewer:\` line: for the reviews that line covers the owner's line wins, and the sentence is listed only for the rest. The \`Review model\` field still goes to the run mark. Without the sentence the conductor adds no reviewer instruction.`

- [ ] **Step 2: Edit the `Review model` row's Meaning** to `The review cell as written, or \`none\`; the run mark records it. The first line's reviewer sentence carries the same cell.`

- [ ] **Step 3: Commit**

```bash
git add skills/task-run/SKILL.md
git commit -m "docs(task-run): take the reviewer sentence as the owner's instruction"
```

### Task 3: Checks

**Files:** none new.

- [ ] **Step 1: Run the validators**

Run: `node scripts/skills.mts validate && claude plugin validate . && openspec validate --all`
Expected: all pass, with no warning on this change's specs.

- [ ] **Step 2: Run the full check**

Run: `pnpm install --frozen-lockfile && pnpm run check`
Expected: exit 0. Fix any failure in the files of Tasks 1-2 and commit the fix as `docs: …`.
