Planning: detailed

# OpenCode 2.7.0 adapter Implementation Plan

**Goal:** The OpenCode adapter is verified on 2.7.0, and a child that waits for its own background work stays listed as running until the host's job for it ends.

**Architecture:** `State` gains a set of children whose subagent job is `running`. `opencode-hooks.mts` feeds it from `experimental.job.updated`, and `isActive` in `opencode-children.mts` reads it, so `backgroundIds`, `launch` and `finishedIds` follow. Code Mode needs no code, only pinned tests and documentation.

**Tech Stack:** Node 26 for repo scripts and tests, erasable TypeScript, `node:test`, pnpm.

**Spec:** `openspec/changes/reverify-opencode-2-7/specs/agent-hook-runtime/spec.md`, with `design.md` and `spike.md` beside it.

## Global Constraints

- Work in `modules/hook-runtime/`, `tests/integrations/hook-runtime/` and `tests/support/fixtures/opencode/`. Never edit `dist/` or `.agents/harness/`.
- A function has at most 80 lines and a cognitive complexity of 15; suppress nothing and raise no limit.
- No test asserts on wall-clock time. `until` and `sleep` in the integration file are used as its existing tests use them.
- `background` keeps counting running executions only.
- Commits follow Conventional Commits.

## Review Focus

- The host sends the job's end before the notice (seen at an interrupt): the id is still delivered, once. Test in Task 1.
- A blocked child whose job completed at its first idle: it stays withheld until the resumed round settles. Test in Task 1.
- A child fails and no job event follows: it must not stay listed. Test in Task 1.
- A malformed job event (no `info`, no `childSessionID`): ignored, and the event stream goes on. Test in Task 1.
- A host without job events (2.6 and older): every earlier adapter test passes unchanged. Task 1, step 5.

## Order

Task 1 stands alone. Task 2 documents what Task 1 does. Task 3 needs the build of both. After Task 1 the tree is releasable; the version still says 2.4.1 until Task 2.

---

## Task 1: Waiting children (tasks 1.1, 1.2)

**Files:**
- Create: `tests/support/fixtures/opencode/event.job-subagent-running.json`, `tests/support/fixtures/opencode/event.job-subagent-completed.json`
- Modify: `modules/hook-runtime/src/hook-runtime/lib/opencode.types.mts` (`State`), `opencode-state.mts` (`createState`), `opencode-children.mts`, `opencode-dispatch.mts` (`listedChildren`), `opencode-hooks.mts` (`onEvent`, `applyLifecycle`)
- Test: `tests/integrations/hook-runtime/opencode-adapter.test.mts`, `modules/hook-runtime/src/hook-runtime/lib/opencode-children.test.mts`

**Interfaces:**
- Produces: `State.jobs: Set<string>`; in `opencode-children.mts` `noteJob(state: State, info: unknown): void` and `endJob(state: State, child: string): void`. `isActive`, `settle` and `restart` keep their signatures.

- [ ] **Step 1: Fixtures.** Write the two events of `spike.md`, "Subagents and background work", one per file, each with its `id` and `created` (`evt_2c504be5e0010k1QhIxoiiZxVf`, 1798601752158 and `evt_2c504bfae001twHmDzuulFUMzr`, 1798601752494).

- [ ] **Step 2: Failing tests** in `opencode-adapter.test.mts`, after "Child fails while its id is withheld". The helper emits a job event the way the host does, without a session id in `data`:

```ts
// The recorded job event of the subagent `child`; it names no `data.sessionID`.
function job(p: any, child: string, status: string, root = ROOT2) {
  const name = status === 'running' ? 'event.job-subagent-running' : 'event.job-subagent-completed';
  const { info } = fx(name, p.dir).data;
  p.emit('experimental.job.updated', undefined, { info: { ...info, id: child, childSessionID: child, sessionID: root, status } });
}
```

