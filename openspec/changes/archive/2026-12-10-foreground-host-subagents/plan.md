# Foreground Host Subagents Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development to implement this plan task-by-task (apply step 2a of `openspec/schemas/superspec/schema.yaml`; `executing-plans` only where that step allows it, when subagents are unavailable). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conductor task threads start Claude Code subagents in the foreground, by text and by a hooked-rules deny of background `Agent` calls.

**Architecture:** A new module `src/hooked-rules/lib/foreground.mts` decides the deny from the event, the context, the config's `stops`, the run mark and the owner record; `toolBefore` in `src/hooked-rules/handler.mts` calls it first and, on a deny, applies the event's completion ids through the guard's `applyFinished` before returning. The task-run Waiting rule, `.agents/hooked-rules/repo-conductor-run.md` and its example copy say the same in words, scoped to Claude Code.

**Tech Stack:** strict TypeScript (`.mts`, erasable syntax), `node:test`, Biome, `pnpm`.

**Spec:** `specs/hooked-rules-delivery/spec.md`, `specs/task-run-thread/spec.md`, `specs/writable-child-guard/spec.md` and `design.md` in this change folder.

## Global Constraints

- Deny text (exact): `hooked-rules: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.`
- Only the boolean `run_in_background === false` passes; a missing field, `true` or the string `"false"` is background.
- Armed only when `stopsConfig(ctx.config).stops` includes `conductor-phase-open` and the checkout has a run mark; no rule needs to list the predicate.
- Claude Code only; main agent only (`(ctx.agentId ?? 'main') === 'main'`); `isChildTool(event)` true (it already excludes `isolation` `worktree`/`remote` and any tool other than `Agent`/`Task`); every subagent type, search agents included.
- Ownership: pass only when `readRunOwner(gitDir)` is non-null, `ownerMatches(owner, read)` is true, and `owner.host !== ctx.host || owner.sessionId !== ctx.sessionId`. A null or non-matching owner is checked as the run's own.
- A thrown error while reading the mark returns no deny (return null); the existing handling then decides the call.
- Functions at most 80 lines and cognitive complexity 15 (Biome); type-only declarations in `*.types.mts`.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand; bump `src/hooked-rules/tool.json` from `0.10.0` to `0.11.0` once, then `pnpm run harness:update`.
- `skills/task-run/SKILL.md` stays at most 85 lines.
- Test commands: unit files run with `node scripts/unit-tests.mts <file>`; integration files with `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>`; `--test-name-pattern` goes before the file.

## Review Focus

- A mark rewritten after the owner claim (owner record for an older identity): denied as the run's own. Test in Task 1.
- A denied call carrying `finishedIds` for an open writer: the writer closes, so the foreground retry is not denied as a second writer. Test in Task 1.
- `run_in_background` as the string `"false"`: denied. Test in Task 1.
- A background `Explore` while a writer is open: denied by this check; its foreground retry gets no deny from it, and the guard allows it unrecorded. Test in Task 1.
- The deny reaching a linked worktree whose `.git` is a file, through the installed Claude Code entry and with no rule file: denied. Test in Task 1.

---

### Task 1: Foreground deny in the hooked-rules handler

**Files:**
- Create: `src/hooked-rules/lib/foreground.mts`
- Create: `src/hooked-rules/lib/foreground.test.mts`
- Modify: `src/hooked-rules/handler.mts` (`toolBefore`, around line 508; import `applyFinished` from `./lib/children-state.mts`)
- Modify: `src/hooked-rules/handler.test.mts` (new `describe('foreground subagents in a conductor run')`)
- Create: `tests/integrations/hooked-rules/foreground.test.mts`
- Modify: `skills/agent-harness-hooked-rules/references/writable-child-guard.md` (the `search` row of the Roles table)
- Modify: `skills/agent-harness-hooked-rules/SKILL.md` ("Conductor phase stop" bullet; "Writable-child guard" search sentence)
- Modify: `skills/agent-harness-hook-runtime/SKILL.md` (the "Subagents run in the background" note)
- Modify: `src/hooked-rules/tool.json` (`0.10.0` → `0.11.0`)

