# Conductor modelSelection options as an object: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The conductor's wake builds `modelSelection.options` as an object, so the first call to `t3_thread_launch` and to `t3_thread_configure` succeeds. The switch read-back accepts `options` as the array the configure read returns or as an object.

**Architecture:** A documentation-only change to the procedure an agent follows. In `skills/project-conductor/references/run-github.md`, the Models section (Build, a note on the forms, the example table) and Switch › 5. Act, step 2 (the read-back) change. The two launch templates use `<plan model>` and inherit the fix without edits.

**Tech Stack:** Markdown skill reference. Checks: `grep`, `node scripts/skills.mts validate`, `openspec validate`, `pnpm run check`.

**Spec:** `openspec/changes/conductor-model-options-object/specs/conductor-wake/spec.md`, `design.md` and `brainstorm.md` in the same folder.

## Global Constraints

- Written form, exactly: `{"instanceId": "<providerInstanceId>", "model": "<model id>", "options": {"<option id>": "<effort>"}}`. Nothing else goes in `options`.
- Read form, as observed: a `t3_thread_configure` read returns `"options": [{"id": "<option id>", "value": <value>}, …]`.
- Read-back passes only when `instanceId` and `model` are equal and `options` holds the option id with the effort as value: an array entry `{id, value}` or an object key. Other entries (such as `fastMode`) are ignored.
- Never edit `skills/*/assets/` or `.agents/harness/`. No `version` goes into `marketplace.json`. Commits follow Conventional Commits (`fix(project-conductor): …`).

## Review Focus

- A leftover array-form input example anywhere in `skills/project-conductor/` would send the next reader back to the rejected form. Task 1 Step 4 greps for it.
- The read-back must not compare object to array literally, and must pass on either form. Task 2's grep pins the new wording.
- Extra host options in the read (such as `fastMode`) must not fail the read-back. Task 2's wording names them as ignored.
- The variable table row for `<plan model>`/`<implement model>` (line 25) says `{instanceId, model, options}`, which stays true. Leave it.
- The Restart (step 11) and Claim (write 6) templates pass `<plan model>` unchanged. Do not inline a form there.

---

### Task 1: Models › Build, the note and the example table

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (Models section, about lines 266–285)

**Interfaces:**
- Produces: the object form that Task 2's read-back refers to as "the option id and the effort of `<implement model>`".

- [ ] **Step 1: Check the current state**

  Run: `grep -n '"options": \[' skills/project-conductor/references/run-github.md`
  Expected: 4 hits (Build plus three table rows).

- [ ] **Step 2: Rewrite step 5 "Build"**

  The JSON block becomes `{"instanceId": "<providerInstanceId>", "model": "<model id>", "options": {"<option id>": "<effort>"}}`. Keep "Nothing else is put in `options`." Add after it one short paragraph: `t3_thread_launch` and `t3_thread_configure` both take `options` as an object keyed by option id and reject the array form (`modelSelection.options: Expected object`). A `t3_thread_configure` read lists `options` as an array of `{id, value}` entries, which the switch read-back accepts along with the object form (link it as `[Act](#5-act)`, step 2).

- [ ] **Step 3: Rewrite the three table cells**

  - `{"instanceId": "claudeAgent", "model": "claude-opus-5-5", "options": {"effort": "medium"}}`
  - `{"instanceId": "opencode", "model": "openai/gpt-6.2-sol", "options": {"variant": "medium"}}`
  - `{"instanceId": "opencode", "model": "ollama-cloud/deepseek-v4.1-flash:1017", "options": {"variant": "high"}}`

- [ ] **Step 4: Verify**

  Run: `grep -rn '"options": \[' skills/project-conductor/`
  Expected: no output. Only the read form may appear, and the note describes it in prose or as `[{id, value}]`, not as `"options": [`.

### Task 2: Switch › Act step 2, the switch read-back

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (`## Switch` › `### 5. Act`, step 2 "Switch the model", about line 1346)

**Interfaces:**
- Consumes: the object form and the note from Task 1.

- [ ] **Step 1: Replace the read-back sentence**

  From: "Read back with `t3_thread_configure` with only `threadId`: its `modelSelection` has the `instanceId`, `model` and `options` of `<implement model>`."
  To: "Read back with `t3_thread_configure` with only `threadId`: its `modelSelection` has the `instanceId` and `model` of `<implement model>`, and its `options` hold the option id of `<implement model>` with its effort as value: an entry `{id, value}` when the read returns an array (the form seen so far), or that key when it returns an object; other entries, such as `fastMode`, are ignored."

- [ ] **Step 2: Verify**

  Run:

  ```bash
  grep -n 'hold the option id of' skills/project-conductor/references/run-github.md
  ```

  Expected: one hit, in Act step 2 (about line 1346).

### Task 3: Checks and commit

- [ ] **Step 1: Run the checks**

  Run: `node scripts/skills.mts validate && openspec validate conductor-model-options-object --strict && pnpm run check`
  Expected: all three exit 0 (`pnpm install --frozen-lockfile` first if `node_modules` is missing).

- [ ] **Step 2: Live check (tasks.md 3.2)**

  When a T3 host is available: launch a throwaway thread with `t3_thread_launch`, taking Claim write 6's arguments (`run-github.md`, about lines 815–825) with a throwaway title and `clientRequestId` (such as `options-check-<date>`), this repo's T3 project, `workspaceStrategy` `{"type": "root"}`, the message `Reply "ok" and stop.`, and `modelSelection` `{"instanceId": "claudeAgent", "model": "claude-opus-5-5", "options": {"effort": "medium"}}`. It must succeed on the first call. Pick a second effort by Models steps 2–4: a value that the `effort` option of `claude-opus-5-5` offers, other than `medium`. Once the thread is idle, call `t3_thread_configure` on it with that effort, then read it back with `t3_thread_configure` called with only `threadId`, and apply the new read-back rule. Note for the receipt: whether the launch passed, the returned `options` form, and whether the read-back passed. Then archive the thread. Without a host, note "live launch and switch: not checked". The PR then says so, and does not claim the done criteria are proven.

- [ ] **Step 3: Commit** (the receipt in `apply.md` follows in its own commit, by the `apply:` block)

  ```bash
  git add skills/project-conductor/references/run-github.md openspec/changes/conductor-model-options-object
  git commit -m "fix(project-conductor): build modelSelection.options as an object"
  ```

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