Each test starts as its neighbours do: `kids()`, `plugin({ handlers: [k.handler], sessions: KID_SESSIONS })` and `session.created` for `C1` with `parentID: ROOT2`. "Waits" below means `job(p, C1, 'running')`, `turn(p.emit, C1)`, `await childSettled(k, C1)`.

| Test name | Steps and assertions |
|---|---|
| `OpenCode child waiting for its own background work stays listed` | waits; `rootTurnEnd` has `backgroundIds: [C1]`, `background: 0` and no `finishedIds` |
| `a waiting child's notice is delivered when its job ends` | waits; `notice(p, C1)`, `applied`; `rootPrompt` has no `finishedIds`; `job(p, C1, 'completed')`, `applied`; `rootPrompt` has `finishedIds: [C1]`; `rootTurnEnd` has `backgroundIds: []` |
| `a job that ends before the notice delivers the id once` | waits; `job(p, C1, 'completed')`, `notice(p, C1)`, `applied`; `rootTurnEnd` has `finishedIds: [C1]`, `backgroundIds: []`; the next `rootPrompt` has no `finishedIds` |
| `a cancelled job of an idle child ends its wait` | waits; `job(p, C1, 'cancelled')`, `applied`; `rootTurnEnd` has `backgroundIds: []` |
| `Turn end finishes while the child waits: the id stays withheld` | `job(p, C1, 'running')`, `heldRound(p, k, C1)`, `notice(p, C1)`, `applied`, `k.release(C1)`, `childSettled`; `rootPrompt` has no `finishedIds` |
| `a waiting child that fails is delivered without a job event` | waits; `notice(p, C1)`; `p.emit('session.execution.failed', C1)`, `applied`; `rootPrompt` has `finishedIds: [C1]`; `rootTurnEnd` has `backgroundIds: []` |
| `a finished child the root continues launches in the background` | `turn(p.emit, C1)`, `childSettled`; `job(p, C1, 'running')`, `applied`; `execute.after` with `launchResult(p, C1)`; the last root `tool.after` has `launch: { background: true, id: C1 }` |
| `a blocked child whose job completed stays withheld until its next round settles` | `job(p, C1, 'running')`; `k.block.add(C1)`; `heldRound`; `notice`, `job(p, C1, 'completed')`, `applied`; `k.release(C1)`, `childSettled`; `rootPrompt` has no `finishedIds`; `k.block.delete(C1)`, `turn(p.emit, C1)`, `childSettled(k, C1, 2)`; `rootPrompt` has `finishedIds: [C1]` |

In `opencode-children.test.mts`, add `jobs: new Set()` to `stateOf`, and:

```ts
test('noteJob counts only a subagent job with a child id', () => {
  const state = stateOf();
  for (const info of [undefined, null, 'x', {}, { kind: 'subagent', status: 'running' }, { kind: 'shell', status: 'running', childSessionID: 'c' }])
    noteJob(state, info);
  assert.equal(state.jobs.size, 0);
  noteJob(state, { kind: 'subagent', status: 'running', childSessionID: 'c' });
  assert.equal(isActive(state, 'c'), true);
  noteJob(state, { kind: 'subagent', status: 'error', childSessionID: 'c' });
  assert.equal(isActive(state, 'c'), false);
});
```

- [ ] **Step 3: See them fail.** Run `pnpm run build && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hook-runtime/opencode-adapter.test.mts`. Expected: the first, second, fifth and seventh test fail on their assertions, and the others pass already. The unit file fails on the missing export: `node scripts/unit-tests.mts "modules/hook-runtime/src/**/*.test.mts"`.