**Interfaces:**
- Consumes: `isChildTool(event)` from `./children.mts`; `readRunMarkWithId(repoRoot)`, `readRunOwner(gitDir)`, `ownerMatches(owner, read)` from `./run-mark.mts`; `CONDUCTOR_PHASE_OPEN` from `./stops-config.mts`; `applyFinished(env, event, ctx)` from `./lib/children-state.mts` (already exported).
- Produces: `export const FOREGROUND_DENY: string` and `export function foregroundDeny(event: EventPayload, ctx: { repoRoot: string; host: string; sessionId?: string; agentId?: string }, stops: readonly string[]): HandlerResult | null` in `src/hooked-rules/lib/foreground.mts`.

- [ ] **Step 1: Write the failing unit tests** in `src/hooked-rules/lib/foreground.test.mts`, using `fakeRepo` from `tests/support/temp.mts` and a mark `{ launchKey: 'o/r#38 attempt 1', phase: 'implement', handoff: null }` written at `<dir>/.git/agent-harness/conductor-run.json` (as `conductor-stop.test.mts` does). Event: `{ type: 'tool.before', host: 'claude-code', tool: { name: 'Agent', kind: 'other', input: { subagent_type: 'general-purpose', prompt: 'p', ...input }, callId: 'c1' } }`. Ctx: `{ repoRoot: r.dir, host: 'claude-code', sessionId: 's1', agentId: 'main' }`. Stops `['conductor-phase-open']`. Owner record at `<dir>/.git/agent-harness/conductor-run.owner.json`: `{ launchKey, phase, mark: { ino, mtimeMs, size } from statSync(markPath), host: 'claude-code', sessionId }`. Tests:
  - `denies a background subagent in a conductor run`: no `run_in_background`, `true`, `"false"`, tool name `Task`, `subagent_type: 'Explore'` → each `{ deny: FOREGROUND_DENY }`.
  - `denies with any hand-off`: `handoff` `plan-reported`, `waiting`, `pr-armed` → deny.
  - `passes run_in_background false` → `null`.
  - `passes without a mark or without the predicate`: no mark → `null`; stops `['superspec-finalize-pending']` → `null`.
  - `ownership`: matching record with `sessionId: 's2'` → `null`; with `host: 'opencode'`, `sessionId: 's1'` → `null`; matching with `sessionId: 's1'` → deny; matching with `sessionId: 's2'` and the mark's `handoff` `pr-armed` → `null`; record with `size` + 1 (stale) and `sessionId: 's2'` → deny; record text `{` → deny; no record → deny.
  - `passes other callers and hosts`: `agentId: 'a7'` → `null`; `isolation: 'worktree'` → `null`; `host: 'opencode'` with tool `task` → `null`; tool `SendMessage` → `null`; a shell `Bash` call (`kind: 'shell'`) with `run_in_background: true` → `null`.
  - `passes on a damaged mark`: mark text `{` → `null`.
  - `deny text`: `FOREGROUND_DENY` equals the Global Constraints text literally.

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/unit-tests.mts src/hooked-rules/lib/foreground.test.mts`
Expected: FAIL, module `./foreground.mts` not found.

- [ ] **Step 3: Implement `foregroundDeny` and `FOREGROUND_DENY`** in `src/hooked-rules/lib/foreground.mts`, with a header comment naming spec "Foreground subagents in a conductor run" and design D2–D6. Checks, cheapest first: host `claude-code`, main agent, `isChildTool`, `tool.input?.run_in_background === false` passes, stops include `CONDUCTOR_PHASE_OPEN`; then in `try`: `readRunMarkWithId(ctx.repoRoot)` null → pass; owned elsewhere (Global Constraints) → pass; else deny; `catch` → pass. Keep each function under the Biome limits (split an `ownedElsewhere(read, ctx)` helper).

- [ ] **Step 4: Run them to see them pass**

Run: `node scripts/unit-tests.mts src/hooked-rules/lib/foreground.test.mts`
Expected: PASS.

- [ ] **Step 5: Write the failing handler tests** in `src/hooked-rules/handler.test.mts`, in `describe('foreground subagents in a conductor run')`, using its `toolCall`, `agent`, `call`, `childrenIn`, `seed`, `empty`, `child` helpers, a mark written at `<r.dir>/.git/agent-harness/conductor-run.json`, and `config: { stops: ['conductor-phase-open'] }`:
  - `a background Agent is denied before the guard records it, and the foreground retry starts`: `agent('tool.before', 'c1')` → `{ deny: FOREGROUND_DENY }` and `existsSync(sessionPath(r))` is false (nothing seeded, nothing written); `toolCall('tool.before', 'Agent', 'other', { subagent_type: 'general-purpose', prompt: 'p', run_in_background: false }, 'c2')` → `null`, `childrenIn(r)` holds one entry with `callId` `c2`.
  - `a denied call still applies finished ids` (a synthetic handler event: Claude Code carries these ids on root prompts, not on `PreToolUse`; the test pins the order): `seed(r, { ...empty(), children: [child({ callId: 'c0', id: 'a1', background: true })] })` (the `id` field is what `finishedIds` matches); `agent('tool.before', 'c1', { finishedIds: ['a1'] })` → deny and `childrenIn(r)` has no open `c0`; then the foreground writer retry → `null`.
  - `a background Explore is denied and its foreground retry passes unrecorded while a writer is open`: seed an open writer; `Explore` background → deny; `Explore` with `run_in_background: false` → `null`, `childrenIn(r)` still only the seeded writer.
  - `a denied call still marks waiting ids`: seed `child({ callId: 'c0', id: 'a2', background: true })`; background `agent('tool.before', 'c1', { waitingIds: ['a2'] })` → deny; the `c0` entry has `waiting: true`.
  - `a failed session update still returns the deny`: a handler from `createHookedRulesHandler({ withSession: () => { throw new Error('locked'); } })`, the mark and config as above, and `seed(r, { ...empty(), children: [child({ callId: 'c0', id: 'a1', background: true })] })` so the update reaches the lock; background `agent('tool.before', 'c1', { finishedIds: ['a1'] })` → `{ deny: FOREGROUND_DENY }`; assert the throwing `withSession` was called (a counter) and the seeded session file is byte-identical afterwards.
  - `a SendMessage continuation gets no foreground deny and the guard still decides it`: `seed(r, { ...empty(), known: [{ callId: 'c1', role: 'writer', id: 'a1' }], children: [child({ callId: 'r1', role: 'review' })] })` (the `known` shape of `children-state.test.mts`); `toolCall('tool.before', 'SendMessage', 'other', { to: 'a1', message: 'go on' }, 'c3')` → the guard's deny (match the existing writer-while-review deny text), not `FOREGROUND_DENY`.

- [ ] **Step 6: Run them to see them fail**

Run: `node scripts/unit-tests.mts src/hooked-rules/handler.test.mts`
Expected: FAIL on the new tests: the unseeded background writer returns `null` instead of the deny; the finished-ids case returns `null` (today `childBefore` closes `a1` first and records `c1`); the background `Explore` returns `null`; the `waitingIds` and failed-update cases return `null`. The `SendMessage` test already passes (it pins existing behaviour).

- [ ] **Step 7: Wire it into `toolBefore`**: first `const foreground = foregroundDeny(event, ctx, options.stops ?? [])`; when not null, `await applyFinished(env, event, ctx)` and return it; otherwise go on with `childBefore` as today. Update the `toolBefore` comment.

- [ ] **Step 8: Run the hooked-rules unit tests**

Run: `node scripts/unit-tests.mts "src/hooked-rules/**/*.test.mts"`
Expected: PASS, no existing test changed.

- [ ] **Step 9: Add the integration test** `tests/integrations/hooked-rules/foreground.test.mts`, `a background Agent in a linked worktree's conductor run is denied by the installed Claude Code entry`: build first (`pnpm run build`, so `ASSETS` holds the new handler); `tempRepo()`; `installTool({ sourceDir, repoRoot: r.dir, mode: 'install' })` for `ASSETS.hookRuntime` then `ASSETS.hookedRules` (as `tests/integrations/build/smoke.test.mts` does); write `.agents/harness.json` with `"hooked-rules": { "stops": ["conductor-phase-open"] }` and no rule file; commit; `linkedWorktree(r)`; write the open mark (`phase` `implement`) at `<wt git dir>/agent-harness/conductor-run.json` (`git -C <wt> rev-parse --absolute-git-dir`); run `runNode(<r.dir>/.agents/harness/hook-runtime/claude.mjs, [], { cwd: r.dir, input: JSON.stringify(p), env: { CLAUDE_PROJECT_DIR: r.dir } })` with `p = claudePayload('PreToolUse-Agent', wt.dir)` (payload `cwd` the worktree, so the runtime delegates to the worktree's own installed copy, which the commit put there) and `p.tool_input.run_in_background` deleted: exit code 0, stdout JSON `hookSpecificOutput.permissionDecision` is `deny` and `permissionDecisionReason` contains the deny text; with `p.tool_input.run_in_background = false` (and a fresh `tool_use_id`): exit code 0, empty stdout, and the session file under `<r.dir>/.git/agent-harness/hooked-rules/sessions/claude-code-<p.session_id>/session.json` holds a child entry whose `callId` is that `tool_use_id` (proof the hook ran and did not fail open).