- [ ] **Step 4: Implement.**
  - `State.jobs`, with the comment "children whose subagent job the host reports as running"; `createState` starts it empty.
  - `isActive`: running, settling or in `jobs`. Update its comment, and the file's header comment, to name the waiting child.
  - The loop of `settle` that turns withheld ids into delivering ones moves to a private `deliver(state, child)`, which returns at once while `isActive(state, child)`. `settle` drops the settling mark, then calls it.
  - `endJob` removes the child from `jobs`, then calls `deliver`. `noteJob` returns unless `info` is an object with `kind: 'subagent'` and a valid `childSessionID`; it adds the child for `status: 'running'` and calls `endJob` for any other status.
  - `listedChildren` uses `isActive`. `background` stays.
  - `applyLifecycle`: `failed` and `interrupted` set the lifecycle to idle, drop the job mark and settle, so that both delete before `deliver` judges the child.
  - `onEvent`: before `isId(sid)`, for `type === 'experimental.job.updated'` call `noteJob(state, data?.info)` and return.

  Every caller of `settle` runs after the child's lifecycle became idle, so the check in `deliver` changes nothing for a child without a job.

- [ ] **Step 5: See them pass.** Run both commands of step 3. Expected: every test passes, and no earlier test was edited apart from `stateOf`.

- [ ] **Step 6: Commit** the seven source and test files and the fixtures: `fix(hook-runtime): keep an OpenCode child listed while it waits for its own work`.

---

## Task 2: Code Mode, the version and the notes (tasks 2.1 to 2.4)

**Files:**
- Modify: `modules/hook-runtime/src/hook-runtime/lib/opencode-adapter.mts:1,27`, `lib/opencode-event.mts:104`, `tool.json`, `modules/hook-runtime/api/lib/handler.types.mts:31-32`, `modules/hook-runtime/skills/agent-harness-hook-runtime/SKILL.md`
- Test: `modules/hook-runtime/src/hook-runtime/lib/opencode-event.test.mts`, `tests/integrations/hook-runtime/opencode-adapter.test.mts`, `modules/hook-runtime/tests/integration/cli-runtime.test.mts:196`, a comment in `tests/support/opencode.mts`

**Interfaces:**
- Consumes: the behaviour of Task 1, for the skill's text.

- [ ] **Step 1: Pin Code Mode.** These pass on the present code; they keep the decision from changing unseen.

```ts
test('a Code Mode call is kind other and carries its source', () => {
  const code = "return (await fetch('opencode:///api/session')).status";
  const event = toToolEvent('tool.before', { tool: 'execute', id: 'c1', input: { code } }, '/repo');
  assert.deepEqual(event.tool, { name: 'execute', kind: 'other', input: { code }, callId: 'c1' });
  assert.equal('command' in event, false);
});
```

In the adapter test, next to the existing deny tests: a handler that denies when `e.tool.name === 'execute'` makes `execute.before` for `{ sessionID: ROOT, tool: 'execute', id: 'c1', input: { code: 'return 1' } }` reject with that text.