Run: `pnpm run build && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/foreground.test.mts`
Expected: PASS.

- [ ] **Step 10: Document** in `skills/agent-harness-hooked-rules/SKILL.md`: a bullet `- **Foreground subagents.**` in "Conductor phase stop" (before the example rule): with `conductor-phase-open` in the config's `stops` and a run mark not owned by another session, the main agent's Claude Code `Agent` or `Task` call without `run_in_background: false`, search agents included, is denied with the deny text so T3 shows the subagent's work; no rule needs to list the predicate; a missing or stale owner record is no owner; completion ids are still applied; for subagents, OpenCode, `worktree`/`remote` isolation and a damaged mark the foreground check returns no deny, and the existing handling still decides the call. In "Writable-child guard" change "a search such as an `Explore` agent is never denied" to "this guard never denies a search such as an `Explore` agent, though in a conductor run a background one is denied first by the foreground check (Conductor phase stop)". In `references/writable-child-guard.md`, change the `search` row's "never, never recorded" to "never by this guard, never recorded (in a conductor run the foreground check denies a background start first; see SKILL.md, Conductor phase stop)", and qualify its fail-open paragraph: on a missing call id this guard does not deny, while the foreground check may deny first whatever the call id.

- [ ] **Step 10b: Qualify the runtime guide** in `skills/agent-harness-hook-runtime/SKILL.md`: change "**Subagents run in the background on both hosts.**" to "**Background subagents.**" and make its text: "A background subagent can still edit when a root turn ends, which is what `background` is for, and both hosts start a new root turn when a background subagent finishes. A Claude Code `Agent` call with `run_in_background: false` returns the subagent's result in the current turn instead, so no turn end comes while it runs." No version bump for hook-runtime: only its SKILL.md changes.

- [ ] **Step 11: Bump and rebuild**

Set `"version": "0.11.0"` in `src/hooked-rules/tool.json`, then run `pnpm run harness:update`.
Expected: exits 0; `git status` shows rebuilt files under `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/`.

- [ ] **Step 12: Commit**

```bash
git add src/hooked-rules skills/agent-harness-hooked-rules skills/agent-harness-hook-runtime/SKILL.md .agents/harness tests/integrations/hooked-rules/foreground.test.mts
git commit -m "feat(hooked-rules): deny background subagents in a conductor run"
```

### Task 2: Waiting texts

**Files:**
- Modify: `skills/task-run/SKILL.md:34` (the **Waiting.** bullet)
- Modify: `.agents/hooked-rules/repo-conductor-run.md`
- Modify: `skills/agent-harness-hooked-rules/SKILL.md` (the example block under "Conductor phase stop")
- Test: `tests/integrations/hooked-rules/delivery.test.mts`, the test `this repository's rules load and its harness command matches build and update`

**Interfaces:**
- Consumes: the deny of Task 1 (named in the texts as `run_in_background: false`).
- Produces: nothing code uses.

- [ ] **Step 1: Update the pinning test.** In the conductor assertions, replace `/Ending the turn is the correct way to wait for work whose end the host reports/` with the same regex (kept) plus `assert.ok(conductor.body.includes('run_in_background: false'))`, `assert.match(conductor.body, /On Claude Code, start host subagents in the foreground/)` and `assert.ok(conductor.body.includes('a subagent still running after its call'))`; keep the other assertions, `does not hold a turn while host subagents run` included. In `waiting`, add `'run_in_background: false'` and `'a subagent still running after its call'`.