- [ ] **Step 2: Version test first.** Change `['opencode', '2.4.1']` to `['opencode', '2.7.0']` in `cli-runtime.test.mts`. Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test modules/hook-runtime/tests/integration/cli-runtime.test.mts`. Expected: the `capabilities` test fails on `verified on 2\.7\.0`.

- [ ] **Step 3: Declare it.** `ADAPTER.verified` is `'2.7.0'`; the header comment, the `editPaths` comment, `tests/support/opencode.mts:1` and the comment at `tests/integrations/hook-runtime/opencode-adapter.test.mts:286` say 2.7.0. Add to the header: "A Code Mode script is one `execute` call of kind `other`; a single `fetch()` in it has no hook, so the host's `webfetch` and `opencode_api` permissions guard it." `tool.json` has version `0.11.1`.

- [ ] **Step 4: The skill.**
  - Line 15 and the header of the requirements table say 2.7.0.
  - `track-background-work`, OpenCode cell: "child sessions, their execution events and their subagent job (`experimental.job.updated`)".
  - The `launch` bullet says "an OpenCode child still running, settling or waiting". The `backgroundIds` bullet says "OpenCode: always, including a child that is still settling or that waits for its own background work". The comment in `handler.types.mts` says the same.
  - The `other` row, OpenCode cell: "everything else, `subagent` and Code Mode's `execute` included".
  - Two bullets under "Host behaviour to know when you write a handler":

```markdown
- **On OpenCode, a subagent can be idle and not finished.** One that started a background shell or its own subagent waits for it, then runs again, and the parent gets one notice after that. Until then its id is in `backgroundIds` and not in `finishedIds`, while `background` counts only subagents that are running. A shell started with `persistent: true` holds nothing back.
- **On OpenCode, a Code Mode script is one tool call.** `execute` reaches a handler as kind `other` with the script in `tool.input.code`, and a deny stops the whole script. A `fetch()` in it, to the web or to `opencode:///api/...`, has no event of its own, so a handler cannot judge one request. The host's permissions `webfetch` and `opencode_api` do that: set them in the OpenCode config of a repository that must limit either. A catalog tool the script calls, such as `opencode_worktree_list`, does have its own events, of kind `other`.
```

- [ ] **Step 5: Run** `pnpm run build` first, since the integration tests load the tool from `dist/`, then the unit command of Task 1, both integration files, and `node scripts/skills.mts validate`. Expected: all pass. `grep -rn "2\.4\.1" modules tests --include=*.mts --include=*.md` prints nothing.

- [ ] **Step 6: Commit:** `docs(hook-runtime): verify the OpenCode adapter on 2.7.0 and note Code Mode`.

---

## Task 3: Live proof (tasks 3.1, 3.2)

**Files:**
- Modify: `openspec/changes/reverify-opencode-2-7/spike.md` (section "After the fix")

- [ ] **Step 1: Set up.** In the session's scratch directory, get `opencode-linux-x64.tar.gz` of v2.7.0 with `gh release download v2.7.0 --repo anomalyco/opencode`, check it against sha256 `da3079ad0a80fa2c4c751ac5a14e1d6f7877f2529cbc417a039fe563e7171c60` and unpack it. Run `pnpm run build`, then `bash openspec/changes/reverify-opencode-2-7/probe/setup.sh <scratch>/p <scratch>/opencode dist/skills/harness-setup/assets/hook-runtime` and evaluate the `export` line it prints. Ports 8791 and 8792 must be free. The machine's own OpenCode is not touched.

- [ ] **Step 2: Run the scenarios**, `node $P/drive.mjs <name>`, in parallel except the first, which uses a file the others would take: `blockedChildThenBackground`; then `secondTurnWhileWaiting`, `interruptWaitingChild`, `interruptRunningChild`, `cancelWaitingJob`, `directPromptToFinishedChild`, `continueFinishedChildWithBackground`, `persistentChild`, `nested`, `compactWhileChildWaits`, `compactWhileChildRuns`. Expected at the root's `H turn.end` lines:
  - `secondTurnWhileWaiting`, `interruptWaitingChild`, `compactWhileChildWaits`, `directPromptToFinishedChild`, `continueFinishedChildWithBackground` and `blockedChildThenBackground`: every root turn end between the child's job `running` and its end lists the child, with no `finishedIds`.
  - `continueFinishedChildWithBackground`: the second launch has `background: true`.
  - `blockedChildThenBackground`: its first notice comes while the child is still settling or resumed, so the root turn ends after that notice list the child with no `finishedIds`, until the job of the resumed round ends.
  - Every scenario: after the child's last job ended and its notice arrived, the first root turn end has the child in `finishedIds` and `backgroundIds: []`.

  A result that differs is a defect of Task 1: return there.

- [ ] **Step 3: Record** the root turn ends of each scenario in `spike.md` under "After the fix", and stop the two servers the setup started, by their ports' processes.

- [ ] **Step 4: Run** `pnpm run check`. Expected: it passes.

- [ ] **Step 5: Commit:** `test(hook-runtime): record the live runs on OpenCode 2.7.0`.