- [ ] **Step 2: Run it to see it fail**

Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test --test-name-pattern "rules load and its harness command" tests/integrations/hooked-rules/delivery.test.mts`
Expected: FAIL on `run_in_background: false`.

- [ ] **Step 3: Rewrite the second paragraph of `.agents/hooked-rules/repo-conductor-run.md`** (front matter and first paragraph unchanged) to exactly:

```text
On Claude Code, start host subagents in the foreground (`Agent` with `run_in_background: false`), so the turn waits on the call and T3 shows the work. Ending the turn is the correct way to wait for work whose end the host reports to this thread and that does not block the turn: a subagent still running after its call (an OpenCode subagent, or a Claude Code subagent continued with `SendMessage` or started in the background before this rule), a background command on Claude Code, or a pull request T3 watches. The stop hook does not hold a turn while host subagents run; for other waits this stop comes once per phase, so say what you wait for and end the turn again. Do not poll in a loop with `sleep`, `git log` or `gh pr checks`; the schema's own waits are not polling.
```

Copy the whole file into the example block of `skills/agent-harness-hooked-rules/SKILL.md`.

- [ ] **Step 4: Rewrite the first sentence of the task-run Waiting bullet** (up to "longest timeout.") to: `**Waiting.** On Claude Code, start host subagents in the foreground (\`Agent\` with \`run_in_background: false\`): the turn waits on the call and T3 shows the work. End the turn to wait for work whose end the host reports to this thread and that does not block the turn: a subagent still running after its call (an OpenCode subagent, or a Claude Code subagent continued with \`SendMessage\` or started in the background before this rule), a background command on Claude Code, or a pull request T3's \`watch_pull_request\` watches; run other work, such as a reviewer command on OpenCode, in the foreground with the host's longest timeout.` Keep the rest of the bullet (from "The stop hook does not hold a turn") unchanged.

- [ ] **Step 5: Run the test and the line count**

Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test --test-name-pattern "rules load and its harness command" tests/integrations/hooked-rules/delivery.test.mts && wc -l skills/task-run/SKILL.md`
Expected: PASS; at most 85 lines.

- [ ] **Step 6: Run the repository checks**

Run: `node scripts/skills.mts validate && claude plugin validate . && pnpm run check`
Expected: all exit 0.

- [ ] **Step 7: Note the acceptance check** (tasks.md 2.4): add under "Decided without you" in `brainstorm.md` the line `Acceptance after merge (manual): the first Claude Code conductor run whose worktree has this change's hooked-rules 0.11.0 and task-run text shows an implementer's work in T3 before its Agent call returns.` Finalize copies that section into the pull request, where it is the manual check. Tick 2.4 once the line is written.

- [ ] **Step 8: Commit**

```bash
git add skills/task-run/SKILL.md .agents/hooked-rules/repo-conductor-run.md skills/agent-harness-hooked-rules/SKILL.md tests/integrations/hooked-rules/delivery.test.mts
git commit -m "fix(task-run): start subagents in the foreground in a conductor run"
```
